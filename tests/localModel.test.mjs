import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, copyFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("本机接口只把本次问题交给已安装的本地模型，拒绝跨站请求、远端代理和任意输出", async () => {
  const dir = await mkdtemp(join(tmpdir(), "firstset-private-api-"));
  let chat,
    intent = "equipment",
    remote = false,
    app;
  const stub = createServer(async (req, res) => {
    let text = "";
    for await (const part of req) text += part;
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/api/tags")
      res.end(
        JSON.stringify({
          models: [{ name: "sample:tiny" }, { name: "sample:cloud" }],
        }),
      );
    else if (req.url === "/api/show")
      res.end(
        JSON.stringify(
          remote
            ? { remote_host: "private-example" }
            : { capabilities: ["completion"] },
        ),
      );
    else if (req.url === "/api/chat") {
      chat = JSON.parse(text);
      res.end(
        JSON.stringify({ message: { content: JSON.stringify({ intent }) } }),
      );
    } else {
      res.statusCode = 404;
      res.end("{}");
    }
  });
  try {
    await mkdir(join(dir, "dist"));
    await mkdir(join(dir, "scripts"));
    await copyFile(
      new URL("../scripts/serve.mjs", import.meta.url),
      join(dir, "scripts/serve.mjs"),
    );
    await writeFile(join(dir, "dist/index.html"), "test");
    stub.listen(0, "127.0.0.1");
    await once(stub, "listening");
    const reserve = createServer();
    reserve.listen(0, "127.0.0.1");
    await once(reserve, "listening");
    const port = reserve.address().port;
    await new Promise((r) => reserve.close(r));
    const url = "http://127.0.0.1:" + port;
    app = spawn(process.execPath, ["scripts/serve.mjs"], {
      cwd: dir,
      env: {
        ...process.env,
        FIRSTSET_PORT: String(port),
        FIRSTSET_MODEL_PORT: String(stub.address().port),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    await Promise.race([
      once(app.stdout, "data"),
      once(app, "exit").then(() => {
        throw Error("本机服务未启动");
      }),
    ]);
    const models = await (await fetch(url + "/api/coach/models")).json();
    assert.deepEqual(models.models, ["sample:tiny"]);
    const post = (origin = url, question = "这台器械怎么用") =>
      fetch(url + "/api/coach/intent", {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "sample:tiny",
          question,
          unrequestedProfile: { weightKg: 80 },
        }),
      });
    assert.equal((await post("http://different.invalid")).status, 403);
    assert.equal((await (await post()).json()).intent, "equipment");
    assert.equal(chat.messages.length, 2);
    assert.equal(chat.messages[1].content, "这台器械怎么用");
    assert.ok(!JSON.stringify(chat).includes("weightKg"));
    for (const [topic, question] of [
      ["growth", "我处于哪个阶段？"],
      ["gaps", "该先补哪个薄弱维度？"],
      ["posture", "按我的体态关注点怎么做动作自检？"],
      ["change", "临时有事怎么调整？"],
    ]) {
      intent = topic;
      assert.equal((await (await post(url, question)).json()).intent, topic);
      assert.ok(chat.format.properties.intent.enum.includes(topic));
      assert.ok(chat.messages[0].content.includes(topic));
      assert.equal(chat.messages[1].content, question);
      assert.ok(!JSON.stringify(chat).includes("weightKg"));
    }
    intent = "increase-weight-100";
    assert.equal((await (await post()).json()).intent, "unknown");
    remote = true;
    assert.equal((await post()).status, 422);
  } finally {
    if (app && app.exitCode == null) {
      const exited = once(app, "exit");
      app.kill();
      await exited;
    }
    stub.closeAllConnections();
    await new Promise((r) => stub.close(r));
    await rm(dir, { recursive: true, force: true });
  }
});
