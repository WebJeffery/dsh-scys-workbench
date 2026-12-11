import type { createKnowledgeTool } from "./knowledge-tool.ts";

export const name = "scys-feishu-knowledge";
export const inject = ["scysKnowledge", "tools"];

export function apply(ctx: {
  scysKnowledge: { tool: ReturnType<typeof createKnowledgeTool> };
  tools: { register(tool: ReturnType<typeof createKnowledgeTool>): () => void };
}): void {
  ctx.tools.register(ctx.scysKnowledge.tool);
}
