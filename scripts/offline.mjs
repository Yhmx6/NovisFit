import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

const root = "dist";
async function listFiles(dir) {
  const files = [];
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const relative = dir ? dir + "/" + entry.name : entry.name;
    if (entry.isDirectory()) files.push(...(await listFiles(relative)));
    else if (relative !== "sw.js") files.push(relative);
  }
  return files.sort();
}

const runtimeNames = [
  "react",
  "react-dom",
  "scheduler",
  "lucide-react",
  "pdfjs-dist",
  "tesseract.js-core",
  "bmp-js",
  "regenerator-runtime",
  "wasm-feature-detect",
  "zlibjs",
  "tesseract.js",
  "idb-keyval",
  "is-url",
];
const licenseName = {
  "tesseract.js": "LICENSE.md",
  "idb-keyval": "LICENCE",
  "is-url": "LICENSE-MIT",
};
const notices = await Promise.all(
  runtimeNames.map(
    async (name) =>
      name +
      "\n" +
      (await readFile(
        join("node_modules", name, licenseName[name] ?? "LICENSE"),
        "utf8",
      )),
  ),
);
notices.push(
  await readFile(
    "node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt",
    "utf8",
  ),
);
await writeFile(join(root, "third-party-licenses.txt"), notices.join("\n\n"));
await writeFile(join(root, "LICENSE.txt"), await readFile("LICENSE"));
await writeFile(join(root, "NOTICE.md"), await readFile("NOTICE.md"));

const template = await readFile(
  new URL("./service-worker.js", import.meta.url),
  "utf8",
);
const files = await listFiles("");
const hash = createHash("sha256").update(template);
for (const file of files)
  hash.update(file).update(await readFile(join(root, file)));
const cache = "firstset-offline-" + hash.digest("hex").slice(0, 14);
const routes = files.map(
  (f) => "/" + f.split("/").map(encodeURIComponent).join("/"),
);
const worker = template
  .replace("__FIRSTSET_CACHE__", JSON.stringify(cache))
  .replace("__FIRSTSET_FILES__", JSON.stringify(routes));
await writeFile(join(root, "sw.js"), worker);
console.log("离线内容已生成", files.length, "项，版本", cache);
