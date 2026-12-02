import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, copyFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("本机模型服务保留离线主题接口并支持经安全分流的多轮对话", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "firstset-private-api-"));
  let chat,
    intent = "equipment",
    reply = "你刚才问的是选重。可以先回看上一组的体感记录。",
    upstreamError = false,
    remote = false,
    app;
  const requests = [];
  const stub = createServer(async (req, res) => {
    requests.push(req.url);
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
      if (upstreamError) {
        res.statusCode = 500;
        return res.end(JSON.stringify({ error: "模拟上游内部诊断内容" }));
      }
      res.end(
        JSON.stringify({
          message: {
            content: chat.format ? JSON.stringify({ intent }) : reply,
          },
        }),
      );
    } else {
      res.statusCode = 404;
      res.end("{}");
    }
  });
  try {
    await mkdir(join(dir, "dist"));
    await mkdir(join(dir, "scripts"));
    await mkdir(join(dir, "src"));
    await copyFile(
      new URL("../src/questionRouting.mjs", import.meta.url),
      join(dir, "src/questionRouting.mjs"),
    );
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
    const logs = [];
    app.stdout.on("data", (part) => logs.push(part.toString()));
    app.stderr.on("data", (part) => logs.push(part.toString()));
    await Promise.race([
      once(app.stdout, "data"),
      once(app, "exit").then(() => {
        throw Error("本机服务未启动");
      }),
    ]);
    await t.test(
      "原主题接口只把本次问题交给已安装的本地模型，拒绝跨站请求、远端代理和任意输出",
      async () => {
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
          assert.equal(
            (await (await post(url, question)).json()).intent,
            topic,
          );
          assert.ok(chat.format.properties.intent.enum.includes(topic));
          assert.ok(chat.messages[0].content.includes(topic));
          assert.equal(chat.messages[1].content, question);
          assert.ok(!JSON.stringify(chat).includes("weightKg"));
        }
        intent = "increase-weight-100";
        assert.equal((await (await post()).json()).intent, "unknown");
        remote = true;
        assert.equal((await post()).status, 422);
        remote = false;
      },
    );

    const messages = [
      {
        role: "system",
        content: "只根据脱敏训练事实回答，出现胸痛时停止练习。",
      },
      { role: "user", content: "怎么选重？" },
      { role: "assistant", content: "可以先回看同机试做记录。" },
      { role: "user", content: "那下一组呢？" },
    ];
    const payload = { model: "sample:tiny", messages };
    const postChat = (body = payload, origin = url) =>
      fetch(url + "/api/coach/chat", {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    await t.test(
      "仅转发授权对话字段，并以本机自由文本回复连续追问",
      async () => {
        const before = requests.length;
        const response = await postChat({
          ...payload,
          profile: { name: "未授权姓名" },
          messages: messages.map((m) => ({ ...m, photo: "原图" })),
        });
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { reply });
        assert.deepEqual(requests.slice(before), [
          "/api/tags",
          "/api/show",
          "/api/chat",
        ]);
        assert.deepEqual(chat.messages, messages);
        assert.equal(chat.model, payload.model);
        assert.equal(chat.stream, false);
        assert.equal(chat.format, undefined);
        assert.doesNotMatch(JSON.stringify(chat), /未授权姓名|原图/);
      },
    );
    await t.test("不合法来源、超长输入或错误角色在模型查询前拦截", async () => {
      const before = requests.length;
      assert.equal(
        (await postChat(payload, "http://elsewhere.invalid")).status,
        403,
      );
      assert.equal((await postChat(null)).status, 400);
      assert.equal(
        (await postChat({ ...payload, messages: [...messages, messages[0]] }))
          .status,
        400,
      );
      assert.equal(
        (
          await postChat({
            ...payload,
            messages: [
              messages[0],
              { role: "user", content: "练".repeat(4001) },
            ],
          })
        ).status,
        400,
      );
      assert.equal(
        (await postChat({ ...payload, padding: "练".repeat(90000) })).status,
        413,
      );
      assert.equal(requests.length, before);
    });
    await t.test(
      "本轮与历史中的急症和急性伤均先分流，模型列表也不请求",
      async () => {
        const before = requests.length;
        for (const [question, expected] of [
          ["胸口痛还能练吗？", "urgent"],
          ["气短", "urgent"],
          ["喘不上来气", "urgent"],
          ["I'm having chest pain. Can I continue?", "urgent"],
          ["刚才晕厥了", "urgent"],
          ["有新痛", "injury"],
          ["踝部肿胀", "injury"],
          ["脚踝肿了", "injury"],
          ["I felt a sharp pain during the set", "injury"],
          ["突然出现锐痛", "injury"],
        ]) {
          for (const i of [1, 3]) {
            const res = await postChat({
              ...payload,
              messages: messages.map((m, index) =>
                index === i ? { ...m, content: question } : m,
              ),
            });
            assert.equal(res.status, 422);
            assert.equal((await res.json()).intent, expected);
          }
          const intentResponse = await fetch(url + "/api/coach/intent", {
            method: "POST",
            headers: { origin: url, "Content-Type": "application/json" },
            body: JSON.stringify({ model: payload.model, question }),
          });
          assert.deepEqual(await intentResponse.json(), { intent: expected });
        }
        assert.equal(requests.length, before);
      },
    );
    await t.test("未安装或远端模型不接收对话，本机空回复触发降级", async () => {
      const before = requests.length;
      assert.equal(
        (await postChat({ ...payload, model: "uninstalled" })).status,
        422,
      );
      remote = true;
      assert.equal((await postChat()).status, 422);
      assert.ok(!requests.slice(before).includes("/api/chat"));
      remote = false;
      reply = " ";
      assert.equal((await postChat()).status, 503);
      upstreamError = true;
      const failed = await postChat();
      assert.equal(failed.status, 503);
      assert.deepEqual(await failed.json(), {
        error: "本机模型未就绪，使用离线问答",
      });
      assert.doesNotMatch(logs.join(""), /模拟上游内部诊断内容|那下一组呢/);
    });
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
