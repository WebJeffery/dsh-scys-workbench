import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const { name } = JSON.parse(
  await readFile(new URL("./package.json", import.meta.url), "utf8"),
);
await mkdir("lib", { recursive: true });
await build({
  entryPoints: ["src/index.ts", "src/feishu-agent.ts"],
  outdir: "lib",
  bundle: true,
  packages: "external",
  format: "esm",
  platform: "node",
  target: "node22",
  sourcemap: true,
});

const client = await build({
  entryPoints: ["src/client/index.tsx"],
  outfile: "lib/client.js",
  bundle: true,
  format: "cjs",
  platform: "browser",
  target: "chrome120",
  jsx: "transform",
  loader: { ".svg": "dataurl" },
  external: [
    "react",
    "react-dom",
    "react-dom/client",
    "react/jsx-runtime",
    "react/jsx-dev-runtime",
  ],
  write: false,
});
const js = client.outputFiles.find((file) => file.path.endsWith(".js"));
const css = client.outputFiles.find((file) => file.path.endsWith(".css"));
if (!js || !css) throw new Error("Missing client JavaScript or stylesheet");

await writeFile(
  "lib/client.js",
  [
    `window.__ModuleLoader__.load({id: ${JSON.stringify(name)}, factory: (require) => {`,
    "const module = {exports: {}}; const exports = module.exports;",
    `const workbenchStyles = ${JSON.stringify(css.text)};`,
    js.text,
    "return module.exports; }});",
  ].join("\n"),
);
