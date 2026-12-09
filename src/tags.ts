import { ScysError, record } from "./contracts.ts";
import type { Menu } from "./contracts.ts";
export const TAG_GROUPS = ["platform", "project", "skill", "other"] as const;
export type TagGroup = (typeof TAG_GROUPS)[number];
export interface TagPreferences {
  revision: number;
  pinned: string[];
  hidden: string[];
  groups: Record<string, TagGroup>;
  knownTags?: Menu[];
}
export const GROUP_LABELS: Record<TagGroup, string> = {
  platform: "平台",
  project: "项目",
  skill: "技能",
  other: "其他",
};
// Local presentation defaults based on the reference. IDs always come from MCP.
const taxonomy: Record<Exclude<TagGroup, "other">, readonly string[]> = {
  platform: [
    "小红书",
    "视频号",
    "公众号",
    "抖音",
    "微信",
    "闲鱼",
    "YouTube",
    "TikTok",
    "X",
    "Reddit",
    "B站",
    "快手",
    "线下实体",
    "YouTube Shorts",
    "Amazon",
    "SHEIN",
    "淘宝",
    "知乎",
    "小绿书",
    "得物",
  ],
  project: [
    "自媒体",
    "电商",
    "出海",
    "IP",
    "AI产品开发",
    "小程序",
    "企业服务",
    "垂直小号",
    "一人公司",
    "虚拟产品",
    "AI自媒体",
    "垂直小店",
    "B站好物",
    "抖音自然流CPS",
    "出海工具",
    "知识付费",
    "跨境电商",
    "小红书买手",
    "外卖推客",
    "公众号爆文",
    "定制红包封面",
    "微信问一问",
    "AI短剧",
    "AI小说",
    "AI代写",
    "小红书电商",
    "小红书商单",
  ],
  skill: [
    "AI",
    "OpenClaw",
    "Seedance2.0",
    "AI编程",
    "AI工作流",
    "AI视频",
    "AI生图",
    "AI写作",
    "投放推广",
    "电商选品",
    "销售成交",
    "私域运营",
    "直播带货",
    "生财认知",
    "社交链接",
    "团队管理",
    "优势发掘",
    "RPA",
    "SEO",
    "Google SEO",
    "Claude Code",
    "Codex",
    "Claude Skills",
    "Gemini",
    "Cursor",
    "MCP",
    "GEO",
    "飞书多维表格",
    "n8n",
    "Coze",
    "Nano Banana",
    "Sora",
    "即梦",
    "AI数字人",
    "ChatGPT",
    "DeepSeek",
    "豆包",
    "AI漫画",
  ],
};
export function defaultTagPreferences(): TagPreferences {
  return { revision: 0, pinned: [], hidden: [], groups: {} };
}
export function parseTagPreferences(value: unknown): TagPreferences {
  const r = record(value);
  if (!Number.isSafeInteger(r.revision) || (r.revision as number) < 0)
    throw new ScysError("INVALID_TAG_PREFERENCES", "标签设置版本无效");
  function ids(value: unknown): string[] {
    if (value === undefined) return [];
    if (
      !Array.isArray(value) ||
      value.length > 300 ||
      value.some((id) => typeof id !== "string" || !/^\d{1,40}$/.test(id))
    )
      throw new ScysError("INVALID_TAG_PREFERENCES", "标签标识无效");
    return [...new Set(value)];
  }
  const hidden = ids(r.hidden),
    pinned = ids(r.pinned).filter((id) => !hidden.includes(id));
  const groups: Record<string, TagGroup> = {};
  if (
    r.groups !== undefined &&
    (r.groups === null ||
      typeof r.groups !== "object" ||
      Array.isArray(r.groups))
  )
    throw new ScysError("INVALID_TAG_PREFERENCES", "标签分组无效");
  const entries = Object.entries(record(r.groups));
  if (entries.length > 300)
    throw new ScysError("INVALID_TAG_PREFERENCES", "标签设置过多");
  for (const [id, group] of entries) {
    if (!/^\d{1,40}$/.test(id) || !TAG_GROUPS.includes(group as TagGroup))
      throw new ScysError("INVALID_TAG_PREFERENCES", "标签分组无效");
    groups[id] = group as TagGroup;
  }
  let knownTags: Menu[] | undefined;
  if (r.knownTags !== undefined) {
    if (!Array.isArray(r.knownTags) || r.knownTags.length > 300)
      throw new ScysError("INVALID_TAG_PREFERENCES", "已识别标签数据无效");
    const seen = new Set<string>();
    knownTags = [];
    for (const raw of r.knownTags) {
      const tag = record(raw);
      if (
        typeof tag.id !== "string" ||
        !/^\d{1,40}$/.test(tag.id) ||
        typeof tag.name !== "string" ||
        !tag.name.trim() ||
        tag.name.length > 160
      )
        throw new ScysError("INVALID_TAG_PREFERENCES", "已识别标签数据无效");
      if (seen.has(tag.id)) continue;
      seen.add(tag.id);
      knownTags.push({ id: tag.id, name: tag.name.trim() });
    }
  }
  return {
    revision: r.revision as number,
    pinned,
    hidden,
    groups,
    ...(knownTags ? { knownTags } : {}),
  };
}
export function classifyTag(tag: Menu, preferences: TagPreferences): TagGroup {
  if (preferences.groups[tag.id]) return preferences.groups[tag.id];
  for (const group of ["platform", "project", "skill"] as const)
    if (taxonomy[group].includes(tag.name)) return group;
  return "other";
}
export function groupTags(
  tags: readonly Menu[],
  preferences: TagPreferences,
): Record<TagGroup, Menu[]> {
  const result: Record<TagGroup, Menu[]> = {
    platform: [],
    project: [],
    skill: [],
    other: [],
  };
  const hidden = new Set(preferences.hidden),
    seen = new Set<string>();
  for (const tag of tags) {
    if (hidden.has(tag.id) || seen.has(tag.id)) continue;
    seen.add(tag.id);
    result[classifyTag(tag, preferences)].push(tag);
  }
  for (const group of TAG_GROUPS) {
    const order = group === "other" ? [] : taxonomy[group];
    const rank = (tag: Menu) => {
      const pinned = preferences.pinned.indexOf(tag.id);
      if (pinned >= 0) return pinned - 1000;
      const index = order.indexOf(tag.name);
      return index < 0 ? 1000 : index;
    };
    result[group].sort((a, b) => rank(a) - rank(b));
  }
  return result;
}
export function reconcileTagSelection(
  ids: readonly string[],
  tags: readonly Menu[],
  preferences: TagPreferences,
): string[] {
  const byId = new Map(tags.map((tag) => [tag.id, tag])),
    seen = new Set<TagGroup>(),
    result: string[] = [];
  for (const id of ids) {
    const tag = byId.get(id);
    if (!tag || preferences.hidden.includes(id)) continue;
    const group = classifyTag(tag, preferences);
    if (seen.has(group)) continue;
    seen.add(group);
    result.push(id);
  }
  return result;
}
export function selectTag(
  ids: readonly string[],
  group: TagGroup,
  id: string,
  tags: readonly Menu[],
  preferences: TagPreferences,
): string[] {
  const byId = new Map(tags.map((tag) => [tag.id, tag]));
  const rest = ids.filter((selected) => {
    const tag = byId.get(selected);
    return tag && classifyTag(tag, preferences) !== group;
  });
  if (!id || ids.includes(id)) return rest;
  const tag = byId.get(id);
  if (
    !tag ||
    classifyTag(tag, preferences) !== group ||
    preferences.hidden.includes(id)
  )
    return rest;
  return [...rest, id];
}

export function mergeTagCatalogue(
  current: readonly Menu[],
  known: readonly Menu[],
): Menu[] {
  const seen = new Set<string>(),
    result: Menu[] = [];
  for (const tag of [...current, ...known]) {
    if (seen.has(tag.id)) continue;
    seen.add(tag.id);
    result.push(tag);
  }
  return result;
}
