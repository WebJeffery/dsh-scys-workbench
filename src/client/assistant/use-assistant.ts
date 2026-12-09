import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Api } from "../api.ts";
import type { Post } from "../../contracts.ts";
import type {
  AssistantContext,
  AssistantConversation,
  AssistantPreferences,
  AssistantUsage,
} from "../../assistant/contracts.ts";
import { createAssistantApi } from "./api.ts";
import type { AvailableModel } from "./api.ts";
import { articleContext } from "./context.ts";
const fresh = (): AssistantConversation => ({
  id: crypto.randomUUID(),
  title: "新对话",
  turns: [],
  revision: 0,
  updatedAt: 0,
});
const defaults: AssistantPreferences = { width: 0.36, model: null };
export interface AssistantMessage {
  id: string;
  question: string;
  answer: string;
  context: AssistantContext;
  status: "complete" | "generating" | "failed" | "stopped";
  error?: string;
  errorCode?: string;
  continuing?: boolean;
}
export function useAssistant({
  api,
  viewContext,
  scope = "",
  active = true,
  viewError = "",
  viewKey = "",
}: {
  api: Api;
  viewContext: AssistantContext;
  scope?: string;
  active?: boolean;
  viewError?: string;
  viewKey?: string;
}) {
  const [remote] = useState(() => createAssistantApi()),
    [open, setOpen] = useState(false),
    [maximized, setMaximized] = useState(false),
    [conversation, setConversation] = useState(fresh),
    [draft, setDraft] = useState(""),
    [context, setContext] = useState(viewContext),
    [referenceLoading, setReferenceLoading] = useState(false),
    [referenceError, setReferenceError] = useState(""),
    [models, setModels] = useState<AvailableModel[]>([]),
    [preferences, setPreferences] = useState(defaults),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [live, setLive] = useState(""),
    [pending, setPending] = useState(""),
    [usage, setUsage] = useState<AssistantUsage>(),
    [history, setHistory] = useState<Awaited<ReturnType<typeof remote.list>>>(
      [],
    ),
    [historyOpen, setHistoryOpen] = useState(false),
    [loadError, setLoadError] = useState(""),
    [loadVersion, setLoadVersion] = useState(0),
    [stopping, setStopping] = useState(false),
    [messages, setMessages] = useState<AssistantMessage[]>([]),
    [referenceAttached, setReferenceAttached] = useState(true);
  const current = useRef({
    conversation,
    context,
    draft,
    preferences,
    referenceAttached,
  });
  current.current = {
    conversation,
    context,
    draft,
    preferences,
    referenceAttached,
  };
  const request = useRef<{
      controller: AbortController;
      done: Promise<void>;
      id: string;
      generationId: string;
    } | null>(null),
    reference = useRef<AbortController | null>(null),
    lastPost = useRef<Post | null>(null),
    epoch = useRef(0),
    mounted = useRef(true),
    lastView = useRef(viewContext),
    preferenceQueue = useRef(Promise.resolve()),
    stopInFlight = useRef<Promise<void> | null>(null),
    contextMode = useRef<"view" | "article" | "history">("view"),
    lastNavigation = useRef(viewKey);
  useEffect(() => {
    lastView.current = viewContext;
    if (lastNavigation.current !== viewKey) {
      lastNavigation.current = viewKey;
      contextMode.current = "view";
    }
    if (contextMode.current !== "view") return;
    reference.current?.abort();
    reference.current = null;
    setReferenceLoading(false);
    setReferenceError("");
    setContext(viewContext);
  }, [viewContext, viewKey]);
  useEffect(() => {
    mounted.current = true;
    contextMode.current = "view";
    lastNavigation.current = viewKey;
    epoch.current++;
    setOpen(false);
    setReady(false);
    setReferenceAttached(true);
    setConversation(fresh());
    setMessages([]);
    setDraft("");
    setContext(viewContext);
    setBusy(false);
    setPending("");
    setLive("");
    setPreferences(defaults);
    setHistory([]);
    setLoadError("");
    setStopping(false);
    return () => {
      mounted.current = false;
      epoch.current++;
      request.current?.controller.abort();
      reference.current?.abort();
    };
  }, [scope]);
  useEffect(() => {
    if (!active) {
      request.current?.controller.abort();
      if (reference.current) {
        reference.current.abort();
        reference.current = null;
        setReferenceLoading(false);
        setReferenceError("全文加载已暂停，请重新加载");
      }
    }
  }, [active]);
  useEffect(() => {
    if (!open || ready) return;
    const controller = new AbortController(),
      token = epoch.current;
    setLoadError("");
    Promise.all([
      remote.models(controller.signal),
      remote.preferences(controller.signal),
    ])
      .then(([rows, prefs]) => {
        if (!controller.signal.aborted && token === epoch.current) {
          setModels(rows);
          setPreferences(prefs);
          setReady(true);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setLoadError(e.message);
          toast.error(e.message);
        }
      });
    return () => controller.abort();
  }, [open, ready, remote, scope, loadVersion]);
  async function stop() {
    if (stopInFlight.current) return stopInFlight.current;
    const running = request.current;
    if (!running) return;
    const token = epoch.current;
    setStopping(true);
    running.controller.abort();
    const operation = Promise.all([
      running.done,
      remote.cancel(running.id, running.generationId),
    ])
      .then(() => {})
      .catch((e) => {
        if (mounted.current && token === epoch.current)
          toast.error((e as Error).message);
      })
      .finally(() => {
        stopInFlight.current = null;
        if (mounted.current && token === epoch.current) setStopping(false);
      });
    stopInFlight.current = operation;
    return operation;
  }

  async function openForPost(post: Post) {
    setReferenceAttached(true);
    contextMode.current = "article";
    reference.current?.abort();
    const controller = new AbortController();
    reference.current = controller;
    lastPost.current = post;
    const token = epoch.current;
    setOpen(true);
    setHistoryOpen(false);
    setReferenceLoading(true);
    setReferenceError("");
    setContext({ ...articleContext(post), completeness: "summary" });
    try {
      const detail = await api.detail(post, controller.signal);
      if (!controller.signal.aborted && token === epoch.current)
        setContext(articleContext(detail));
    } catch (e) {
      if (!controller.signal.aborted && token === epoch.current) {
        setReferenceError((e as Error).message);
        toast.error((e as Error).message);
      }
    } finally {
      if (reference.current === controller) {
        reference.current = null;
        if (token === epoch.current) setReferenceLoading(false);
      }
    }
  }
  async function runAttempt(
    attempt: {
      id: string;
      question: string;
      context: AssistantContext;
      continueFrom?: string;
    },
    isRetry = false,
  ) {
    const snapshot = current.current;
    if (request.current || stopInFlight.current || !ready || !active) return;
    const token = epoch.current,
      controller = new AbortController(),
      question = attempt.question,
      evidence = structuredClone(attempt.context),
      generationId = crypto.randomUUID();
    let release!: () => void,
      answer = attempt.continueFrom ?? "",
      completed = false;
    const done = new Promise<void>((r) => {
      release = r;
    });
    request.current = {
      controller,
      done,
      id: snapshot.conversation.id,
      generationId,
    };
    setMessages((rows) =>
      isRetry
        ? rows.map((row) =>
            row.id === attempt.id
              ? {
                  ...row,
                  status: "generating",
                  error: undefined,
                  errorCode: undefined,
                  continuing: false,
                }
              : row,
          )
        : [...rows, { ...attempt, answer: "", status: "generating" }],
    );
    if (!isRetry) {
      setDraft("");
      setReferenceAttached(false);
    }
    setBusy(true);
    setLive("");
    setPending(question);
    setUsage(undefined);
    const update = (patch: Partial<AssistantMessage>) =>
      setMessages((rows) =>
        rows.map((row) => (row.id === attempt.id ? { ...row, ...patch } : row)),
      );
    try {
      for await (const event of remote.discuss(
        {
          conversationId: snapshot.conversation.id,
          generationId,
          expectedRevision: snapshot.conversation.revision,
          text: question,
          context: evidence,
          ...(attempt.continueFrom
            ? { continueFrom: attempt.continueFrom }
            : {}),
          ...(snapshot.preferences.model
            ? { model: snapshot.preferences.model }
            : {}),
          ...(snapshot.preferences.effort
            ? { effort: snapshot.preferences.effort }
            : {}),
        },
        controller.signal,
      )) {
        if (
          !mounted.current ||
          token !== epoch.current ||
          controller.signal.aborted
        )
          break;
        if (event.type === "text-delta") {
          answer += event.text;
          setLive(answer);
          update({ answer, continuing: false });
        }
        if (event.type === "continuing") update({ continuing: true });
        if (event.type === "context") setUsage(event.usage);
        if (event.type === "done") {
          completed = true;
          setConversation({
            ...event.conversation,
            turns: [...snapshot.conversation.turns, event.turn],
          });
          update({
            answer: event.turn.answer,
            status: "complete",
            error: undefined,
            errorCode: undefined,
            continuing: false,
          });
        }
      }
    } catch (e) {
      if (
        mounted.current &&
        token === epoch.current &&
        !controller.signal.aborted
      )
        update({
          status: "failed",
          error: (e as Error).message,
          errorCode: (e as { code?: string }).code,
          continuing: false,
        });
    } finally {
      if (request.current?.controller === controller) request.current = null;
      release();
      if (mounted.current && token === epoch.current) {
        if (controller.signal.aborted && !completed)
          update({ status: "stopped", error: "已停止生成", continuing: false });
        setBusy(false);
        setPending("");
        setLive("");
      }
    }
  }
  async function send() {
    const snapshot = current.current;
    if (
      !snapshot.draft.trim() ||
      (snapshot.referenceAttached &&
        (referenceLoading ||
          referenceError ||
          (snapshot.context.kind === "feed" && !!viewError) ||
          (snapshot.context.kind === "article" &&
            snapshot.context.completeness !== "full")))
    )
      return;
    const evidence: AssistantContext = snapshot.referenceAttached
      ? snapshot.context
      : { kind: "feed", title: "对话", completeness: "summary", posts: [] };
    await runAttempt({
      id: crypto.randomUUID(),
      question: snapshot.draft.trim(),
      context: evidence,
    });
  }
  async function retry(id: string) {
    const row = messages.find((row) => row.id === id);
    if (!row || !["failed", "stopped"].includes(row.status)) return;
    await runAttempt(
      {
        id: row.id,
        question: row.question,
        context: row.context,
        ...(row.errorCode === "MODEL_OUTPUT_LIMIT" && row.answer
          ? { continueFrom: row.answer }
          : {}),
      },
      true,
    );
  }

  async function savePreferences(patch: unknown) {
    const token = epoch.current;
    const next = preferenceQueue.current
      .catch(() => {})
      .then(async () => {
        if (token !== epoch.current) return;
        const prefs = await remote.savePreferences(patch);
        if (mounted.current && token === epoch.current) setPreferences(prefs);
      })
      .catch((e) => {
        if (mounted.current && token === epoch.current) toast.error(e.message);
      });
    preferenceQueue.current = next;
    await next;
  }
  async function newConversation() {
    await stop();
    setReferenceAttached(false);
    setConversation(fresh());
    setMessages([]);
    setDraft("");
    setUsage(undefined);
    setHistoryOpen(false);
  }
  async function showHistory() {
    await stop();
    setHistoryOpen(true);
    const token = epoch.current;
    try {
      const rows = await remote.list();
      if (mounted.current && token === epoch.current) setHistory(rows);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function restore(id: string) {
    await stop();
    const token = epoch.current;
    try {
      const row = await remote.read(id);
      if (!mounted.current || token !== epoch.current) return;
      contextMode.current = "history";
      setReferenceAttached(false);
      reference.current?.abort();
      reference.current = null;
      setReferenceLoading(false);
      setReferenceError("");
      setConversation(row);
      setMessages(
        row.turns.map((turn, index) => ({
          id: row.id + "-" + index,
          question: turn.question,
          answer: turn.answer,
          context: turn.context,
          status: "complete",
        })),
      );
      setContext(row.turns.at(-1)?.context ?? lastView.current);
      setDraft("");
      setUsage(undefined);
      setHistoryOpen(false);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return {
    referenceAttached,
    messages,
    retry,
    viewError: referenceAttached && context.kind === "feed" ? viewError : "",
    open,
    maximized,
    setMaximized,
    conversation,
    draft,
    setDraft,
    context,
    referenceLoading,
    referenceError,
    models,
    preferences,
    ready,
    busy: busy || stopping,
    live,
    pending,
    usage,
    history,
    historyOpen,
    loadError,
    reload: () => setLoadVersion((v) => v + 1),
    setHistoryOpen,
    send,
    stop,
    newConversation,
    showHistory,
    restore,
    savePreferences,
    openForPost,
    retryReference: () => lastPost.current && openForPost(lastPost.current),
    toggle: () => {
      setOpen((v) => !v);
      setMaximized(false);
    },
    close: () => {
      setOpen(false);
      setMaximized(false);
    },
    setWidth: (width: number) => savePreferences({ width }),
  };
}
export type AssistantController = ReturnType<typeof useAssistant>;
