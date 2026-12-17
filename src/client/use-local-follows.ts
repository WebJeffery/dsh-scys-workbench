import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { authorKey } from "../authors.ts";
import type { LocalAuthor, LocalFollows } from "../contracts.ts";
import type { Api } from "./api.ts";

export function useLocalFollows(api: Api, enabled: boolean, version: number) {
  const [data, setData] = useState<LocalFollows>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const write = useRef<AbortController | null>(null);
  useEffect(() => {
    setData(undefined);
    setError("");
    setSaving(false);
    if (!enabled) return;
    const controller = new AbortController();
    api
      .localFollows(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setData(value);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => {
      controller.abort();
      write.current?.abort();
      write.current = null;
    };
  }, [api, enabled, version, revision]);

  async function setFollowing(author: LocalAuthor, following: boolean) {
    if (!data || write.current) return;
    const controller = new AbortController();
    write.current = controller;
    setSaving(true);
    try {
      const next = await api.setLocalFollow(
        authorKey(data.owner),
        author,
        following,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setData(next);
      toast.success(following ? "已加入工作台关注" : "已取消工作台关注");
    } catch (e) {
      if (!controller.signal.aborted) {
        toast.error(e instanceof Error ? e.message : "保存工作台关注失败");
        setRevision((n) => n + 1);
      }
    } finally {
      if (write.current === controller) {
        write.current = null;
        setSaving(false);
      }
    }
  }
  return {
    data,
    error,
    saving,
    setFollowing,
    reload: () => setRevision((n) => n + 1),
  };
}
