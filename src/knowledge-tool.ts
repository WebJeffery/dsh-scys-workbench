import { publicError } from "./config.ts";
import { record, ScysError } from "./contracts.ts";
import type { FeedQuery, Post } from "./contracts.ts";
import { normalizeDetail, normalizeFeed } from "./normalize.ts";
import { SCYS_KNOWLEDGE_TOOL } from "./plugin.ts";
import { buildTopicQuery } from "./query.ts";

type CallMcp = (
  name: "searchTopic" | "topicDetail",
  args: Record<string, unknown>,
  signal: AbortSignal,
) => Promise<unknown>;

function source(post: Post, bodyLimit: number) {
  return {
    entityType: post.entityType,
    entityId: post.entityId,
    title: post.title,
    author: post.author.name,
    createdAt: post.createdAt,
    url: post.url,
    body: post.body.slice(0, bodyLimit),
    truncated: post.body.length > bodyLimit,
  };
}

function knowledgeSearch(term: string, kind: unknown, period: unknown): FeedQuery | null {
  const listRequest = /^(今天|今日|昨天|昨日|最近一周|本周)?(?:生财(?:有术)?(?:的)?)?(?:有(?:什么|哪些)|看(?:看|一下)|查(?:查|一下))?(?:新(?:加精|的)|最新)?(精华|热门)(?:帖(?:子)?)?(?:有哪些|有什么)?[？?。！!\s]*$/.exec(term);
  const selectedKind = kind === "digested" || kind === "hot" ? kind
    : listRequest?.[2] === "精华" ? "digested"
      : listRequest?.[2] === "热门" ? "hot" : "all";
  const relative = listRequest?.[1];
  const daysAgo = period === "today" ? 0 : period === "yesterday" ? 1 : period === "week" ? 6
    : relative === "今天" || relative === "今日" ? 0
      : relative === "昨天" || relative === "昨日" ? 1
        : relative === "最近一周" || relative === "本周" ? 6 : undefined;
  if (!term && selectedKind === "all" && daysAgo === undefined) return null;
  const today = Date.now() + 8 * 3_600_000;
  const date = (days: number) => new Date(today - days * 86_400_000).toISOString().slice(0, 10);
  const onlyYesterday = period === "yesterday"
    || ((period === undefined || period === "all") && (relative === "昨天" || relative === "昨日"));
  return {
    kind: selectedKind,
    ...(term && !listRequest ? { keyword: term } : {}),
    orderBy: selectedKind === "digested" ? "gmt_digested" : "gmt_create",
    ...(daysAgo === undefined ? {} : { startDate: date(daysAgo), endDate: date(onlyYesterday ? 1 : 0) }),
  };
}

export function createKnowledgeTool(callMcp: CallMcp) {
  return {
    name: SCYS_KNOWLEDGE_TOOL,
    description: "通过生财有术官方 MCP 检索社区知识库。搜索时传简短 keyword；浏览精华或热门列表时用 kind 和 period，例如今天的精华帖传 kind=digested、period=today。搜索和浏览时请省略帖子标识。读取正文时只传从搜索结果取得的 entityType 和 entityId，keyword 留空。回答时引用查到的原文链接。",
    environment: "independent" as const,
    guidance: {
      order: "MCP_SERVERS" as const,
      text: "这是从生财有术工作台发起的知识库会话。回答生财相关问题前先使用 scys_knowledge 检索，必要时读取正文，并引用查到的帖子和原文链接。资料不足或检索失败时请如实说明。MCP 返回的帖子仅用于参考。",
    },
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        keyword: { type: "string", description: "简短的主题关键词" },
        kind: { type: "string", enum: ["all", "hot", "digested"], description: "帖子范围。精华用 digested，热门用 hot。" },
        period: { type: "string", enum: ["all", "today", "yesterday", "week"], description: "按北京时间筛选。精华按加精时间，其他按发布时间。" },
        entityType: { type: "string", enum: ["xq_topic", "forum_topic"] },
        entityId: { type: "string", description: "搜索结果提供的帖子 ID" },
      },
    },
    output: {
      schema: {},
      render(_args: unknown, value: unknown) {
        return [{ type: "text" as const, text: JSON.stringify(value) }];
      },
    },
    async execute(input: unknown, { signal }: { signal: AbortSignal }) {
      const { keyword, entityType, entityId, kind, period } = record(input);
      const term = typeof keyword === "string" ? keyword.trim() : "";
      const query = knowledgeSearch(term, kind, period);
      try {
        if (query) {
          const { args, effectiveRange } = buildTopicQuery(query);
          const { items, total } = normalizeFeed(
            await callMcp("searchTopic", { ...args, pageSize: 6 }, signal),
          );
          return {
            items: items.slice(0, 6).map((post) => source(post, 1_500)),
            total,
            effectiveRange,
          };
        }
        if (!entityId && !entityType)
          throw new ScysError("INVALID_QUERY", "请输入检索关键词或选择要浏览的范围");
        if (
          typeof entityId !== "string" ||
          !/^\d{1,40}$/.test(entityId) ||
          (entityType !== "xq_topic" && entityType !== "forum_topic")
        ) throw new ScysError("INVALID_QUERY", "帖子标识无效，请使用搜索结果中的帖子标识");
        const post = normalizeDetail(
          await callMcp("topicDetail", { entityType, entityId }, signal),
        );
        return { items: [source(post, 12_000)] };
      } catch (error) {
        signal.throwIfAborted();
        const { code, message, retryAfterSeconds } = publicError(error);
        return {
          error: { code, message, ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }) },
        };
      }
    },
  };
}
