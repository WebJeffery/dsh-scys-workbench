import React from "react";
import { documentImageIndex } from "./article-images.ts";
import { ReaderImage } from "./reader-image.tsx";
import { safeUrl } from "../contracts.ts";

const elements = new Set([
  "p", "b", "strong", "i", "em", "u", "s", "del", "span", "mark", "sub", "sup",
  "h1", "h2", "h3", "h4", "h5", "h6", "pre", "code", "br", "hr",
  "ol", "ul", "li", "blockquote", "thead", "tbody", "tfoot", "tr", "th", "td",
  "col", "colgroup",
]);
const ignored = new Set(["title", "script", "style", "iframe", "object", "svg"]);

function color(element: Element, name: string): string | undefined {
  const value = element.getAttribute(name);
  return value && /^(?:#[\da-f]{3,8}|rgba?\([\d.,%\s]+\))$/i.test(value) ? value : undefined;
}

function positiveInt(element: Element, name: string, limit = 100): number | undefined {
  const value = Number(element.getAttribute(name));
  return Number.isSafeInteger(value) && value > 0 && value <= limit ? value : undefined;
}

type ResolveImage = (source: string) => string | undefined;

function render(node: Node, key: number, resolveImage: ResolveImage): React.ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const element = node as Element;
  const name = element.localName.toLowerCase();
  if (ignored.has(name)) return null;
  if (name === "img") {
    const url = resolveImage(element.getAttribute("src") ?? "");
    if (!url) return null;
    return <ReaderImage key={key} src={url}
      alt={element.getAttribute("name") || element.getAttribute("alt") || "正文配图"}
      width={positiveInt(element, "width", 50000)} height={positiveInt(element, "height", 50000)} />;
  }
  const children = Array.from(element.childNodes, (child, index) => render(child, index, resolveImage));
  if (name === "callout") {
    const emoji = element.getAttribute("emoji");
    const style = {
      "--scys-callout-background": color(element, "background-color"),
      "--scys-callout-border": color(element, "border-color"),
    } as React.CSSProperties;
    return (
      <aside className="scys-feishu-callout" style={style} key={key}>
        {emoji && <span aria-hidden="true">{emoji}</span>}
        <div>{children}</div>
      </aside>
    );
  }
  if (name === "table") {
    return <div className="scys-markdown-table" key={key}><table>{children}</table></div>;
  }
  if (name === "a") {
    const href = safeUrl(element.getAttribute("href"));
    return href
      ? <a key={key} href={href} target="_blank" rel="noopener noreferrer">{children}</a>
      : <React.Fragment key={key}>{children}</React.Fragment>;
  }
  if (!elements.has(name)) return <React.Fragment key={key}>{children}</React.Fragment>;
  if (name === "br" || name === "hr") return React.createElement(name, { key });
  if (name === "col")
    return <col key={key} style={{ width: positiveInt(element, "width", 1000) }} />;
  const style = {
    "--scys-feishu-text": color(element, "text-color"),
    "--scys-feishu-background": color(element, "background-color"),
  } as React.CSSProperties;
  const start = name === "ol" ? positiveInt(element, "start", 10_000) : undefined;
  const spans = name === "td" || name === "th" ? {
    colSpan: positiveInt(element, "colspan"),
    rowSpan: positiveInt(element, "rowspan"),
  } : {};
  return React.createElement(name, { key, style, start, ...spans }, children);
}

export function parseFeishuDocument(xml: string, images: readonly string[]) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return null;
  const doc = new DOMParser().parseFromString("<document>" + xml + "</document>", "application/xml");
  if (doc.querySelector("parsererror") || !doc.documentElement.textContent?.trim()) return null;
  const bySource = documentImageIndex(images);
  const used = new Set<string>();
  const resolveImage: ResolveImage = (source) => {
    const url = bySource.get(source);
    if (url) used.add(url);
    return url;
  };
  const content = Array.from(doc.documentElement.childNodes, (child, index) => render(child, index, resolveImage));
  return { content, attachments: images.filter(url => !used.has(url)) };
}
