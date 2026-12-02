import { mkdir, copyFile } from "node:fs/promises";
import { resolve } from "node:path";
const output = resolve("public/report-engine");
await mkdir(output, { recursive: true });
const files = [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "core-lstm.wasm.js"],
  [
    "@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz",
    "chi_sim.traineddata.gz",
  ],
];
for (const [source, name] of files)
  await copyFile(resolve("node_modules", source), resolve(output, name));
