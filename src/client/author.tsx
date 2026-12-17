import React from "react";
import {
  Copy,
  MapPin,
  ExternalLink,
  UserPlus,
  UserCheck,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { authorKey, officialProfileUrl, sameAuthor } from "../authors.ts";
import type { useLocalFollows } from "./use-local-follows.ts";
import type {
  Author,
  AuthorProfile,
  AuthorRef,
  LocalAuthor,
} from "../contracts.ts";
import type { Api } from "./api.ts";
import { Button } from "./ui/picker/controls.tsx";
import { Icon } from "./icon.tsx";

export function Avatar({ name, avatar }: Pick<Author, "name" | "avatar">) {
  const [failed, setFailed] = React.useState<string>();
  return avatar && failed !== avatar ? (
    <img
      src={avatar}
      alt=""
      className="scys-avatar"
      referrerPolicy="no-referrer"
      onError={() => setFailed(avatar)}
    />
  ) : (
    <span className="scys-avatar scys-avatar-fallback" aria-hidden>
      {Array.from(name)[0]}
    </span>
  );
}

type Follows = ReturnType<typeof useLocalFollows>;

export function LocalFollowList({
  follows,
  onOpen,
}: {
  follows: Follows;
  onOpen: (author: Author) => void;
}) {
  const authors = follows.data?.authors;
  const [expanded, setExpanded] = React.useState(false);
  return (
    <>
      <section className="scys-local-follows" aria-label="工作台关注">
        <header>
          <h3>工作台关注 {authors?.length}</h3>
          {authors && authors.length > 6 && (
            <Button
              variant="ghost"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "收起" : "展开全部"}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="刷新工作台关注"
            title="刷新工作台关注"
            disabled={follows.saving || (!authors && !follows.error)}
            onClick={follows.reload}
          >
            <RefreshCw aria-hidden />
          </Button>
        </header>
        {follows.error ? (
          <div role="alert">{follows.error}</div>
        ) : !authors ? (
          <p role="status">正在读取关注列表…</p>
        ) : !authors.length ? (
          <p>点击作者头像进入主页，选择「关注」即可将作者保存在这里。</p>
        ) : (
          <div className="scys-local-authors">
            {(expanded ? authors : authors.slice(0, 6)).map((author) => (
              <Button
                key={authorKey(author)}
                variant="plain"
                className="scys-author-link"
                aria-label={`查看${author.name}的主页和帖子`}
                title={author.name}
                onClick={() => onOpen(author)}
              >
                <Avatar name={author.name} avatar={author.avatar} />
                <span className="scys-author">{author.name}</span>
              </Button>
            ))}
          </div>
        )}
      </section>
      <h3 className="scys-followed-heading">生财官网关注动态</h3>
    </>
  );
}

export function AuthorHeader({
  api,
  target,
  follows,
  officialPost,
  hint,
  onBack,
  originIsArticle,
}: {
  api: Api;
  target: AuthorRef;
  follows: Follows;
  officialPost?: string | null;
  hint?: Author;
  onBack: () => void;
  originIsArticle: boolean;
}) {
  const [profile, setProfile] = React.useState<AuthorProfile>();
  const [error, setError] = React.useState("");
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    const controller = new AbortController();
    setError("");
    api
      .profile(target, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setProfile(data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [api, target, revision]);

  const syncOnReturn = React.useRef(false);
  React.useEffect(() => {
    function sync() {
      if (document.hidden || !syncOnReturn.current) return;
      syncOnReturn.current = false;
      setRevision((n) => n + 1);
    }
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const name = profile?.name || hint?.name || "圈友";
  const group =
    profile?.groupNumber ??
    hint?.groupNumber ??
    ("xqGroupNumber" in target ? target.xqGroupNumber : undefined);
  const author: LocalAuthor = {
    ref: profile?.unionUserId ? { unionUserId: profile.unionUserId } : target,
    name,
    avatar: profile?.avatar ?? hint?.avatar ?? null,
    groupNumber: group,
  };
  const official = officialProfileUrl(author);
  const website =
    official ??
    (officialPost?.startsWith("https://scys.com/") ? officialPost : undefined);
  const self = follows.data && sameAuthor(follows.data.owner, author);
  const followed =
    follows.data?.authors.some((a) => sameAuthor(a, author)) ?? false;
  const followTitle = followed ? "取消工作台关注" : "关注到工作台";
  async function copyNumber(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("已复制星球编号");
    } catch {
      toast.error("复制失败，请手动复制星球编号");
    }
  }

  return (
    <>
      <div className="scys-reader-nav">
        <Button variant="ghost" className="scys-text-button" onClick={onBack}>
          <Icon name="arrow" />
          {originIsArticle ? "返回原帖" : "返回列表"}
        </Button>
      </div>
      <section
        className="scys-sheet scys-profile"
        aria-label="用户详情"
        aria-busy={!profile && !error}
      >
        <Avatar name={name} avatar={profile?.avatar ?? hint?.avatar ?? null} />
        <div className="scys-profile-info">
          <div className="scys-profile-name">
            <h2>{name}</h2>
            <div className="scys-follow-actions">
              {website && (
                <a
                  className="scys-official-profile"
                  href={website}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={
                    official ? "在生财官网查看作者主页" : "在生财官网查看原帖"
                  }
                  onClick={() => {
                    syncOnReturn.current = true;
                  }}
                >
                  {profile?.followed
                    ? "官网已关注"
                    : official
                      ? "生财官网"
                      : "官网原帖"}
                  <ExternalLink size={13} aria-hidden />
                </a>
              )}
              {follows.error ? (
                <Button
                  variant="outline"
                  className="scys-button"
                  title={follows.error}
                  onClick={follows.reload}
                >
                  重试读取关注
                </Button>
              ) : (
                !self && (
                  <Button
                    variant={followed ? "outline" : "primary"}
                    className={
                      "scys-button scys-profile-follow" +
                      (followed ? "" : " scys-primary")
                    }
                    aria-label={followTitle}
                    aria-pressed={followed}
                    title={followTitle + "，不改变生财官网关注状态"}
                    disabled={
                      !follows.data || follows.saving || (!profile && !hint)
                    }
                    onClick={() => void follows.setFollowing(author, !followed)}
                  >
                    {followed ? (
                      <UserCheck aria-hidden />
                    ) : (
                      <UserPlus aria-hidden />
                    )}
                    {follows.saving ? "保存中…" : followed ? "已关注" : "关注"}
                  </Button>
                )
              )}
            </div>
          </div>
          {group && (
            <div className="scys-profile-number">
              星球编号 {group}
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="复制星球编号"
                title="复制星球编号"
                onClick={() => void copyNumber(group)}
              >
                <Copy aria-hidden />
              </Button>
            </div>
          )}
          {profile?.introduction && <p>{profile.introduction}</p>}
          {(profile?.gender || profile?.location) && (
            <div className="scys-profile-location">
              {profile.gender && <span>{profile.gender}</span>}
              {profile.location && (
                <span>
                  <MapPin size={14} aria-hidden />
                  {profile.location}
                </span>
              )}
            </div>
          )}
          {profile && (
            <div className="scys-profile-stats">
              {(
                [
                  ["关注", profile.following],
                  ["粉丝", profile.followers],
                  ["获锚与点赞", profile.likesAndCoins],
                ] as const
              ).map(
                ([label, count]) =>
                  count !== null && (
                    <span key={label}>
                      <strong>{count.toLocaleString("zh-CN")}</strong> {label}
                    </span>
                  ),
              )}
            </div>
          )}
          {(!profile || error) &&
            (error ? (
              <div role="status">
                {error}
                <Button
                  variant="ghost"
                  onClick={() => setRevision((n) => n + 1)}
                >
                  重试资料
                </Button>
              </div>
            ) : (
              <div role="status">正在加载用户资料…</div>
            ))}
        </div>
      </section>
    </>
  );
}
