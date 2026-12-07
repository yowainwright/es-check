import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { after, describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import Fuse from "fuse.js";
import { createServer } from "vite";
import type { SearchItem } from "../types.ts";

const vite = await createServer({
  cacheDir: "node_modules/.vite-tests/search",
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => vite.close());
const { SEARCH_DATA, FUSE_OPTIONS } = (await vite.ssrLoadModule(
  "/src/components/SimpleSearch/constants.ts",
)) as typeof import("../constants.ts");
const fuse = new Fuse(SEARCH_DATA, FUSE_OPTIONS);
const { SearchContent } = (await vite.ssrLoadModule(
  "/src/components/SimpleSearch/SearchContent.tsx",
)) as typeof import("../SearchContent.tsx");

function renderResult(query: string, path: string): string {
  const history = createMemoryHistory({ initialEntries: ["/es-check/docs/gettingstarted"] });
  const routeTree = createRootRoute();
  const router = createRouter({ routeTree, history, basepath: "/es-check" });
  const content = createElement(SearchContent, { query, onClose: () => {} });
  const provider = createElement(RouterContextProvider, { router, children: content });
  const html = renderToStaticMarkup(provider);
  const linkStart = html.indexOf(`href="/es-check${path}"`);
  assert.notEqual(linkStart, -1, `Missing result for ${path}`);
  return html.slice(linkStart).split("</a>")[0];
}

function contentPaths(directory: string, prefix: string): string[] {
  const url = new URL(`../../../content/${directory}/`, import.meta.url);
  return readdirSync(url)
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => `${prefix}/${file.replace(/\.mdx$/, "")}`);
}

describe("Full-text documentation search", () => {
  it("indexes every documentation page and release with its real route", () => {
    const expected = contentPaths("docs", "/docs").concat(contentPaths("releases", "/release"));
    const actual = SEARCH_DATA.map(({ href }) => href);
    assert.deepEqual(actual.toSorted(), expected.toSorted());
  });

  const bodyQueries = [
    ["loggerOrOptions", "/docs/programmatic-api"],
    ["mappings sources version", "/docs/source-maps"],
    ["Map.getOrInsert", "/release/9-7"],
  ];
  bodyQueries.forEach(([query, href]) => {
    it(`finds body text for ${query}`, () => {
      const results = fuse.search(query, { limit: 8 });
      assert.ok(results.some(({ item }) => item.href === href));
    });
  });

  it("keeps exact title matches ahead of incidental body mentions", () => {
    assert.equal(fuse.search("Programmatic API")[0]?.item.href, "/docs/programmatic-api");
  });

  it("indexes readable prose and code without Markdown formatting", () => {
    const content = SEARCH_DATA.find(({ href }) => href === "/docs/programmatic-api")?.content;
    assert.ok(content);
    assert.match(content, /Available Functions ES Check exports two main functions/);
    assert.match(content, /runChecks\(configs, loggerOrOptions\) - Run ES version checks/);
    assert.match(content, /const \{ runChecks, loadConfig \} = require\("es-check"\)/);
    assert.doesNotMatch(content, /`runChecks|## Available|```javascript/);
  });

  it("keeps link labels and table content without MDX wrappers", () => {
    const content = SEARCH_DATA.find(({ href }) => href === "/release/9-9")?.content;
    assert.ok(content);
    assert.match(content, /initial coverage of the ES2027 draft, added in #459/);
    assert.match(content, /Resource management using, await using, Symbol\.dispose/);
    assert.doesNotMatch(content, /<\/?ReleaseSummary>|\[ES2027 draft\]\(/);
  });

  it("displays quoted documentation descriptions without their delimiters", () => {
    const result = fuse.search("Contributing Guidelines")[0]?.item;
    assert.equal(result?.href, "/docs/contributing-guideline");
    assert.equal(
      result.description,
      "Guidelines for contributing to ES Check - code standards, PR process, and testing requirements",
    );
  });

  it("does not return documents when a query term is absent", () => {
    assert.deepEqual(fuse.search("JavaScript zqxvbnmlkjhgfdsa"), []);
  });

  it("matches terms anywhere in a long document and across fields", () => {
    const content = `${"Unrelated introductory text. ".repeat(200)} webpack devtool configuration`;
    const item: SearchItem = {
      title: "Source Map Support",
      description: "Map errors to the original files",
      href: "/docs/source-maps",
      content,
    };
    const index = new Fuse([item], FUSE_OPTIONS);
    assert.equal(index.search("devtool source")[0]?.item.href, item.href);
    assert.equal(index.search("sorce devtool")[0]?.item.href, item.href);
  });
});

describe("Search result match previews", () => {
  it("highlights title matches while preserving the complete title", () => {
    const result = renderResult("programmatic", "/docs/programmatic-api");
    assert.match(result, /<mark\b[^>]*>Programmatic<\/mark> API/);
  });

  it("highlights matching description text", () => {
    const result = renderResult("Node.js applications", "/docs/programmatic-api");
    assert.match(result, /Using ES Check programmatically/);
    assert.match(result, /<mark\b[^>]*>applications<\/mark>/);
  });

  it("shows a bounded excerpt around a body match instead of the description", () => {
    const result = renderResult("loggerOrOptions", "/docs/programmatic-api");
    assert.match(result, /<mark\b[^>]*>loggerOrOptions<\/mark>/);
    assert.match(result, /…/);
    assert.match(result, /runChecks\(configs, <mark\b/);
    assert.doesNotMatch(result, /`|## |```|\n\s*- /);
    assert.ok(result.length < 600, "Body previews must not include the whole document");
  });

  it("shows match highlights for misspelled body queries", () => {
    const result = renderResult("logerOrOptions", "/docs/programmatic-api");
    assert.match(result, /<mark\b[^>]*>loggerOrOptions<\/mark>/);
  });
});
