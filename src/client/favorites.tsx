import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { FolderInput } from "lucide-react";
import { toast } from "sonner";
import type { FavoriteFolder, FavoriteMembership, Post } from "../contracts.ts";
import type { Api } from "./api.ts";
import type { useFeed } from "./use-feed.ts";
import { Icon } from "./icon.tsx";
import { SelectMenu } from "./ui/select/index.tsx";
import { Button } from "./ui/picker/controls.tsx";

export function FavoriteTabs({
  api,
  feed,
}: {
  api: Api;
  feed: ReturnType<typeof useFeed>;
}) {
  const { query, page, reload, change } = feed;
  const [folders, setFolders] = React.useState<FavoriteFolder[]>();
  const [error, setError] = React.useState("");
  const [total, setTotal] = React.useState<number | null>(null);
  const [retry, setRetry] = React.useState(0);
  React.useEffect(() => {
    if (
      !query.folderId &&
      !query.keyword &&
      !feed.loading &&
      page.total !== null
    )
      setTotal(page.total);
  }, [page.total, query.folderId, query.keyword, feed.loading]);
  React.useEffect(() => {
    const controller = new AbortController();
    setError("");
    api
      .favoriteFolders(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setFolders(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [api, reload, retry]);

  const selected = query.folderId;
  return (
    <div
      className="scys-tabs scys-favorite-tabs"
      role="group"
      aria-label="收藏范围"
    >
      <Button
        variant="plain"
        aria-pressed={!selected}
        className={!selected ? "is-active" : ""}
        onClick={() => change({ folderId: undefined })}
      >
        全部收藏 {total ?? ""}
      </Button>
      {error ? (
        <Button
          variant="ghost"
          title={error}
          onClick={() => setRetry((n) => n + 1)}
        >
          重试收藏夹
        </Button>
      ) : (
        <Button
          variant="plain"
          aria-pressed={!!selected}
          disabled={!folders?.length}
          className={selected ? "is-active" : ""}
          onClick={() => change({ folderId: selected ?? folders?.[0]?.id })}
        >
          收藏夹 {folders?.length ?? ""}
        </Button>
      )}
      {selected && folders && (
        <SelectMenu
          aria-label="选择收藏夹"
          value={selected}
          placeholder="收藏夹不可用"
          options={folders.map((f) => ({
            value: f.id,
            label: f.name + (f.count === null ? "" : " · " + f.count),
          }))}
          onValueChange={(folderId) => change({ folderId })}
        />
      )}
    </div>
  );
}

export function asFavorited(post: Post): Post {
  if (post.favorited) return post;
  const count = post.counts.favorites;
  return {
    ...post,
    favorited: true,
    counts: { ...post.counts, favorites: count === null ? null : count + 1 },
  };
}

export type FavoriteProps = {
  post: Post;
  api: Api;
  onSaved: (post: Post) => void;
};

export function FavoriteAction({
  post,
  api,
  onSaved,
  placement = "stats",
}: FavoriteProps & { placement?: "stats" | "transfer" | "sidebar" }) {
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const transfer = placement === "transfer";
  const sidebar = placement === "sidebar";
  const count = post.counts.favorites;
  const title = transfer
    ? "转移收藏"
    : post.favorited
      ? "管理收藏"
      : "收藏帖子";
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!saving) setOpen(next);
      }}
    >
      <Dialog.Trigger asChild>
        <Button
          variant={placement === "stats" ? "plain" : "ghost"}
          className={
            transfer
              ? "scys-transfer"
              : sidebar
                ? "scys-reader-favorite"
                : "scys-favorite-star"
          }
          data-saved={!!post.favorited}
          title={
            sidebar && count !== null
              ? title + " · " + count + " 人收藏"
              : title
          }
          aria-label={
            sidebar
              ? (post.favorited ? "已收藏，管理收藏" : "收藏帖子") +
                (count !== null ? "，收藏数 " + count : "")
              : title + "：" + (post.title || "帖子")
          }
        >
          {transfer ? (
            <>
              <FolderInput size={16} aria-hidden />
              转移
            </>
          ) : sidebar ? (
            <>
              <Icon name="star" size={18} />
              <span>{post.favorited ? "已收藏" : "收藏"}</span>
              {count !== null && (
                <span className="scys-favorite-count" aria-hidden="true">
                  {count > 999 ? "999+" : count}
                </span>
              )}
            </>
          ) : (
            <>
              <Icon name="star" size={20} />
              {count ?? "—"}
            </>
          )}
        </Button>
      </Dialog.Trigger>
      {open && (
        <FavoriteDialog
          api={api}
          post={post}
          saving={saving}
          setSaving={setSaving}
          onSaved={onSaved}
          close={() => setOpen(false)}
        />
      )}
    </Dialog.Root>
  );
}

