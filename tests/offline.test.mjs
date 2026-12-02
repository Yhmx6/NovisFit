import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
const template = await readFile(
  new URL("../scripts/service-worker.js", import.meta.url),
  "utf8",
);
const report = "/assets/" + encodeURIComponent("知识库审核") + "-r1.md";
const manifest = ["/index.html", "/assets/main.js", report];

function offlineWorker(missing = false) {
  const handlers = new Map();
  const cache = {
    // This test reproduces the observed Vary: Origin difference between addAll and a module request.
    async match(key, options) {
      return manifest.includes(key) &&
        options?.ignoreVary &&
        !(missing && key === report)
        ? { key }
        : undefined;
    },
  };
  const origin = "https://example.test";
  vm.runInNewContext(
    template
      .replace("__FIRSTSET_CACHE__", '"firstset-offline-test"')
      .replace("__FIRSTSET_FILES__", JSON.stringify(manifest)),
    {
      self: {
        location: { origin },
        addEventListener: (name, fn) => handlers.set(name, fn),
      },
      caches: { open: async () => cache },
      URL,
      fetch: async () => {
        throw new Error("offline");
      },
    },
  );
  function request(path, mode = "cors") {
    let response;
    handlers.get("fetch")({
      request: { url: new URL(path, origin).href, method: "GET", mode },
      respondWith: (p) => {
        response = p;
      },
    });
    return response;
  }
  async function readiness() {
    let reply;
    let settled;
    handlers.get("message")({
      data: "check-offline",
      ports: [
        {
          postMessage: (v) => {
            reply = v;
          },
        },
      ],
      waitUntil: (p) => {
        settled = p;
      },
    });
    await settled;
    return reply;
  }
  return { request, readiness };
}
test("首次离线重开可命中 HTML、跨 Origin 请求模式的模块和中文审核报告", async () => {
  const worker = offlineWorker();
  assert.equal((await worker.request("/", "navigate")).key, "/index.html");
  assert.equal(
    (await worker.request("/assets/main.js")).key,
    "/assets/main.js",
  );
  assert.equal((await worker.request(report)).key, report);
  assert.equal(
    worker.request("https://another.test/assets/main.js"),
    undefined,
  );
  assert.equal(worker.request("/api/private"), undefined);
});
test("完整清单缓存好后才显示离线就绪", async () => {
  assert.equal(await offlineWorker().readiness(), "ready");
  assert.equal(await offlineWorker(true).readiness(), "missing");
});
