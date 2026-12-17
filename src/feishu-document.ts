import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { record } from "./contracts.ts";

const exec = promisify(execFile);

export function findFeishuDocument(body: string): string | undefined {
  const links = new Set<string>();
  for (const match of body.matchAll(/\bhref="([^"]+)"|(https:\/\/[^\s<>"\])]+)/g)) {
    try {
      const url = new URL(match[1] ? decodeURIComponent(match[1]) : match[2]);
      if (
        url.protocol === "https:" &&
        !url.username && !url.password && !url.port &&
        /(?:^|\.)(?:feishu\.cn|larksuite\.com)$/.test(url.hostname) &&
        /^\/(?:docx|wiki)\/[a-z\d]+\/?$/i.test(url.pathname)
      ) links.add(url.origin + url.pathname.replace(/\/$/, ""));
    } catch {
      // The source can contain arbitrary links or malformed encodings.
    }
  }
  return links.size === 1 ? [...links][0] : undefined;
}

export type ReadFeishuDocument = (url: string, signal: AbortSignal) => Promise<string | null>;

export const readFeishuDocument: ReadFeishuDocument = async (url, signal) => {
  try {
    const { stdout } = await exec("lark-cli", [
      "docs", "+fetch", "--as", "user", "--doc", url, "--detail", "full",
    ], { signal, timeout: 8_000, maxBuffer: 2_000_000 });
    const response = record(JSON.parse(stdout));
    const content = record(record(response.data).document).content;
    return response.ok === true && typeof content === "string" && content.trim()
      ? content
      : null;
  } catch {
    signal.throwIfAborted();
    return null;
  }
};
