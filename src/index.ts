import { homedir } from "node:os";
import { join } from "node:path";
import { createScysHost, type HostContext } from "./host.ts";
import { PLUGIN_ID } from "./plugin.ts";

export const name = PLUGIN_ID;
// Cordis waits for every top-level key, including entries with { required: false }.
// Optional services use ctx.get() or a scoped ctx.inject() in the host.
export const inject = ["webServer", "connection"];

export function apply(ctx: HostContext): void {
  const profile = ctx.get("profileContext");
  const home = process.env.DSH_HOME?.trim() || join(homedir(), ".dsh");
  createScysHost(join(profile?.dir ?? home, PLUGIN_ID)).apply(ctx);
}
