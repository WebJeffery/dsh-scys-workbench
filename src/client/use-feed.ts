import { asFavorited } from "./favorites.tsx";
import { useLocalFollows } from "./use-local-follows.ts";
import { useTagPreferences } from "./use-tag-preferences.ts";
import {
  classifyTag,
  reconcileTagSelection,
  selectTag,
  mergeTagCatalogue,
} from "../tags.ts";
import type { TagPreferences } from "../tags.ts";
import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { toast } from "sonner";
import { ApiError } from "./api.ts";
import type { Api } from "./api.ts";
import type {
  Post,
  FeedQuery,
  FeedPage,
  EffectiveRange,
  Menu,
} from "../contracts.ts";
export const initialQuery: FeedQuery = {
  source: "all",
  kind: "hot",
  orderBy: "gmt_create",
  pageIndex: 1,
};
export function authorQuery(
  author: NonNullable<FeedQuery["author"]>,
): FeedQuery {
  return { ...initialQuery, kind: "all", author };
}
export function useFeed(
  api: Api,
  ready: boolean,
  version: number,
  restoredQuery = initialQuery,
) {
  const tagSettings = useTagPreferences(api, ready, version);
  const [menuLoading, setMenuLoading] = useState(true),
    [menuError, setMenuError] = useState(""),
    [menuVersion, setMenuVersion] = useState(0);
  const [query, setQuery] = useState<FeedQuery>(restoredQuery),
    [remoteMenus, setMenus] = useState<Menu[]>([]),
    [page, setPage] = useState<
      FeedPage & { effectiveRange?: EffectiveRange | null }
    >({ items: [], total: null, hasNext: false }),
    [loading, setLoading] = useState(false),
    [error, setError] = useState<Error | null>(null),
    [reload, setReload] = useState(0),
    [retryAt, setRetryAt] = useState(0),
    [clock, setClock] = useState(Date.now());
  const localFollows = useLocalFollows(
    api, ready && (!!query.author || query.source === "followed"), version,
  );
  const sequence = useRef(0);
  const previousFeed = useRef(initialQuery);
  const menus = useMemo(
    () =>
      mergeTagCatalogue(remoteMenus, tagSettings.preferences.knownTags ?? []),
    [remoteMenus, tagSettings.preferences.knownTags],
  );
  useEffect(() => {
    setPage({ items: [], total: null, hasNext: false });
    previousFeed.current = initialQuery;
    setMenus([]);
    setError(null);
    setRetryAt(0);
  }, [api, ready, version]);
  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController();
    setMenuLoading(true);
    setMenuError("");
    api
      .menus(abort.signal)
      .then(setMenus)
      .catch((e) => {
        if (!abort.signal.aborted) {
          setMenuError(e.message);
          toast.error(e.message);
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) setMenuLoading(false);
      });
    return () => abort.abort();
  }, [api, ready, version, menuVersion]);
  useEffect(() => {
    if (!ready) return;
    const abort = new AbortController(),
      seq = ++sequence.current;
    setLoading(true);
    if (query.author || query.source === "favorites")
      setPage({ items: [], total: null, hasNext: false });
    setError(null);
    api
      .topics(query, abort.signal)
      .then((next) => {
        if (!abort.signal.aborted && sequence.current === seq) {
          if (
            query.source === "favorites" &&
            !next.items.length &&
            (query.pageIndex ?? 1) > 1
          ) {
            setQuery({ ...query, pageIndex: 1 });
            return;
          }
          setPage(next);
          setRetryAt(0);
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted && sequence.current === seq) {
          setError(e);
          if (e instanceof ApiError && e.retryAfterSeconds !== undefined)
            setRetryAt(Date.now() + e.retryAfterSeconds * 1000);
          toast.error(e.message);
        }
      })
      .finally(() => {
        if (!abort.signal.aborted && sequence.current === seq)
          setLoading(false);
      });
    return () => abort.abort();
  }, [api, ready, version, query, reload]);
  useEffect(() => {
    if (!retryAt) return;
    const timer = setInterval(() => setClock(Date.now()), 500);
    return () => clearInterval(timer);
  }, [retryAt]);
  useEffect(() => {
    if (menuLoading || tagSettings.loading || menuError || tagSettings.error)
      return;
    setQuery((q) => {
      const ids = q.tagIds ?? (q.menuId ? [q.menuId] : []),
        next = reconcileTagSelection(ids, menus, tagSettings.preferences);
      return ids.length === next.length && ids.every((id, i) => id === next[i])
        ? q
        : { ...q, menuId: undefined, tagIds: next, pageIndex: 1 };
    });
  }, [
    menus,
    menuLoading,
    menuError,
    tagSettings.preferences,
    tagSettings.loading,
    tagSettings.error,
  ]);
  const change = useCallback(
    (patch: Partial<FeedQuery>) =>
      setQuery((q) => ({ ...q, ...patch, pageIndex: 1 })),
    [],
  );
  async function saveTags(value: TagPreferences) {
    const saved = await tagSettings.save(value);
    setQuery((q) => ({
      ...q,
      menuId: undefined,
      tagIds: reconcileTagSelection(
        q.tagIds ?? (q.menuId ? [q.menuId] : []),
        menus,
        saved,
      ),
      pageIndex: 1,
    }));
    return saved;
  }
  function choosePostTag(tag: Menu) {
    if (tagSettings.preferences.hidden.includes(tag.id)) {
      toast.info("该标签已隐藏，请在标签管理中显示后筛选");
      return;
    }
    if (!menus.some((item) => item.id === tag.id))
      setMenus((items) => [...items, tag]);
    setQuery((q) => ({
      ...q,
      menuId: undefined,
      tagIds: selectTag(
        q.tagIds ?? [],
        classifyTag(tag, tagSettings.preferences),
        tag.id,
        menus.some((item) => item.id === tag.id) ? menus : [...menus, tag],
        { ...tagSettings.preferences, hidden: [] },
      ),
      pageIndex: 1,
    }));
  }
  function replaceQuery(next: FeedQuery) {
    setPage({ items: [], total: null, hasNext: false });
    setError(null);
    setLoading(true);
    setQuery(next);
  }
  function selectSource(source: NonNullable<FeedQuery["source"]>) {
    if (source === (query.source ?? "all")) return;
    if (source === "favorites") {
      previousFeed.current = query;
      replaceQuery({ source, kind: "all", pageIndex: 1 });
    } else if (query.source === "favorites") {
      const previous = previousFeed.current;
      replaceQuery({
        ...previous,
        source,
        pageIndex: previous.source === source ? previous.pageIndex : 1,
      });
    } else {
      change({ source });
    }
  }
  function favoriteSaved(post: Post) {
    if (query.source === "favorites") {
      setReload((n) => n + 1);
      return;
    }
    setPage((previous) => ({
      ...previous,
      items: previous.items.map((item) =>
        item.entityType === post.entityType && item.entityId === post.entityId
          ? asFavorited(item)
          : item,
      ),
    }));
  }
  return {
    replaceQuery,
    selectSource,
    favoriteSaved,
    localFollows,
    reload,
    tagPreferences: tagSettings.preferences,
    tagsLoading: menuLoading || tagSettings.loading,
    tagsError: menuError || tagSettings.error,
    saveTags,
    choosePostTag,
    reloadTags: () => {
      setMenuVersion((n) => n + 1);
      tagSettings.reload();
    },
    query,
    menus,
    page,
    loading,
    error,
    change,
    retrySeconds: Math.max(0, Math.ceil((retryAt - clock) / 1000)),
    refresh: () => setReload((n) => n + 1),
    setPage: (pageIndex: number) => setQuery((q) => ({ ...q, pageIndex })),
    clear: () =>
      setQuery(
        query.source === "favorites"
          ? { source: "favorites", kind: "all", pageIndex: 1 }
          : query.author
            ? authorQuery(query.author)
            : { ...initialQuery },
      ),
  };
}
