import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import Fuse, { type FuseResultMatch } from "fuse.js";
import { Frown } from "lucide-react";
import type { SearchResult } from "./types";
import { SEARCH_DATA, FUSE_OPTIONS } from "./constants";

interface SearchContentProps {
  query: string;
  onClose: () => void;
}

interface SearchResultsProps {
  groupedResults: Record<string, SearchResult[]>;
  onClose: () => void;
}

interface SearchResultGroupProps {
  category: string;
  items: SearchResult[];
  onClose: () => void;
}

const fuse = new Fuse(SEARCH_DATA, FUSE_OPTIONS);

export function SearchContent({ query, onClose }: SearchContentProps) {
  const results = useMemo(() => {
    const searchQuery = query.trim();
    if (searchQuery.length < 2) return [];
    return fuse.search(searchQuery, { limit: 8 });
  }, [query]);
  const hasQuery = query.trim().length > 1;
  if (!hasQuery) return <InitialState />;
  if (results.length === 0) return <NoResults query={query} />;
  const groupedResults = groupResults(results);
  return <SearchResults groupedResults={groupedResults} onClose={onClose} />;
}

function groupResults(results: SearchResult[]): Record<string, SearchResult[]> {
  return results.reduce<Record<string, SearchResult[]>>((groups, result) => {
    const category = result.item.category || "Other";
    const group = groups[category] || [];
    groups[category] = group.concat(result);
    return groups;
  }, {});
}

function SearchResults({ groupedResults, onClose }: SearchResultsProps) {
  const groups = Object.entries(groupedResults).map(([category, items]) => (
    <SearchResultGroup key={category} category={category} items={items} onClose={onClose} />
  ));
  return <div className="max-h-[50vh] md:max-h-[60vh] overflow-y-auto">{groups}</div>;
}

function SearchResultGroup({ category, items, onClose }: SearchResultGroupProps) {
  const links = items.map((result) => (
    <SearchResultLink key={result.item.href} result={result} onClose={onClose} />
  ));
  return (
    <div>
      <div className="px-4 pt-3 pb-2">
        <div className="text-xs font-semibold text-base-content/60 uppercase tracking-wider">
          {category}
        </div>
      </div>
      {links}
    </div>
  );
}

function SearchResultLink({ result, onClose }: { result: SearchResult; onClose: () => void }) {
  const matches = new Map<string, FuseResultMatch>();
  for (const match of result.matches ?? []) {
    if (!match.key) continue;
    if (matches.has(match.key)) continue;
    matches.set(match.key, match);
  }
  const title = highlightText(result.item.title, matches.get("title"));
  const previewMatch = matches.get("description") ?? matches.get("content");
  const preview = resultPreview(result.item.description, previewMatch);
  return (
    <Link
      to={result.item.href}
      className="block px-4 py-3 hover:bg-primary/10 focus:bg-primary/10 focus:outline-none transition-colors border-l-2 border-transparent hover:border-primary focus:border-primary"
      onClick={onClose}
    >
      <div className="font-medium text-base-content">{title}</div>
      <div className="text-sm text-base-content/60 mt-0.5">{preview}</div>
    </Link>
  );
}

function resultPreview(description: string, match?: FuseResultMatch) {
  if (!match?.value) return description;
  if (match.key !== "content") return highlightText(match.value, match);
  const [firstStart, firstEnd] = match.indices[0] ?? [0, 0];
  const start = Math.max(0, firstStart - 60);
  const end = Math.min(match.value.length, Math.max(firstEnd + 1, start + 180));
  const prefix = start > 0 ? "…" : "";
  const suffix = end < match.value.length ? "…" : "";
  const highlighted = highlightText(match.value, match, start, end);
  return (
    <>
      {prefix}
      {highlighted}
      {suffix}
    </>
  );
}

function highlightText(text: string, match?: FuseResultMatch, start = 0, end = text.length) {
  const ranges = (match?.indices || []).filter(([from, to]) => {
    const visible = to >= start && from < end;
    return visible;
  });
  const fragments = ranges.flatMap(([from, to], index) => {
    const previousEnd = ranges[index - 1]?.[1] ?? start - 1;
    const before = text.slice(Math.max(start, previousEnd + 1), Math.max(start, from));
    const value = text.slice(Math.max(start, from), Math.min(end, to + 1));
    const highlighted = (
      <mark key={from} className="rounded-sm bg-primary/20 text-inherit">
        {value}
      </mark>
    );
    return [before, highlighted];
  });
  const lastEnd = ranges.at(-1)?.[1] ?? start - 1;
  const remaining = text.slice(Math.max(start, lastEnd + 1), end);
  return fragments.concat(remaining);
}

function NoResults({ query }: { query: string }) {
  return (
    <div className="p-12 text-center">
      <Frown className="h-12 w-12 mx-auto text-base-content/20 mb-4" />
      <div className="text-base-content/60">No results found for "{query}"</div>
      <div className="text-sm text-base-content/40 mt-2">
        Try searching for "installation" or "configuration"
      </div>
    </div>
  );
}

function InitialState() {
  return (
    <div className="p-12 text-center">
      <div className="text-base-content/60">Start typing to search...</div>
      <div className="text-sm text-base-content/40 mt-2">Search docs, commands, and features</div>
      <div className="flex justify-center gap-6 mt-6">
        <KeyboardHint keys="↑↓" label="Navigate" />
        <KeyboardHint keys="↵" label="Select" />
        <KeyboardHint keys="ESC" label="Close" />
      </div>
    </div>
  );
}

function KeyboardHint({ keys, label }: { keys: string; label: string }) {
  return (
    <div className="flex items-center gap-2 text-xs text-base-content/40">
      <kbd className="px-1.5 py-0.5 text-xs rounded border border-base-300 bg-base-200 font-mono">
        {keys}
      </kbd>
      <span>{label}</span>
    </div>
  );
}
