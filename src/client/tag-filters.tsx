import React from "react";
import {
  TAG_GROUPS,
  GROUP_LABELS,
  groupTags,
  selectTag,
  classifyTag,
} from "../tags.ts";
import type { TagPreferences, TagGroup } from "../tags.ts";
import type { Menu } from "../contracts.ts";
export function TagFilters({
  menus,
  preferences,
  selected,
  onChange,
  onManage,
  loading,
  error,
  onRetry,
}: {
  menus: Menu[];
  preferences: TagPreferences;
  selected: string[];
  onChange: (ids: string[]) => void;
  onManage: () => void;
  loading: boolean;
  error: string;
  onRetry: () => void;
}) {
  const [expanded, setExpanded] = React.useState<
      Partial<Record<TagGroup, boolean>>
    >({}),
    [collapsed, setCollapsed] = React.useState(false);
  const groupsId = React.useId();
  const groups = groupTags(menus, preferences),
    byId = new Map(menus.map((tag) => [tag.id, tag]));
  const pinned = preferences.pinned
    .map((id) => byId.get(id))
    .filter(
      (tag): tag is Menu => !!tag && !preferences.hidden.includes(tag.id),
    );
  function choose(tag: Menu) {
    onChange(
      selectTag(
        selected,
        classifyTag(tag, preferences),
        tag.id,
        menus,
        preferences,
      ),
    );
  }
  return (
    <section className="scys-tag-filters" aria-label="标签筛选">
      <div className="scys-tag-header">
        <span>标签筛选</span>
        <div className="scys-tag-header-actions">
          <button
            type="button"
            className="scys-text-button"
            data-scys-manage="true"
            disabled={loading || !!error || !menus.length}
            onClick={onManage}
          >
            标签管理
          </button>
          <button
            type="button"
            className="scys-text-button"
            aria-label={`${collapsed ? "展开" : "收起"}标签筛选`}
            aria-expanded={!collapsed}
            aria-controls={groupsId}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? "展开 ⌄" : "收起 ⌃"}
          </button>
        </div>
      </div>
      {error ? (
        <div className="scys-inline-error" role="alert">
          <span>标签设置暂不可用：{error}</span>
          <button type="button" className="scys-button" onClick={onRetry}>
            重试标签
          </button>
        </div>
      ) : (
        <div id={groupsId} hidden={collapsed}>
          {loading ? (
            <p className="scys-tag-note" role="status">
              正在读取标签…
            </p>
          ) : (
            <>
              {!!pinned.length && (
                <div
                  className="scys-tag-row"
                  role="group"
                  aria-label="常用标签"
                >
                  <span className="scys-tag-label">常用：</span>
                  <div className="scys-tag-options">
                    {pinned.map((tag) => (
                      <button
                        type="button"
                        key={tag.id}
                        aria-pressed={selected.includes(tag.id)}
                        className={selected.includes(tag.id) ? "is-active" : ""}
                        onClick={() => choose(tag)}
                      >
                        {tag.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {TAG_GROUPS.filter(
                (group) => group !== "other" || groups.other.length > 0,
              ).map((group) => {
                const tags = groups[group],
                  visible = expanded[group] ? tags : tags.slice(0, 10),
                  active = tags.some((tag) => selected.includes(tag.id));
                return (
                  <div
                    className="scys-tag-row"
                    key={group}
                    role="group"
                    aria-label={`${GROUP_LABELS[group]}标签`}
                  >
                    <span className="scys-tag-label">
                      {GROUP_LABELS[group]}：
                    </span>
                    <div className="scys-tag-options">
                      <button
                        type="button"
                        aria-label={`${GROUP_LABELS[group]}：全部`}
                        aria-pressed={!active}
                        className={!active ? "is-active" : ""}
                        onClick={() =>
                          onChange(
                            selectTag(selected, group, "", menus, preferences),
                          )
                        }
                      >
                        全部
                      </button>
                      {visible.map((tag) => (
                        <button
                          type="button"
                          key={tag.id}
                          aria-pressed={selected.includes(tag.id)}
                          className={
                            selected.includes(tag.id) ? "is-active" : ""
                          }
                          onClick={() => choose(tag)}
                        >
                          {tag.name}
                        </button>
                      ))}
                      {!tags.length && (
                        <span className="scys-tag-empty">暂无可用标签</span>
                      )}
                    </div>
                    {tags.length > 10 && (
                      <button
                        type="button"
                        className="scys-tag-expand"
                        aria-label={`${expanded[group] ? "收起" : "展开"}${GROUP_LABELS[group]}标签`}
                        aria-expanded={!!expanded[group]}
                        onClick={() =>
                          setExpanded((value) => ({
                            ...value,
                            [group]: !value[group],
                          }))
                        }
                      >
                        {expanded[group] ? "收起 ⌃" : "展开 ⌄"}
                      </button>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
      {!!selected.length && (
        <div className="scys-selected-tags" aria-label="已选标签">
          <span>同时匹配：</span>
          {selected.map((id) => (
            <button
              type="button"
              key={id}
              aria-label={`移除标签 ${byId.get(id)?.name ?? id}`}
              onClick={() => onChange(selected.filter((value) => value !== id))}
            >
              {byId.get(id)?.name ?? id}
              <span aria-hidden="true">×</span>
            </button>
          ))}
          <button
            type="button"
            className="scys-clear-tags"
            onClick={() => onChange([])}
          >
            清除标签
          </button>
        </div>
      )}
    </section>
  );
}
