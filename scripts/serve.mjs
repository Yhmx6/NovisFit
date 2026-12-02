import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { routeQuestion } from "../src/questionRouting.mjs";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
const port = Number(process.env.FIRSTSET_PORT || 4173);
const modelPort = Number(process.env.FIRSTSET_MODEL_PORT || 11434);
if (!Number.isInteger(modelPort) || modelPort < 1 || modelPort > 65535)
  throw new Error("FIRSTSET_MODEL_PORT 需为有效的本机端口。");
const modelHost = "http://127.0.0.1:" + modelPort;
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
  ".gz": "application/gzip",
  ".txt": "text/plain; charset=utf-8",
};
const intents = [
  "start",
  "equipment",
  "weight",
  "effect",
  "energy",
  "body",
  "recovery",
  "change",
  "growth",
  "gaps",
  "posture",
  "progress",
  "goal",
  "urgent",
  "injury",
  "unknown",
];
const labels =
  "start 今天如何开始。equipment 认器械或替换。weight 选重和记组。effect 评估训练效果。energy 估算消耗。body 个人身体指标。recovery 训练后回访。change 熬夜、疲劳、生病或临时有事怎么调整。growth 四阶段成长与升级条件。gaps 五维练习覆盖与下周短板。posture 体态关注与动作自检。progress 同机加重的依据。goal 目标或排课。urgent 急症。injury 受伤或新发疼痛。unknown 其他。遇到急症或新发疼痛时优先选择相应主题。";
function json(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(body));
}
async function localModels(signal = AbortSignal.timeout(2500)) {
  const response = await fetch(modelHost + "/api/tags", {
    signal,
    redirect: "error",
  });
  if (!response.ok) throw new Error();
  const { models } = await response.json();
  return (models ?? [])
    .map((m) => m.name)
    .filter(
      (n) =>
        typeof n === "string" && n.length < 200 && !/cloud|https?:/i.test(n),
    )
    .slice(0, 60);
}

function chatMessages(value) {
  // One system prompt, followed by at most six turns ending in a question.
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    value.length > 13 ||
    value[0]?.role !== "system" ||
    value.at(-1)?.role !== "user"
  )
    return;
  const limits = { system: 12000, user: 4000, assistant: 8000 };
  const messages = [];
  for (const item of value) {
    const { role, content } = item ?? {};
    if (
      typeof role !== "string" ||
      !Object.hasOwn(limits, role) ||
      typeof content !== "string" ||
      !content.trim() ||
      content.length > limits[role] ||
      (messages.length && (role === "system" || role === messages.at(-1).role))
    )
      return;
    messages.push({ role, content });
  }
  return messages;
}

