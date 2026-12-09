/** Repair strong delimiters without rewriting code or escaped Markdown. */
export function normalizeMarkdownEmphasis(content: string): string {
  const repair = (text: string) =>
    text.replace(
      /(?<![\\*])\*\*([^*\n]+?)\*\*(?!\*)/g,
      (original, body: string, offset: number) => {
        const trimmed = body.trim();
        if (!trimmed) return original;
        const before = body.match(/^[ \t]+/)?.[0] || "";
        const after = body.match(/[ \t]+$/)?.[0] || "";
        // A punctuation mark before the closing ** conflicts with adjacent prose.
        const label =
          !after && /^[\p{L}\p{N}]/u.test(text.slice(offset + original.length))
            ? trimmed.match(/^(.+[\p{L}\p{N}])([：；])$/u)
            : undefined;
        return label
          ? `${before}**${label[1]}**${label[2]}`
          : trimmed === body
            ? original
            : `${before}**${trimmed}**${after}`;
      },
    );
  const prose = (text: string) => {
    const protectedParts = /\\[^\n]|(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;
    let output = "",
      cursor = 0;
    for (const match of text.matchAll(protectedParts)) {
      output += repair(text.slice(cursor, match.index)) + match[0];
      cursor = match.index! + match[0].length;
    }
    return output + repair(text.slice(cursor));
  };
  let output = "",
    pending = "",
    fence: string | undefined;
  const flush = () => {
    output += prose(pending);
    pending = "";
  };
  for (const line of content.match(/[^\n]*\n|[^\n]+$/g) || []) {
    if (fence) {
      output += line;
      const closing = line.match(/^ {0,3}(`+|~+)[ \t]*(?:\n|$)/)?.[1];
      if (closing?.[0] === fence[0] && closing.length >= fence.length)
        fence = undefined;
      continue;
    }
    const opening = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (opening || /^(?: {4}|\t)/.test(line)) {
      flush();
      output += line;
      fence = opening;
    } else pending += line;
  }
  flush();
  return output;
}
