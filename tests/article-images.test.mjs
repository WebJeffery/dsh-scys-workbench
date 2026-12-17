import { test } from "node:test";
import assert from "node:assert/strict";
import {
  placeArticleImages,
  documentImageIndex,
} from "../src/client/article-images.ts";
import { findFeishuDocument } from "../src/feishu-document.ts";

const base = "https://search01.shengcaiyoushu.com/upload/doc/test/";
const a = base + "FirstToken";
const b = base + "SecondToken?width=1080&format=jpeg";
const cover = "https://example.org/cover.jpg";

test("restores consecutive filenames at the right paragraph and leaves unrelated attachments at the end", () => {
  const first = "微信图片_20261214124937_1132_174.jpg";
  const second = "屏幕截图 2026-12-13 140009.PNG";
  const body = ["段落一", first, "", second, "", "段落二"].join("\r\n");
  const result = placeArticleImages(body, [cover, a, b]);
  assert.deepEqual(result.attachments, [cover]);
  assert.equal(
    result.markdown,
    [
      "段落一",
      "![" + first + "](<" + a + ">)",
      "",
      "![" + second + "](<" + b.replace("&", "&amp;") + ">)",
      "",
      "段落二",
    ].join("\n"),
  );
});

test("repeated names map positionally while code, URLs and existing Markdown stay intact", () => {
  const prefix = [
    "~~~txt",
    "image.png",
    "~~~",
    "    image.png",
    "https://example.org/image.png",
    "![已有图片](" + cover + ")",
  ].join("\n");
  const result = placeArticleImages(prefix + "\nimage.png\nimage.png", [
    cover,
    a,
    base + "ThirdToken",
  ]);
  assert.ok(result.markdown.startsWith(prefix));
  assert.equal(result.markdown.split("![image.png]").length, 3);
  assert.deepEqual(result.attachments, []);
});

test("mismatched counts preserve text and the gallery instead of shifting image positions", () => {
  const body = "段落\nimage.jpg\n另一段";
  assert.deepEqual(placeArticleImages(body, [a, b]), {
    markdown: body,
    attachments: [a, b],
  });
  assert.deepEqual(placeArticleImages(body, ["javascript:alert(1)"]), {
    markdown: body,
    attachments: [],
  });
  assert.deepEqual(placeArticleImages("无占位符", [a]), {
    markdown: "无占位符",
    attachments: [a],
  });
});

test("rich document resolves only image tokens or URLs in the approved post", () => {
  const index = documentImageIndex([b, a, cover, "javascript:alert(1)"]);
  assert.equal(index.get("FirstToken"), a);
  assert.equal(index.get("SecondToken"), b);
  assert.equal(index.get(cover), cover);
  assert.equal(index.get("cover.jpg"), undefined);
  assert.equal(index.get("https://other.example/injected.png"), undefined);
  assert.equal(index.get("javascript:alert(1)"), undefined);
});

test("Feishu wiki links support escaped URLs without expanding the allowed domain or accepting ambiguous links", () => {
  const url = "https://my.feishu.cn/wiki/ExampleToken";
  assert.equal(
    findFeishuDocument(
      '<e type="web" href="' + encodeURIComponent(url + "?source=x") + '" />',
    ),
    url,
  );
  assert.equal(
    findFeishuDocument(url + " https://my.feishu.cn/docx/Another"),
    undefined,
  );
  assert.equal(
    findFeishuDocument("https://my.feishu.cn.example.org/wiki/ExampleToken"),
    undefined,
  );
  assert.equal(
    findFeishuDocument("https://my.feishu.cn/wiki/ExampleToken/extra"),
    undefined,
  );
});
