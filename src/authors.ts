import type { LocalFollows } from "./contracts.ts";

type Identity = LocalFollows["owner"];

export function authorKey({ ref }: Identity) {
  return "unionUserId" in ref
    ? "user-" + ref.unionUserId
    : "group-" + ref.xqGroupNumber;
}

function numberOf({ ref, groupNumber }: Identity) {
  return "xqGroupNumber" in ref ? ref.xqGroupNumber : groupNumber;
}

export function sameAuthor(a: Identity, b: Identity) {
  if ("unionUserId" in a.ref && "unionUserId" in b.ref)
    return a.ref.unionUserId === b.ref.unionUserId;
  return !!numberOf(a) && numberOf(a) === numberOf(b);
}

export function officialProfileUrl(author: Identity): string | undefined {
  const { ref } = author;
  if (!("unionUserId" in ref) || !/^[1-9]\d{0,39}$/.test(ref.unionUserId))
    return;
  const url = new URL("https://scys.com/personal/" + ref.unionUserId);
  const group = numberOf(author);
  if (group && /^[1-9]\d{0,39}$/.test(group))
    url.searchParams.set("number", group);
  return url.href;
}
