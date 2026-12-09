import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { SelectMenu } from "./ui/select/index.tsx";
import { toast } from "sonner";
import {
  TAG_GROUPS,
  GROUP_LABELS,
  classifyTag,
  defaultTagPreferences,
} from "../tags.ts";
import type { TagPreferences, TagGroup } from "../tags.ts";
import type { Menu } from "../contracts.ts";
import { ApiError } from "./api.ts";
import { Icon } from "./icon.tsx";
export function TagManager({
  menus,
  preferences,
  onSave,
  onClose,
}: {
  menus: Menu[];
  preferences: TagPreferences;
  onSave: (preferences: TagPreferences) => Promise<TagPreferences>;
  onClose: () => void;
}) {
  const [draft, setDraft] = React.useState<TagPreferences>(() =>
      structuredClone(preferences),
    ),
    [search, setSearch] = React.useState(""),
    [group, setGroup] = React.useState(""),
    [busy, setBusy] = React.useState(false),
    [error, setError] = React.useState(""),
    [conflict, setConflict] = React.useState(false);
  const options = TAG_GROUPS.map((value) => ({
    value,
    label: GROUP_LABELS[value],
  }));
  const tags = menus.filter(
    (tag) =>
      (!search.trim() ||
        tag.name
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase())) &&
      (!group || classifyTag(tag, draft) === group),
  );
  function pin(id: string) {
    setDraft((value) => ({
      ...value,
      pinned: value.pinned.includes(id)
        ? value.pinned.filter((tag) => tag !== id)
        : [...value.pinned, id],
      hidden: value.hidden.filter((tag) => tag !== id),
    }));
  }
  function show(id: string, visible: boolean) {
    setDraft((value) => ({
      ...value,
      hidden: visible
        ? value.hidden.filter((tag) => tag !== id)
        : [...new Set([...value.hidden, id])],
      pinned: visible ? value.pinned : value.pinned.filter((tag) => tag !== id),
    }));
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      const managed = new Set([
        ...draft.pinned,
        ...draft.hidden,
        ...Object.keys(draft.groups),
      ]);
      await onSave({
        ...draft,
        knownTags: menus
          .filter((tag) => managed.has(tag.id))
          .map((tag) => ({ id: tag.id, name: tag.name })),
      });
      toast.success("标签设置已保存");
      onClose();
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      setConflict(
        e instanceof ApiError && e.code === "TAG_PREFERENCES_CONFLICT",
      );
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="scys-overlay" />
        <Dialog.Content
          className="scys-dialog scys-tag-dialog"
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document
              .querySelector<HTMLButtonElement>('[data-scys-manage="true"]')
              ?.focus();
          }}
        >
          <header>
            <Dialog.Title>标签管理</Dialog.Title>
            <Dialog.Close
              className="scys-icon-button"
              disabled={busy}
              aria-label="关闭标签管理"
            >
              <Icon name="close" />
            </Dialog.Close>
          </header>
          <Dialog.Description>
            固定常用标签，调整分组和显示范围。设置仅影响当前账号，不修改官网标签。
          </Dialog.Description>
          <div className="scys-tag-manager-tools">
            <input
              type="search"
              aria-label="搜索标签"
              placeholder="搜索标签"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <SelectMenu
              aria-label="标签分组筛选"
              value={group}
              options={[{ value: "", label: "全部分组" }, ...options]}
              onValueChange={setGroup}
              menuClassName="scys-tag-menu"
            />
          </div>
          <p className="scys-note scys-tag-catalogue-note">
            当前可用 {menus.length} 个标签 · 来源于官方 MCP
            常用标签及当前已读帖子。分组参考页面预设，可自行调整。
          </p>
          <div className="scys-tag-manager-list">
            {tags.length ? (
              tags.map((tag) => (
                <div
                  key={tag.id}
                  className="scys-tag-manager-row"
                  data-testid={`tag-row-${tag.id}`}
                >
                  <div className="scys-tag-name">
                    <strong title={tag.name}>{tag.name}</strong>
                    {tag.topicCount !== undefined && (
                      <small>
                        {tag.topicCount.toLocaleString("zh-CN")} 条内容
                      </small>
                    )}
                  </div>
                  <SelectMenu
                    aria-label={`${tag.name}所属分组`}
                    value={classifyTag(tag, draft)}
                    options={options}
                    onValueChange={(value) =>
                      setDraft((current) => ({
                        ...current,
                        groups: {
                          ...current.groups,
                          [tag.id]: value as TagGroup,
                        },
                      }))
                    }
                    disabled={busy}
                    menuClassName="scys-tag-menu"
                  />
                  <button
                    type="button"
                    className={
                      "scys-icon-button" +
                      (draft.pinned.includes(tag.id) ? " is-pinned" : "")
                    }
                    aria-label={`${draft.pinned.includes(tag.id) ? "取消常用" : "固定常用"} ${tag.name}`}
                    aria-pressed={draft.pinned.includes(tag.id)}
                    disabled={busy}
                    onClick={() => pin(tag.id)}
                  >
                    <Icon name="star" />
                  </button>
                  <label className="scys-tag-visible">
                    <input
                      type="checkbox"
                      aria-label={`显示 ${tag.name}`}
                      checked={!draft.hidden.includes(tag.id)}
                      disabled={busy}
                      onChange={(event) => show(tag.id, event.target.checked)}
                    />
                    <span>显示</span>
                  </label>
                </div>
              ))
            ) : (
              <p className="scys-tag-no-results">
                没有找到匹配标签，试试其他关键词或分组。
              </p>
            )}
          </div>
          {error && (
            <p className="scys-field-error" role="alert">
              {error}
              {conflict && "。请取消并重新打开管理面板。"}
            </p>
          )}
          <footer>
            <button
              type="button"
              className="scys-text-button"
              disabled={busy}
              onClick={() => {
                setDraft({
                  ...defaultTagPreferences(),
                  revision: draft.revision,
                });
                setSearch("");
                setGroup("");
              }}
            >
              恢复默认
            </button>
            <span />
            <Dialog.Close className="scys-button" disabled={busy}>
              取消
            </Dialog.Close>
            <button
              type="button"
              className="scys-button scys-primary"
              disabled={busy || conflict}
              onClick={() => void save()}
            >
              {busy ? "保存中…" : "保存设置"}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
