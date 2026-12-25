import type { IFuseOptions } from "fuse.js";
import { createProcessor } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import { SIDEBAR, type SidebarSection } from "@/constants/sidebar";
import { extractFrontmatter } from "@/content/frontmatter";
import type { SearchItem } from "./types";

type MarkdownRoot = ReturnType<ReturnType<typeof createProcessor>["parse"]>;
type MarkdownNode = MarkdownRoot | MarkdownRoot["children"][number];

const markdown = createProcessor({ remarkPlugins: [remarkGfm] });
const inlineNodes = new Set([
  "paragraph",
  "heading",
  "emphasis",
  "strong",
  "delete",
  "link",
  "linkReference",
  "tableCell",
  "mdxJsxTextElement",
]);

const documents = import.meta.glob<string>("../../content/{docs,releases}/*.mdx", {
  query: "?raw",
  import: "default",
  eager: true,
});

const categories = new Map(SIDEBAR.flatMap(categoryEntries));

export const SEARCH_DATA: SearchItem[] = Object.entries(documents).map(createSearchItem);

export const FUSE_OPTIONS: IFuseOptions<SearchItem> = {
  keys: [
    { name: "title", weight: 0.4 },
    { name: "description", weight: 0.3 },
    { name: "content", weight: 0.2 },
    { name: "category", weight: 0.1 },
  ],
  threshold: 0.3,
  ignoreLocation: true,
  useTokenSearch: true,
  tokenMatch: "all",
  includeMatches: true,
  includeScore: true,
  minMatchCharLength: 2,
};

function categoryEntries(section: SidebarSection): [string, string][] {
  return section.items.map((item) => [item.href, section.title]);
}

function createSearchItem([path, source]: [string, string]): SearchItem {
  const { frontmatter, content: body } = extractFrontmatter(source);
  const content = searchText(body);
  const isRelease = path.includes("/releases/");
  const prefix = isRelease ? "/release" : "/docs";
  const slug = path.replace(/^.*\//, "").replace(/\.mdx$/, "");
  const href = `${prefix}/${slug}`;
  const docCategory = categories.get(href) || "Documentation";
  const category = isRelease ? "Releases" : docCategory;
  const title = frontmatter.title || slug;
  const description = frontmatter.description || "";

  return { title, description, href, content, category };
}

function searchText(body: string): string {
  const tree = markdown.parse(body);
  return nodeText(tree).replace(/\s+/g, " ").trim();
}

function nodeText(node: MarkdownNode): string {
  if (isTextNode(node)) return node.value;
  if (node.type === "break") return " ";
  if ("alt" in node) return node.alt || "";
  if (!("children" in node)) return "";
  const separator = inlineNodes.has(node.type) ? "" : " ";
  return node.children.map(nodeText).join(separator);
}

function isTextNode(node: MarkdownNode) {
  const isCode = node.type === "inlineCode" || node.type === "code";
  const isText = node.type === "text" || isCode;
  return isText;
}