function FavoriteDialog({
  api,
  post,
  onSaved,
  saving,
  setSaving,
  close,
}: FavoriteProps & {
  saving: boolean;
  setSaving: (value: boolean) => void;
  close: () => void;
}) {
  const [folders, setFolders] = React.useState<FavoriteFolder[]>([]);
  const [membership, setMembership] = React.useState<FavoriteMembership>();
  const [target, setTarget] = React.useState("");
  const [keep, setKeep] = React.useState(false);
  const [error, setError] = React.useState("");
  const [retry, setRetry] = React.useState(0);
  const { entityType, entityId } = post;
  React.useEffect(() => {
    const controller = new AbortController();
    setError("");
    setTarget("");
    Promise.all([
      api.favoriteFolders(controller.signal),
      api.favoriteStatus({ entityId, entityType }, controller.signal),
    ])
      .then(([list, current]) => {
        if (controller.signal.aborted) return;
        setFolders(list);
        setMembership(current);
        setTarget(
          current.favorited
            ? ""
            : ((list.find((f) => f.isDefault) ?? list[0])?.id ?? ""),
        );
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [api, entityId, entityType, retry]);

  const moving = membership?.favorited;
  const current = membership?.folderIds ?? [];
  const available = folders.filter((f) => !current.includes(f.id));
  const action = !moving ? "add" : keep ? "copy" : "move";
  const label = !moving ? "确认收藏" : keep ? "加入收藏夹" : "确认转移";

  async function submit() {
    if (saving || !membership || !available.some((f) => f.id === target))
      return;
    setSaving(true);
    setError("");
    try {
      await api.saveFavorite(post, target, action);
      toast.success(action === "move" ? "收藏已转移" : "已加入收藏夹");
      close();
      onSaved(post);
    } catch (e) {
      setError(e instanceof Error ? e.message : "收藏失败，请刷新后重试");
      setMembership(undefined);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog.Portal>
      <Dialog.Overlay className="scys-overlay" />
      <Dialog.Content className="scys-dialog scys-favorite-dialog">
        <header>
          <Dialog.Title>
            {membership ? (moving ? "转移收藏" : "收藏帖子") : "管理收藏"}
          </Dialog.Title>
          <Button
            variant="ghost"
            className="scys-icon-button"
            disabled={saving}
            aria-label="关闭收藏弹窗"
            title="关闭"
            onClick={close}
          >
            <Icon name="close" />
          </Button>
        </header>
        <Dialog.Description>
          {post.title || post.body.slice(0, 60) || "帖子"}
        </Dialog.Description>
        {error ? (
          <div role="alert" className="scys-field-error">
            {error}
            <Button variant="ghost" onClick={() => setRetry((n) => n + 1)}>
              重新读取
            </Button>
          </div>
        ) : !membership ? (
          <p role="status">正在读取收藏夹…</p>
        ) : (
          <>
            {moving && (
              <p>
                <span className="scys-folder-label">当前收藏夹</span>
                {folders
                  .filter((f) => current.includes(f.id))
                  .map((f) => f.name)
                  .join("、") || "未知"}
              </p>
            )}
            {available.length ? (
              <>
                <SelectMenu
                  aria-label="目标收藏夹"
                  value={target}
                  onValueChange={setTarget}
                  disabled={saving}
                  placeholder="选择目标收藏夹"
                  options={available.map((f) => ({
                    value: f.id,
                    label: f.name,
                  }))}
                />
                {moving && (
                  <>
                    <SelectMenu
                      aria-label="转移方式"
                      value={keep ? "copy" : "move"}
                      disabled={saving}
                      options={[
                        { value: "move", label: "转移到目标收藏夹" },
                        {
                          value: "copy",
                          label: "保留原收藏夹，同时加入目标夹",
                        },
                      ]}
                      onValueChange={(value) => setKeep(value === "copy")}
                    />
                    {!keep && (
                      <p>
                        确认后，帖子将从所有原收藏夹移出，只保留在目标收藏夹。
                      </p>
                    )}
                  </>
                )}
              </>
            ) : (
              <p role="status">
                {moving
                  ? "没有其他可转入的收藏夹，可先在生财官网新建收藏夹。"
                  : "暂无可用收藏夹。"}
              </p>
            )}
          </>
        )}
        <footer>
          <Button
            variant="outline"
            className="scys-button"
            disabled={saving}
            onClick={close}
          >
            取消
          </Button>
          <Button
            variant="primary"
            className="scys-button scys-primary"
            disabled={saving || !membership || !target || !available.length}
            onClick={() => void submit()}
          >
            {saving ? "正在保存…" : label}
          </Button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