async function modelApi(req, res, path) {
  if (path === "/api/firstset" && req.method === "GET")
    return json(res, 200, { app: "firstset", version: "1.0.0" });
  if (path === "/api/coach/models" && req.method === "GET") {
    try {
      json(res, 200, { models: await localModels() });
    } catch {
      json(res, 200, { models: [] });
    }
    return;
  }
  const isChat = path === "/api/coach/chat";
  if ((!isChat && path !== "/api/coach/intent") || req.method !== "POST")
    return json(res, 404, { error: "无此接口" });
  const origin = req.headers.origin;
  if (
    !origin ||
    origin !== "http://" + req.headers.host ||
    req.headers["content-type"]?.split(";")[0] !== "application/json"
  )
    return json(res, 403, { error: "请从当前网页发送" });
  const maxBytes = isChat ? 256 * 1024 : 2200;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) return json(res, 413, { error: "问题过长" });
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return json(res, 400, { error: "格式无效" });
  }
  if (
    typeof data?.model !== "string" ||
    !data.model.trim() ||
    data.model.length >= 200
  )
    return json(res, 400, { error: "问题或模型无效" });
  const messages = isChat ? chatMessages(data.messages) : undefined;
  if (
    isChat
      ? !messages
      : typeof data.question !== "string" ||
        !data.question.trim() ||
        data.question.length > 350
  )
    return json(res, 400, { error: "问题或对话格式无效" });

  const questions = isChat
    ? messages.filter((m) => m.role === "user").map((m) => m.content)
    : [data.question];
  const topics = questions.map(routeQuestion);
  const safety = ["urgent", "injury"].find((topic) => topics.includes(topic));
  if (safety) {
    return isChat
      ? json(res, 422, { error: "请查看本地安全指引", intent: safety })
      : json(res, 200, { intent: safety });
  }
  const disconnected = new AbortController();
  res.once("close", () => disconnected.abort());
  const deadline = AbortSignal.any([
    disconnected.signal,
    AbortSignal.timeout(18000),
  ]);
  try {
    const models = await localModels(
      AbortSignal.any([deadline, AbortSignal.timeout(2500)]),
    );
    if (!models.includes(data.model))
      return json(res, 422, { error: "模型未安装" });
    const modelInfo = await fetch(modelHost + "/api/show", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: data.model }),
      signal: AbortSignal.any([deadline, AbortSignal.timeout(3000)]),
      redirect: "error",
    });
    if (!modelInfo.ok) return json(res, 422, { error: "无法验证本机模型" });
    const info = await modelInfo.json();
    if (info.remote_model || info.remote_host)
      return json(res, 422, { error: "仅支持本机模型" });
    const response = await fetch(modelHost + "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal: deadline,
      body: JSON.stringify({
        model: data.model,
        stream: false,
        think: false,
        options: isChat
          ? { temperature: 0.4, num_predict: 600 }
          : { temperature: 0, num_predict: 30 },
        format: isChat
          ? undefined
          : {
              type: "object",
              properties: { intent: { type: "string", enum: intents } },
              required: ["intent"],
            },
        messages: isChat
          ? messages
          : [
              {
                role: "system",
                content: "给问题选择一个主题，只返回规定的 JSON。" + labels,
              },
              { role: "user", content: data.question },
            ],
      }),
    });
    if (!response.ok) throw new Error();
    const body = await response.json();
    if (isChat) {
      const reply = body?.message?.content;
      if (typeof reply !== "string" || !reply.trim() || reply.length > 8000)
        throw new Error();
      return json(res, 200, { reply: reply.trim() });
    }
    const intent = JSON.parse(body.message.content).intent;
    return json(res, 200, {
      intent: intents.includes(intent) ? intent : "unknown",
    });
  } catch {
    return json(res, 503, { error: "本机模型未就绪，使用离线问答" });
  }
}
const server = createServer(async (req, res) => {
  try {
    if (
      !new Set(["127.0.0.1:" + port, "localhost:" + port]).has(req.headers.host)
    ) {
      return json(res, 403, { error: "仅允许本机访问" });
    }
    const path = decodeURIComponent(
      new URL(req.url, "http://127.0.0.1").pathname,
    );
    if (path.startsWith("/api/")) {
      await modelApi(req, res, path);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD")
      return json(res, 405, { error: "请求方式不支持" });
    const target = resolve(root, "." + (path === "/" ? "/index.html" : path));
    if (
      !target.startsWith(root + sep) ||
      path.includes("\\") ||
      path.includes("\0")
    )
      return json(res, 400, { error: "无效路径" });
    const file = await stat(target).catch(() => null);
    if (!file?.isFile()) return json(res, 404, { error: "资源不存在" });
    res.writeHead(200, {
      "Content-Type": mime[extname(target)] || "application/octet-stream",
      "Content-Length": file.size,
      "Cache-Control": path.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    if (req.method === "HEAD") res.end();
    else
      createReadStream(target)
        .on("error", () => res.destroy())
        .pipe(res);
  } catch {
    if (!res.headersSent) json(res, 400, { error: "无法处理请求" });
    else res.destroy();
  }
});
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("FIRSTSET_PORT 需为有效端口。");
await stat(resolve(root, "index.html"));
const origin = "http://127.0.0.1:" + port;
const shouldOpen = process.argv.includes("--open");
function openBrowser() {
  if (!shouldOpen) return;
  const [program, args] =
    process.platform === "win32"
      ? ["rundll32.exe", ["url.dll,FileProtocolHandler", origin]]
      : process.platform === "darwin"
        ? ["open", [origin]]
        : ["xdg-open", [origin]];
  const child = spawn(program, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.on("error", () => console.log("请在浏览器打开 " + origin));
  child.unref();
}
server.on("error", async (e) => {
  if (e.code === "EADDRINUSE") {
    try {
      const res = await fetch(origin + "/api/firstset", {
        signal: AbortSignal.timeout(1000),
      });
      if ((await res.json()).app === "firstset") {
        console.log("NovisFit 已运行  " + origin);
        openBrowser();
        return;
      }
    } catch {}
    console.error(
      "本机端口 " +
        port +
        " 已被其他服务占用。请先关闭占用服务，或通过 FIRSTSET_PORT 指定端口。不同地址使用独立档案。",
    );
  } else console.error("本机服务启动失败。");
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log("NovisFit 已启动  " + origin + "  · 在此终端按 Ctrl+C 关闭");
  openBrowser();
});
