import { readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const worker = "dist/server/index.js";
const { outputFiles } = await build({
  stdin: { contents: await readFile(worker, "utf8"), resolveDir: process.cwd(), sourcefile: worker },
  bundle: true,
  format: "esm",
  loader: { ".woff": "binary" },
  minify: true,
  write: false,
});
await writeFile(worker, outputFiles[0].contents);
