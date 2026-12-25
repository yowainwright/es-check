import { compile, run } from "@mdx-js/mdx";
import { useEffect, useState } from "react";
import * as runtime from "react/jsx-runtime";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import rehypeShikiFromHighlighter from "@shikijs/rehype/core";
import { createHighlighterCore } from "shiki/core";
import type { ShikiTransformer } from "shiki";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { transformerNotationDiff, transformerNotationHighlight } from "@shikijs/transformers";
import { extractFrontmatter } from "../../content/frontmatter.ts";

const highlighterPromise = createHighlighterCore({
  themes: [import("shiki/themes/github-light.mjs"), import("shiki/themes/github-dark.mjs")],
  langs: [
    import("shiki/langs/javascript.mjs"),
    import("shiki/langs/typescript.mjs"),
    import("shiki/langs/bash.mjs"),
    import("shiki/langs/diff.mjs"),
    import("shiki/langs/json.mjs"),
    import("shiki/langs/jsonc.mjs"),
    import("shiki/langs/yaml.mjs"),
    import("shiki/langs/groovy.mjs"),
  ],
  engine: createJavaScriptRegexEngine(),
});

export interface Heading {
  depth: number;
  slug: string;
  text: string;
  subheadings?: Heading[];
}

export interface CompiledMDX {
  content: React.ComponentType<{ components?: Record<string, React.ElementType> }>;
  frontmatter: Record<string, unknown>;
  headings: Heading[];
}

export function useCompiledMDX(
  slug: string,
  getSource: (slug: string) => Promise<string | null>,
  layout?: "release",
) {
  const [page, setPage] = useState<CompiledMDX | "loading" | "missing" | "failed">("loading");

  useEffect(() => {
    let cancelled = false;
    async function loadContent() {
      setPage("loading");
      const source = await getSource(slug);
      if (cancelled) return;
      const title = layout === "release" ? `Release ${slug}` : undefined;
      const result = source ? await compileMDX(source, layout, title) : "missing";
      if (!cancelled) setPage(result);
    }

    loadContent().catch((error) => {
      if (cancelled) return;
      console.error(`Failed to load MDX for ${slug}`, error);
      setPage("failed");
    });
    return () => {
      cancelled = true;
    };
  }, [slug, getSource, layout]);

  const compiled = typeof page === "object" ? page : null;
  const loading = page === "loading";
  const missing = page === "missing";
  return { compiled, loading, missing };
}

type HtmlRoot = Parameters<ReturnType<typeof rehypeSlug>>[0];
type HtmlElement = Extract<HtmlRoot["children"][number], { type: "element" }>;
type HtmlNode = HtmlElement["children"][number];

const copyCommand: ShikiTransformer = {
  name: "es-check-copy-command",
  pre(node) {
    const marked = this.options.meta?.__raw === "copy";
    const shell = ["bash", "sh"].includes(this.options.lang);
    const singleCommand = marked && shell && !this.source.includes("\n");
    if (singleCommand) node.properties["data-command"] = this.source;
  },
};

function headingText(node: HtmlNode): string {
  if (node.type === "text") return node.value;
  if (!("children" in node)) return "";
  return node.children.map(headingText).join("");
}

function collectHeadings(node: HtmlNode): Heading[] {
  if (!("children" in node)) return [];
  const isHeading = node.type === "element" && /^h[2-4]$/.test(node.tagName);
  if (!isHeading) return node.children.flatMap(collectHeadings);
  const depth = Number(node.tagName[1]);
  const slug = String(node.properties.id);
  const text = headingText(node);
  return [{ depth, slug, text }];
}

function htmlElement(tagName: string, className: string, children: HtmlNode[]): HtmlElement {
  const classes = className.split(" ");
  const properties = { className: classes };
  return { type: "element", tagName, properties, children };
}

function releaseContent(nodes: HtmlNode[]): HtmlElement {
  const className =
    "min-w-0 max-w-[720px] [&>:first-child]:mt-0 [&_pre]:max-w-full [&_table]:block [&_table]:overflow-x-auto";
  return htmlElement("div", className, nodes);
}

function releaseSection(nodes: HtmlNode[], isIntro = false): HtmlElement {
  const summary: HtmlNode[] = [];
  const body: HtmlNode[] = [];
  for (const node of nodes) {
    const isSummary = node.type === "mdxJsxFlowElement" && node.name === "ReleaseSummary";
    const target = isSummary ? summary : body;
    target[target.length] = node;
  }
  const visibility = isIntro ? "order-2 lg:order-none" : "hidden lg:block";
  const notesClass = [visibility, "min-w-0 lg:self-start lg:sticky lg:top-24"].join(" ");
  const notes = htmlElement("div", notesClass, summary);
  const content = releaseContent(body);
  const spacing = isIntro ? "pb-10" : "border-t border-base-content/10 py-10";
  const className = [
    "grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10",
    spacing,
  ].join(" ");
  return htmlElement("section", className, [notes, content]);
}

function groupReleaseSections(nodes: HtmlNode[], title: string): HtmlNode[] {
  const starts = nodes.flatMap((node, index) => {
    const isMainHeading = node.type === "element" && node.tagName === "h2";
    return isMainHeading ? [index] : [];
  });
  const sections = starts.map((start, index) =>
    releaseSection(nodes.slice(start, starts[index + 1])),
  );
  const heading = htmlElement("h1", "", [{ type: "text", value: title }]);
  const introNodes: HtmlNode[] = [heading];
  const intro = releaseSection(introNodes.concat(nodes.slice(0, starts[0])), true);
  return [intro].concat(sections);
}

async function compileMarkdown(content: string, collectContent: () => (tree: HtmlRoot) => void) {
  const highlighter = await highlighterPromise;
  const themes = { light: "github-light", dark: "github-dark" };
  const transformers = [copyCommand, transformerNotationDiff(), transformerNotationHighlight()];
  const highlighting = { themes, defaultColor: false as const, transformers };
  return compile(content, {
    outputFormat: "function-body",
    remarkPlugins: [remarkGfm],
    rehypePlugins: [
      rehypeSlug,
      collectContent,
      [rehypeShikiFromHighlighter, highlighter, highlighting],
    ],
  });
}

export async function compileMDX(
  source: string,
  layout?: "release",
  fallbackTitle = "Release notes",
): Promise<CompiledMDX> {
  const { frontmatter, content: mdxContent } = extractFrontmatter(source);
  const hasTitle = typeof frontmatter.title === "string";
  const title = hasTitle ? frontmatter.title : fallbackTitle;
  let headings: Heading[] = [];
  const collectContent = () => (tree: HtmlRoot) => {
    const nodes = tree.children.filter((node): node is HtmlNode => node.type !== "doctype");
    headings = nodes.flatMap(collectHeadings);
    if (layout === "release") tree.children = groupReleaseSections(nodes, title);
  };
  const compiled = await compileMarkdown(mdxContent, collectContent);
  const runtimeOptions = Object.assign({}, runtime, { baseUrl: import.meta.url });
  const { default: Content } = await run(String(compiled), runtimeOptions);
  return { content: Content as CompiledMDX["content"], frontmatter, headings };
}
