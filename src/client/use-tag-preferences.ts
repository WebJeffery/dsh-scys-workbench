import { useEffect, useRef, useState } from "react";
import { defaultTagPreferences } from "../tags.ts";
import type { TagPreferences } from "../tags.ts";
import { ApiError } from "./api.ts";
import type { Api } from "./api.ts";
export function useTagPreferences(api: Api, ready: boolean, version: number) {
  const [preferences, setPreferences] = useState(defaultTagPreferences),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [reload, setReload] = useState(0);
  const epoch = useRef(0),
    writes = useRef(new Set<AbortController>());
  useEffect(() => {
    const current = ++epoch.current,
      controller = new AbortController();
    setLoading(true);
    setError("");
    setPreferences(defaultTagPreferences());
    if (ready)
      api
        .tagPreferences(controller.signal)
        .then((value) => {
          if (current === epoch.current) setPreferences(value);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (current === epoch.current) setLoading(false);
        });
    return () => {
      epoch.current++;
      controller.abort();
      for (const write of writes.current) write.abort();
      writes.current.clear();
    };
  }, [api, ready, version, reload]);
  async function save(value: TagPreferences) {
    if (loading || error) throw new Error("请先重新载入标签设置");
    const current = epoch.current,
      controller = new AbortController();
    writes.current.add(controller);
    try {
      const saved = await api.saveTagPreferences(value, controller.signal);
      controller.signal.throwIfAborted();
      if (current !== epoch.current)
        throw new Error("账号或连接已变化，请重新打开标签管理");
      setPreferences(saved);
      return saved;
    } catch (e) {
      if (e instanceof ApiError && e.code === "TAG_PREFERENCES_CONFLICT") {
        const latest = await api.tagPreferences(controller.signal);
        if (current === epoch.current) setPreferences(latest);
      }
      throw e;
    } finally {
      writes.current.delete(controller);
    }
  }
  return {
    preferences,
    loading,
    error,
    save,
    reload: () => setReload((value) => value + 1),
  };
}
