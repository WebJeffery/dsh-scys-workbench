import { Button } from "./ui/picker/controls.tsx";
import { MessageCircle, Sparkles } from "lucide-react";
import "./shared/assistant/assistant.css";
import { PLUGIN_ID, PLUGIN_TITLE } from "../plugin.ts";
import { AssistantSplitView } from "./assistant/split-view.tsx";
import { ScysAssistantPanel } from "./assistant/panel.tsx";
import { useAssistant } from "./assistant/use-assistant.ts";
import { articleContext, feedContext } from "./assistant/context.ts";
import React from "react";
import { useAuthorization, AuthorizationControl } from "./authorization.tsx";
import type { AuthorizationContext } from "./authorization.tsx";
import { toast, Toaster } from "sonner";
import { createApi } from "./api.ts";
import type { Api, Status } from "./api.ts";
import type { Author, Post } from "../contracts.ts";
import { useFeed, authorQuery, initialQuery } from "./use-feed.ts";
import {
  readBrowsingState,
  saveBrowsingState,
  type PostRef,
  type BrowsingView,
} from "./browsing-state.ts";
import type { AssistantContext } from "../assistant/contracts.ts";
import { KnowledgeComposer } from "./knowledge-composer.tsx";
import {
  submitKnowledgeQuestion,
  type KnowledgeSessions,
} from "./knowledge-chat.ts";
import type { FeishuStatus } from "../feishu.ts";
import { FeishuDialog, isFeishuOnline } from "./feishu-dialog.tsx";
import { Feed } from "./feed.tsx";
import { Settings } from "./settings.tsx";
import { Reader } from "./reader.tsx";
import { Brand, Icon, SidebarBrand } from "./icon.tsx";
import "./ui/interaction.css";
import "./styles.css";
export function ScysPage({
  context,
}: {
  context?: AuthorizationContext & {
    account?: { id: string };
    active?: boolean;
    navigate?: (path: string) => void;
    knowledgeSessions?: KnowledgeSessions;
    openSession?: (sessionId: string) => void;
  };
} = {}) {
  const [restored] = React.useState(readBrowsingState);
  const [api] = React.useState<Api>(() => createApi()),
    [status, setStatus] = React.useState<Status | null>(null),
    [error, setError] = React.useState(""),
    [settings, setSettings] = React.useState(false),
    [feishuOpen, setFeishuOpen] = React.useState(false),
    [feishuStatus, setFeishuStatus] = React.useState<FeishuStatus>(),
    [version, setVersion] = React.useState(0),
    [post, setPost] = React.useState<Post | PostRef | null>(restored.article),
    [search, setSearch] = React.useState("");
  const [origin, setOrigin] = React.useState<BrowsingView | undefined>(restored.origin);
  const [authorHint, setAuthorHint] = React.useState<Author>();
  const scroll = React.useRef<HTMLDivElement>(null);
  const positions = React.useRef({
    listScroll: restored.listScroll,
    articleScroll: restored.articleScroll,
  });
  const needsScroll = React.useRef(true);
  const feed = useFeed(api, !!status?.configured, version, restored.query);
  const [detail, setDetail] = React.useState<Post | null>(null);
  const persistView = React.useCallback(() => {
    if (status?.configured && !error)
      saveBrowsingState({
        query: feed.query,
        origin,
        article: post,
        ...positions.current,
      });
  }, [status?.configured, error, feed.query, post, origin]);
  React.useLayoutEffect(() => {
    if (!needsScroll.current || !status?.configured || error || !scroll.current)
      return;
    const offset = post
      ? positions.current.articleScroll
      : positions.current.listScroll;
    // The tag header changes height when its catalogue finishes loading.
    if (
      offset > 0 &&
      (post
        ? !detail
        : feed.loading || feed.tagsLoading || (!feed.page.items.length && !feed.error && feed.page.total === null))
    )
      return;
    needsScroll.current = false;
    scroll.current.scrollTop = offset;
  }, [
    status?.configured,
    error,
    post,
    detail,
    feed.page.items,
    feed.loading,
    feed.tagsLoading,
    feed.error,
    feed.page.total,
  ]);
  React.useLayoutEffect(persistView, [persistView]);

  function openPost(next: Post) {
    positions.current.listScroll = scroll.current?.scrollTop ?? 0;
    positions.current.articleScroll = 0;
    needsScroll.current = true;
    setDetail(null);
    setPost(next);
  }

  function returnToList() {
    needsScroll.current = true;
    positions.current.articleScroll = 0;
    setDetail(null);
    setPost(null);
  }

  function openAuthor(author: Author) {
    if (!author.ref) return;
    if (feed.query.author) {
      returnToList();
      return;
    }
    setOrigin({ query: feed.query, article: post, ...positions.current });
    setAuthorHint(author);
    positions.current.listScroll = 0;
    returnToList();
    setSearch("");
    feed.replaceQuery(authorQuery(author.ref));
  }

  function leaveAuthor() {
    const query = origin?.query ?? initialQuery;
    positions.current = {
      listScroll: origin?.listScroll ?? 0,
      articleScroll: origin?.articleScroll ?? 0,
    };
    needsScroll.current = true;
    setDetail(null);
    setPost(origin?.article ?? null);
    setOrigin(undefined);
    setAuthorHint(undefined);
    setSearch(query.keyword ?? "");
    feed.replaceQuery(query);
  }

  function returnHome() {
    positions.current.listScroll = 0;
    returnToList();
    setSearch("");
    setOrigin(undefined);
    setAuthorHint(undefined);
    feed.replaceQuery({ ...initialQuery });
    scroll.current?.scrollTo(0, 0);
  }

  const viewContext = React.useMemo<AssistantContext>(() => {
    if (!post) return feedContext(feed.page.items, feed.query);
    if (detail) return articleContext(detail);
    return "title" in post
      ? { ...articleContext(post), completeness: "summary" }
      : {
          kind: "article",
          title: "帖子详情",
          completeness: "summary",
          posts: [],
        };
  }, [post, detail, feed.page.items, feed.query]);
  const assistant = useAssistant({
    api,
    viewContext,
    viewKey: post
      ? "article:" + post.entityType + ":" + post.entityId
      : "feed:" + JSON.stringify(feed.query),
    scope: context?.account?.id ?? "",
    active: context?.active ?? true,
    viewError: !post
      ? feed.loading
        ? "列表正在刷新，请稍候。"
        : feed.error
          ? "列表刷新失败，请先重试列表，再引用当前内容。"
          : ""
      : "",
  });
  const opener = React.useRef<HTMLElement | null>(null);
  const wasOpen = React.useRef(false);
  React.useEffect(() => {
    if (assistant.open && !wasOpen.current)
      opener.current = document.activeElement as HTMLElement;
    if (!assistant.open && wasOpen.current && opener.current?.isConnected)
      opener.current.focus();
    wasOpen.current = assistant.open;
  }, [assistant.open]);
  React.useEffect(() => {
    const abort = new AbortController();
    api
      .status(abort.signal)
      .then((next) => {
        if (abort.signal.aborted) return;
        setStatus(next);
        if (!next.configured) {
          saveBrowsingState(null);
          positions.current = { listScroll: 0, articleScroll: 0 };
          setOrigin(undefined);
          setAuthorHint(undefined);
          setPost(null);
          setDetail(null);
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) {
          setError(e.message);
          toast.error(e.message);
        }
      });
    return () => abort.abort();
  }, [api, version]);
  function configured(next: Status) {
    if (next.auth === "oauth" && next.state === "connected") setSettings(false);
    saveBrowsingState(null);
    returnHome();
    setStatus(next);
    setVersion((n) => n + 1);
  }
  React.useEffect(() => {
    setSearch(feed.query.keyword ?? "");
  }, [feed.query.keyword, feed.query.source]);
  const feishuButton = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    if (feishuOpen || context?.active === false) return;
    const abort = new AbortController();
    let timeout: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const state = await api.feishuStatus(abort.signal);
        if (!abort.signal.aborted) setFeishuStatus(state);
      } catch {
        if (!abort.signal.aborted) setFeishuStatus(undefined);
      } finally {
        if (!abort.signal.aborted) timeout = setTimeout(refresh, 30_000);
      }
    }
    void refresh();
    return () => { abort.abort(); clearTimeout(timeout); };
  }, [api, context?.active, feishuOpen]);
  const feishuOnline = isFeishuOnline(feishuStatus);
  const authorization = useAuthorization(api, configured, context);
  const knowledgeSessions = context?.knowledgeSessions;
  return (
    <div className="scys-app">
      <style>{workbenchStyles}</style>
      <Toaster position="bottom-right" />
      <header
        className={"scys-header" + (status?.configured ? " has-search" : "")}
      >
        <div className="scys-heading">
          <h1>
            <Button variant="plain"
              className="scys-home-button"
              type="button"
              aria-label={`返回${PLUGIN_TITLE}首页`}
              onClick={returnHome}
            >
              <Brand size={28} />
              <span className="scys-home-title">{PLUGIN_TITLE}</span>
            </Button>
          </h1>
          <span
            className={
              "scys-connection " +
              (status?.configured && !error && !feed.error ? "is-ready" : "")
            }
          >
            {status?.configured
              ? feed.error
                ? "连接需检查"
                : "官方 MCP"
              : "未连接"}
          </span>
        </div>
        <div className="scys-header-actions">
          {status?.configured && feed.error && (
            <Button variant="outline"
              className="scys-button"
              disabled={authorization.phase !== "idle"}
              onClick={() => void authorization.start()}
            >
              重新授权连接
            </Button>
          )}
          {status?.configured && (
            <form
              className="scys-search"
              role="search"
              onSubmit={(event) => {
                event.preventDefault();
                positions.current.listScroll = 0;
                returnToList();
                feed.change({ keyword: search });
                scroll.current?.scrollTo(0, 0);
              }}
            >
              <Icon name="search" size={16} />
              <input
                type="search"
                aria-label={feed.query.source === "favorites" ? "搜索收藏" : feed.query.author ? "搜索该作者的帖子" : "搜索帖子"}
                placeholder={feed.query.source === "favorites" ? "搜索收藏" : feed.query.author ? "搜索该作者的帖子" : "搜索内容"}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <Button variant="outline" className="scys-button" type="submit">
                搜索
              </Button>
            </form>
          )}
          <Button variant="ghost"
            data-scys-assistant
            className="scys-ai-toggle"
            type="button"
            title="AI 助手"
            aria-label="AI 助手"
            aria-expanded={assistant.open}
            aria-pressed={assistant.open}
            onClick={assistant.toggle}
            hidden={!status?.configured}
          >
            <Sparkles size={18} />
            <span>AI 助手</span>
          </Button>
          <Button variant="ghost"
            ref={feishuButton}
            className="scys-ai-toggle scys-feishu-toggle"
            type="button"
            aria-label={feishuOnline ? "飞书助手，已连接" : "飞书助手"}
            aria-haspopup="dialog"
            aria-expanded={feishuOpen}
            title={feishuOnline ? "飞书助手，已连接" : "飞书助手"}
            data-online={feishuOnline}
            onClick={() => setFeishuOpen(true)}
          >
            <MessageCircle size={18} aria-hidden />
            <span>飞书助手</span>
            {feishuOnline && <i className="scys-feishu-online-dot" aria-hidden />}
          </Button>
          <Button variant="ghost"
            data-scys-settings
            className="scys-icon-button"
            aria-label="连接设置"
            title="连接设置"
            onClick={() => setSettings(true)}
          >
            <Icon name="settings" size={18} />
          </Button>
        </div>
      </header>
      <AssistantSplitView
        open={assistant.open}
        maximized={assistant.maximized}
        width={assistant.preferences.width}
        onWidthChange={assistant.setWidth}
        assistant={
          <ScysAssistantPanel
            controller={assistant}
            onConfigure={
              context?.navigate
                ? () => context.navigate!("/settings/models")
                : undefined
            }
          />
        }
      >
        <div
          className={post ? "scys-content is-reading" : "scys-content"}
          ref={scroll}
          onScroll={(event) => {
            if (needsScroll.current) return;
            positions.current[post ? "articleScroll" : "listScroll"] =
              event.currentTarget.scrollTop;
            persistView();
          }}
        >
          {error ? (
            <div className="scys-empty">
              <h2>暂时无法读取连接状态</h2>
              <p>{error}</p>
              <Button variant="outline"
                className="scys-button"
                onClick={() => {
                  setError("");
                  setVersion((n) => n + 1);
                }}
              >
                重试
              </Button>
            </div>
          ) : !status ? (
            <div className="scys-empty">
              <p>正在读取连接…</p>
            </div>
          ) : !status.configured ? (
            <div className="scys-welcome">
              <Brand size={58} />
              <h2>连接生财账号</h2>
              <p>通过官方 MCP 搜索帖子、浏览热门内容和阅读精华。</p>
              <AuthorizationControl control={authorization} />
              <Button variant="ghost"
                className="scys-text-button scys-advanced-link"
                onClick={() => setSettings(true)}
              >
                高级设置
              </Button>
              <a
                href="https://scys.com/onepage/mcpHelp"
                target="_blank"
                rel="noreferrer"
              >
                了解官方 MCP ↗
              </a>
            </div>
          ) : (
            <>
              <div hidden={!!post}>
                <Feed
                  feed={feed}
                  api={api}
                  authorHint={authorHint}
                  onOpenAuthor={openAuthor}
                  onLeaveAuthor={leaveAuthor}
                  originIsArticle={!!origin?.article}
                  onAssist={(p) => void assistant.openForPost(p)}
                  onOpenPost={openPost}
                />
              </div>
              {post && (
                <Reader
                  key={post.entityType + ":" + post.entityId}
                  api={api}
                  post={post}
                  viewport={scroll}
                  onDetail={setDetail}
                  onAssist={(p) => void assistant.openForPost(p)}
                  onOpenAuthor={openAuthor}
                  inAuthor={!!feed.query.author}
                  onFavoriteSaved={feed.favoriteSaved}
                  onBack={returnToList}
                />
              )}
            </>
          )}
        </div>
        <KnowledgeComposer
          connected={!!status?.configured}
          submit={
            knowledgeSessions
              ? (question) =>
                  submitKnowledgeQuestion(knowledgeSessions, api.enableKnowledge, question)
              : undefined
          }
          open={context?.openSession}
        />
      </AssistantSplitView>
      {feishuOpen && (
        <FeishuDialog
          api={api}
          connected={!!status?.configured}
          state={feishuStatus}
          setState={setFeishuStatus}
          close={() => setFeishuOpen(false)}
          restoreFocus={() => feishuButton.current?.focus()}
        />
      )}
      {settings && (
        <Settings
          authorizing={authorization.phase !== "idle"}
          authorization={
            <AuthorizationControl
              control={authorization}
              reconnect={!!status?.configured}
            />
          }
          api={api}
          configured={!!status?.configured}
          onClose={() => setSettings(false)}
          onConfigured={configured}
        />
      )}
    </div>
  );
}
export const name = PLUGIN_ID;
export const inject = ["slots"];
interface Slots {
  inject(name: string, callback: () => unknown): unknown;
  register(
    config: Record<string, unknown>,
    component: React.ComponentType,
  ): () => void;
}
interface ClientServices {
  sessions: KnowledgeSessions;
  uiWorkspace: { openSession(sessionId: string): void };
}
export function apply(ctx: {
  slots: Slots;
  get<K extends keyof ClientServices>(name: K): ClientServices[K] | undefined;
}) {
  const desktop = location.protocol === "dsh-app:";
  function Workbench() {
    const sessions = ctx.get("sessions");
    const workspace = ctx.get("uiWorkspace");
    return (
      <ScysPage
        context={{
          openExternal: desktop
            ? async (url) => { window.open(url, "_blank", "noopener,noreferrer"); }
            : undefined,
          knowledgeSessions: sessions,
          openSession: workspace
            ? (sessionId) => workspace.openSession(sessionId)
            : undefined,
        }}
      />
    );
  }
  ctx.slots.inject("main", () =>
    ctx.slots.register(
      { name: "main", key: PLUGIN_ID, label: PLUGIN_TITLE },
      Workbench,
    ),
  );
  ctx.slots.inject("sidebar.panellist", () =>
    ctx.slots.register(
      {
        name: "sidebar.panellist",
        id: PLUGIN_ID,
        order: 60,
        label: () => PLUGIN_TITLE,
      },
      SidebarBrand,
    ),
  );
}
