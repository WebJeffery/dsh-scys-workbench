import { safeUrl } from "../contracts.ts";

// Feishu document images use the media token as the last segment of the
// SCYS attachment URL. Only resolve tokens against this post's attachments.
export function documentImageIndex(images: readonly string[]) {
  const bySource = new Map<string, string>();
  for (const image of images) {
    const url = safeUrl(image);
    if (!url) continue;
    bySource.set(url, url);
    const path = new URL(url).pathname;
    const token = path.split("/").pop();
    if (token && path.startsWith("/upload/doc/")) bySource.set(token, url);
  }
  return bySource;
}

// The merged text returned by topicDetail has one bare filename per image.
// Keep the original post unchanged for search, copying and AI references.
export function placeArticleImages(body: string, images: readonly string[]) {
  const urls = images.map(safeUrl).filter((url): url is string => !!url);
  if (!urls.length) return { markdown: body, attachments: [] };
  const lines = body.split(/\r?\n/);
  const slots: number[] = [];
  const embedded = new Set<string>();
  let fence = "";
  lines.forEach((line, index) => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
      return;
    }
    if (fence || /^(?: {4}|\t)/.test(line)) return;
    for (const match of line.matchAll(
      /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))/g,
    )) {
      const url = safeUrl(match[1] ?? match[2]);
      if (url) embedded.add(url);
    }
    const name = line.trim();
    if (
      /^[^\\/:*?"<>|`[\]]{1,255}\.(?:jpe?g|png|gif|webp|bmp|avif)$/i.test(name)
    )
      slots.push(index);
  });
  const remaining = urls.filter((url) => !embedded.has(url));
  if (!slots.length) return { markdown: body, attachments: remaining };
  const documents = remaining.filter((url) =>
    new URL(url).pathname.startsWith("/upload/doc/"),
  );
  const ordered = documents.length ? documents : remaining;
  // A missing attachment could shift every later image into the wrong paragraph.
  if (ordered.length !== slots.length)
    return { markdown: body, attachments: remaining };
  slots.forEach((index, i) => {
    const alt = lines[index].trim().replaceAll("&", "&amp;");
    const url = ordered[i].replaceAll("&", "&amp;");
    lines[index] = `![${alt}](<${url}>)`;
  });
  const placed = new Set(ordered);
  return {
    markdown: lines.join("\n"),
    attachments: remaining.filter((url) => !placed.has(url)),
  };
}
