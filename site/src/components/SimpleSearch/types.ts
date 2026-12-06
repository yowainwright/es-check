import type { FuseResult } from "fuse.js";

export interface SearchItem {
  title: string;
  description: string;
  href: string;
  content: string;
  category?: string;
}

export type SearchResult = FuseResult<SearchItem>;

export type SearchVariant = "default" | "compact";

export interface SimpleSearchProps {
  variant?: SearchVariant;
}

export interface SearchButtonProps {
  onClick: () => void;
  variant: SearchVariant;
}
