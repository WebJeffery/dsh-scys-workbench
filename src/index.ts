import { homedir } from "node:os";
import { join } from "node:path";
import { createScysHost, type HostContext } from "./host.ts";
import { PLUGIN_ID } from "./plugin.ts";

export const name = PLUGIN_ID;
export const inject = {
  webServer: { required: true },
  connection: { required: true },
  profileContext: { required: false },
  llm: { required: false },
  agents: { required: false },
  imConnector: { required: false },
  agentPresets: { required: false },
  agentDefaultModel: { required: false },
};

export function apply(ctx: HostContext): void {
  const profile = ctx.get("profileContext");
  const home = process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
  createScysHost(join(profile?.dir ?? home, PLUGIN_ID)).apply(ctx);
}
