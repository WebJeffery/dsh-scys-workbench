import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PLUGIN_TITLE } from "../src/plugin.ts";

test("publishes a consistent standalone Harness plugin identity", async () => {
  const read = (path) =>
    readFile(new URL(`../${path}`, import.meta.url), "utf8");
  const manifest = JSON.parse(await read("package.json"));
  const listing = JSON.parse(await read("dsh.plugin.json"));
  const patch = await read("cordis.patch.yml");
  assert.equal(manifest.name, "dsh-scys-workbench");
  assert.equal(manifest.displayName, "生财有术工作台");
  assert.equal(listing.id, manifest.name);
  assert.match(patch, /name: ['"]?dsh-scys-workbench/);
  assert.equal(manifest.dsh.client.platform, "web");
});

test("the installed listing and sidebar share the workbench name and icon", async () => {
  const read = (path) =>
    readFile(new URL(`../${path}`, import.meta.url), "utf8");
  const manifest = JSON.parse(await read("package.json"));
  assert.equal(manifest.exports["./locale/*.json"], "./locale/*.json");
  assert.ok(manifest.files.includes("locale"));
  for (const locale of ["zh", "en"]) {
    const { meta } = JSON.parse(await read(`locale/${locale}.json`));
    assert.equal(meta.title, PLUGIN_TITLE);
  }
  assert.equal(manifest.exports["./icon"], manifest.icon);
  assert.match(
    await read("src/client/icon.tsx"),
    /import workbenchIcon from "\.\.\/\.\.\/assets\/icon\.svg"/,
  );
});

test("desktop activation only depends on the web server and authenticated connection", async () => {
  const { inject } = await import("../src/index.ts");
  // Cordis treats every key in an object-form inject as a prerequisite.
  const services = Array.isArray(inject) ? inject : Object.keys(inject);
  assert.deepEqual([...services].sort(), ["connection", "webServer"]);
});
