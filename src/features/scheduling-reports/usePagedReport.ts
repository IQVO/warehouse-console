import { useCallback, useState } from "react";
import { useFetch } from "@warehouse/ui-kit";
import { reportUrl, type ListKind, type Scope } from "./scope";
import type { PageDto } from "./types";

/** Pages a screen follows before it stops offering more: a read stays bounded whatever the estate holds. */
export const MAX_PAGES = 20;

export interface PagedReport<T> {
  rows: T[];
  /** Nothing to show yet: the first page is on its way. */
  loading: boolean;
  /** The first page could not be read (a later page that fails is `moreError`, and keeps the rows). */
  error: Error | null;
  moreError: Error | null;
  loadingMore: boolean;
  hasMore: boolean;
  /** The producer has more, and the screen stopped at MAX_PAGES. */
  truncated: boolean;
  loadMore: () => void;
}

function isPage<T>(body: unknown): body is PageDto<T> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return false;
  const next: unknown = Reflect.get(body, "nextCursor");
  return Array.isArray(Reflect.get(body, "items")) && (next === undefined || next === null || typeof next === "string");
}

interface More<T> {
  /** The first-page URL these pages belong to: a pager for another site or window is a different pager. */
  forUrl: string | null;
  rows: T[];
  pages: number;
  /** The cursor after the last extra page; null once the last page is read. */
  cursor: string | null;
  loading: boolean;
  error: Error | null;
}
const none = <T,>(forUrl: string | null): More<T> => ({ forUrl, rows: [], pages: 0, cursor: null, loading: false, error: null });

async function fetchPage<T>(url: string): Promise<PageDto<T>> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed with ${res.status} ${res.statusText}`);
  const body: unknown = await res.json();
  if (!isPage<T>(body)) throw new Error("Response is not a {items,nextCursor} page");
  return body;
}

/**
 * One list report, a page at a time: the first page as soon as there is a scope, every later page only when asked for
 * (`loadMore`), each with the site and window of the first and the cursor of the page before it. Rows stay in the
 * order the producer pages them (the byte order of their key): nothing here sorts or filters.
 */
export function usePagedReport<T>(kind: ListKind, scope: Scope | null): PagedReport<T> {
  const url = scope ? reportUrl(kind, scope) : null;
  const first = useFetch<PageDto<T>>(url);
  const [state, setState] = useState<More<T>>(none(url));
  const more = state.forUrl === url ? state : none<T>(url);

  const page = first.data && isPage<T>(first.data) ? first.data : null;
  const error = first.error ?? (first.data && !page ? new Error("Response is not a {items,nextCursor} page") : null);
  const cursor = more.pages > 0 ? more.cursor : (page?.nextCursor ?? null);
  const pagesRead = page ? 1 + more.pages : 0;
  const hasMore = Boolean(cursor) && pagesRead < MAX_PAGES;

  const loadMore = useCallback(() => {
    // Stryker disable next-line ConditionalExpression,LogicalOperator: equivalent. `!scope` only narrows the type: with no scope there is no page, so `cursor` is null and `!cursor` returns first.
    if (!scope || !cursor || more.loading) return;
    setState({ ...more, forUrl: url, loading: true, error: null });
    // An answer for a scope the screen has left is dropped whole: it must not add rows to, or end the page in flight of, the scope now shown.
    const forThisScope = (prev: More<T>, next: (own: More<T>) => More<T>): More<T> => (prev.forUrl === url ? next(prev) : prev);
    fetchPage<T>(reportUrl(kind, scope, cursor)).then(
      (next) =>
        setState((prev) =>
          forThisScope(prev, (own) => ({ forUrl: url, rows: [...own.rows, ...next.items], pages: own.pages + 1, cursor: next.nextCursor ?? null, loading: false, error: null })),
        ),
      (err: unknown) =>
        setState((prev) => forThisScope(prev, (own) => ({ ...own, loading: false, error: err instanceof Error ? err : new Error(String(err)) }))),
    );
  }, [kind, scope, url, cursor, more]);

  return {
    rows: [...(page?.items ?? []), ...more.rows],
    loading: first.loading,
    error,
    moreError: more.error,
    loadingMore: more.loading,
    hasMore,
    truncated: Boolean(cursor) && !hasMore,
    loadMore,
  };
}
