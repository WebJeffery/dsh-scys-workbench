import { ScysError, record, safeUrl } from "../contracts.ts";
export interface EvidencePost {
  entityId: string;
  entityType: string;
  title: string;
  author: string;
  body: string;
  url: string | null;
  tags: string[];
}
export interface AssistantContext {
  kind: "article" | "feed";
  title: string;
  completeness: "full" | "summary";
  posts: EvidencePost[];
}
export interface AssistantTurn {
  question: string;
  answer: string;
  context: AssistantContext;
  createdAt: number;
}
export interface AssistantConversation {
  id: string;
  title: string;
  turns: AssistantTurn[];
  updatedAt: number;
  revision: number;
}
export interface AssistantPreferences {
  width: number;
  model: { provider: string; model: string } | null;
  effort?: "low" | "medium" | "high";
}
export interface AssistantUsage {
  includedTurns: number;
  omittedTurns: number;
  truncated: boolean;
}
export type AssistantEvent =
  | { type: "text-delta"; text: string }
  | { type: "continuing" }
  | { type: "context"; usage: AssistantUsage }
  | {
      type: "done";
      conversation: Omit<AssistantConversation, "turns">;
      turn: AssistantTurn;
    }
  | { type: "error"; message: string; code?: string };
export function invalid(message = "助手请求格式无效"): never {
  throw new ScysError("ASSISTANT_INVALID", message, 400);
}
export function sessionId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      value,
    )
  )
    invalid("对话标识无效");
  return value;
}
export function text(value: unknown, max: number, empty = false): string {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (!empty && !value.trim())
  )
    invalid();
  return value;
}
export function revision(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    invalid();
  return value;
}
export function parseContext(raw: unknown): AssistantContext {
  const v = record(raw);
  if (
    !["article", "feed"].includes(String(v.kind)) ||
    !["full", "summary"].includes(String(v.completeness)) ||
    !Array.isArray(v.posts) ||
    v.posts.length > 10 ||
    (v.kind === "article" && v.posts.length !== 1)
  )
    invalid();
  return {
    kind: v.kind as AssistantContext["kind"],
    title: text(v.title, 500),
    completeness: v.completeness as AssistantContext["completeness"],
    posts: v.posts.map((raw) => {
      const p = record(raw);
      if (!Array.isArray(p.tags) || p.tags.length > 100) invalid();
      return {
        entityId: text(p.entityId, 100),
        entityType: text(p.entityType, 80),
        title: text(p.title, 500, true),
        author: text(p.author, 200, true),
        body: text(p.body, 500000, true),
        url: p.url === null ? null : safeUrl(text(p.url, 2048)),
        tags: p.tags.map((v) => text(v, 100)),
      };
    }),
  };
}
export function parsePreferences(raw: unknown): AssistantPreferences {
  const v = record(raw);
  if (typeof v.width !== "number" || !Number.isFinite(v.width)) invalid();
  const m = v.model === null ? null : record(v.model);
  if (
    v.effort !== undefined &&
    v.effort !== null &&
    !["low", "medium", "high"].includes(String(v.effort))
  )
    invalid();
  return {
    width: Math.min(0.6, Math.max(0.1, v.width)),
    model: m
      ? { provider: text(m.provider, 200), model: text(m.model, 200) }
      : null,
    ...(v.effort ? { effort: v.effort as AssistantPreferences["effort"] } : {}),
  };
}
