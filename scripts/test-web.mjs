import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, readdir, mkdir, stat } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { once } from "node:events";
import { launchTestBrowser } from "./test-browser.mjs";
import { applyEvent, emptyState, makeEvent } from "../src/coach.ts";
import { createOnboardingDraft } from "../src/planning.ts";
import { trainingArchive } from "../src/backup.ts";
function checked(message) {
  console.log("通过 · " + message);
}

async function verifyOfflineBuild(page) {
  const root = resolve("dist");
  const files = await readdir(root, { recursive: true, withFileTypes: true });
  const published = files.filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
    .filter((path) => path !== "sw.js")
    .map((path) => "/" + path).sort();
  const stored = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith("firstset-offline-"));
    if (names.length !== 1) throw Error("独立浏览器档案应只有当前版本的离线缓存");
    return (await (await caches.open(names[0])).keys())
      .map((request) => decodeURIComponent(new URL(request.url).pathname)).sort();
  });
  assert.deepEqual(stored, published, "已安装的缓存应包含每个发布文件，包括分包及离线识别资源");
  const entry = await page.locator('script[type="module"][src]').getAttribute("src");
  const { size } = await stat(join(root, entry));
  assert.ok(size < 500_000, "主入口需要小于 500 kB");
  checked(`主入口 ${(size / 1000).toFixed(2)} kB，实际离线缓存与全部 ${published.length} 个发布资源逐项一致`);
}
async function verifyNavigation(page) {
  const names = ["今日", "计划", "画像", "知识"];
  for (const [width, label] of [
    [1280, "主导航"],
    [320, "移动导航"],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    const nav = page.getByRole("navigation", { name: label, exact: true });
    await nav.waitFor();
    assert.deepEqual(await nav.getByRole("button").allInnerTexts(), names);
    if (width === 320) {
      for (const name of names) {
        const box = await nav
          .getByRole("button", { name, exact: true })
          .boundingBox();
        assert(
          box && box.width >= 44 && box.height >= 44,
          name + "触控区小于 44px",
        );
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
}
function exampleArchive() {
  const day = "2026-11-30",
    events = [];
  let state = emptyState();
  const send = (cmd) => {
    const e = makeEvent(
      cmd,
      "example-" + (events.length + 1),
      new Date(day + "T12:00:00"),
    );
    state = applyEvent(state, e);
    events.push(e);
  };
  const draft = {
    ...createOnboardingDraft(day),
    age: 32,
    adult: true,
    name: "虚构练习者",
    weightKg: 70,
    health: "ready",
    limitationsStatus: "none",
    experience: "new",
    machineExperience: "new",
    goal: "能独立找到训练位置",
    goalStatus: "stated",
    goalFocus: "familiarize",
    walkFirstVisit: true,
    minutes: 20,
    startDate: day,
    planMode: "cycle",
    weeks: 2,
    frequency: 1,
    days: [1],
  };
  send({ type: "confirmScheme", draft, expectedDraftRevision: null });
  send({
    type: "confirmPlan",
    draft: {
      ...state.onboarding,
      siteReadiness: { walk: "ready" },
      sessionChoices: { [day]: "walk" },
      sessionReadiness: { [day]: { equipmentId: "walk", status: "ready" } },
    },
    expectedDraftRevision: state.onboardingRevision,
  });
  send({
    type: "start",
    day,
    sessionId: "practice",
    expectedPlanId: state.plan.id,
    healthReconfirmed: true,
  });
  send({ type: "completeWalkWarmup", sessionId: "practice", minutes: 15 });
  send({ type: "finish", sessionId: "practice" });
  return trainingArchive(events);
}
function pdf() {
  const stream =
    "BT /F1 15 Tf 50 740 Td (Weight 71.5 kg) Tj 0 -25 Td (Waist 81 cm) Tj 0 -25 Td (PBF 21.5 %) Tj 0 -25 Td (2026-11-29) Tj ET";
  const obj = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let result = "%PDF-1.4\n",
    offsets = [0];
  for (let i = 0; i < obj.length; i++) {
    offsets.push(result.length);
    result += i + 1 + " 0 obj\n" + obj[i] + "\nendobj\n";
  }
  const xref = result.length;
  result +=
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer << /Size 6 /Root 1 0 R >>\nstartxref\n" +
    xref +
    "\n%%EOF";
  return Buffer.from(result);
}

// Exercise the browser's real cross-origin POST, including its CORS preflight.
async function verifyCloudCoach(browser, base) {
  const calls = [];
  const key = "novisfit-browser-fixture-only";
  const model = "novisfit-coach-fixture";
  const mock = createHttpServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", base);
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    if (req.url !== "/v1/chat/completions" || req.method !== "POST") { res.writeHead(404).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    calls.push({ body, authorized: req.headers.authorization === "Bearer " + key });
    if (calls.length === 3) { res.writeHead(429).end(); return; }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "模拟私教回复 " + calls.length } }] }));
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.clock.setFixedTime(new Date("2026-12-01T12:00:00"));
    await page.goto(base + "/#console");
    await page.getByLabel("读取备份").setInputFiles({
      name: "测试训练.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(exampleArchive())),
    });
    await page.getByRole("button", { name: /确认导入新增/ }).click();
    await page.getByText("训练档案已恢复。", { exact: true }).waitFor();
    const mode = page.getByLabel("教练模式");
    const save = page.getByRole("button", { name: "保存配置" });
    const keyField = page.getByLabel("API Key", { exact: true });
    const consent = page.getByLabel(/我同意将/);
    const persist = page.getByLabel("在本机持久保存密钥");
    const stored = () => page.evaluate(key => [sessionStorage, localStorage].map(store =>
      Object.values(store).some(value => value.includes(key))), key);
    assert.equal(await mode.inputValue(), "offline");
    await mode.selectOption("cloud");
    await page.getByRole("combobox", { name: /云端服务/ }).selectOption("custom");
    await page.getByLabel("Base URL").fill("http://127.0.0.1:" + mock.address().port + "/v1");
    await page.getByLabel("模型名", { exact: true }).fill(model);
    await keyField.fill(key);
    assert.equal(await keyField.getAttribute("type"), "password");
    assert.equal(await consent.isChecked(), false);
    await save.click();
    await page.getByRole("alert").filter({ hasText: /授权/ }).waitFor();
    assert.deepEqual(await stored(), [false, false]);
    await page.getByText("预览将发送的脱敏画像摘要", { exact: true }).click();
    const summary = await page.locator(".llm-preview pre").innerText();
    assert.match(summary, /场馆适应期/);
    assert.match(summary, /步行热身 15 分钟/);
    assert.doesNotMatch(summary, /虚构练习者|example-1/);
    await consent.check();
    await save.click();
    assert.deepEqual(await stored(), [true, false]);
    assert.equal(calls.length, 0);

    await page.goto(base + "/#knowledge");
    await page.getByRole("main").getByRole("button", { name: "问教练", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("云端 AI · " + model, { exact: true }).waitFor();
    async function ask(question) {
      await dialog.getByLabel("想问教练什么？").fill(question);
      await dialog.getByRole("button", { name: "发送问题" }).click();
    }
    const first = "这周哪些动作练得少？";
    const follow = "那下次先做哪一个？";
    await ask(first);
    await dialog.getByText("模拟私教回复 1", { exact: true }).waitFor();
    await ask(follow);
    await dialog.getByText("模拟私教回复 2", { exact: true }).waitFor();
    assert.equal(calls.length, 2);
    assert.ok(calls.every(call => call.authorized && call.body.model === model));
    for (const { body } of calls) {
      assert.equal(body.messages[0].role, "system");
      assert.ok(body.messages[0].content.endsWith(summary), "请求必须包含与界面逐字一致的脱敏摘要");
      assert.ok(!JSON.stringify(body).includes(key));
      assert.doesNotMatch(JSON.stringify(body), /虚构练习者/);
    }
    assert.deepEqual(calls[1].body.messages.slice(1), [
      { role: "user", content: first }, { role: "assistant", content: "模拟私教回复 1" }, { role: "user", content: follow },
    ]);
    await ask("我突然胸痛、气短，还能再练吗？");
    await dialog.getByRole("heading", { name: "现在先停下，找身边的人协助" }).waitFor();
    await ask("那我还能继续练吗？");
    await dialog.getByRole("heading", { name: "现在先停下，找身边的人协助" }).nth(1).waitFor();
    await ask("我刚扭伤，脚踝肿胀了");
    await dialog.getByRole("heading", { name: "先停止引起疼痛的动作" }).waitFor();
    assert.equal(calls.length, 2);
    await ask("一周的训练怎么安排？");
    await dialog.getByText(/HTTP 429/).waitFor();
    await dialog.getByText("离线知识与训练规则", { exact: true }).waitFor();
    assert.equal(calls[2].body.messages.length, 2, "安全分流后不再外发此前的对话");
    await context.setOffline(true);
    await ask("我目前处于哪个阶段？");
    await dialog.getByRole("heading", { name: "第 1 阶段 · 场馆适应期" }).waitFor();
    await dialog.getByText("当前设备离线", { exact: true }).waitFor();
    assert.equal(calls.length, 3);
    await context.setOffline(false);
    await dialog.getByRole("button", { name: "新对话 / 清空" }).click();
    assert.equal(await dialog.locator(".coach-messages section").count(), 0);
    await dialog.getByRole("button", { name: "前往设置" }).click();
    await page.getByRole("button", { name: "清空密钥" }).click();
    assert.deepEqual(await stored(), [false, false]);
    assert.equal(await consent.isChecked(), false);
    await keyField.fill(key);
    await consent.check();
    await persist.check();
    await save.click();
    assert.deepEqual(await stored(), [false, true]);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "导出备份" }).click();
    const backup = await readFile(await (await download).path(), "utf8");
    assert.ok(!backup.includes(key) && !backup.includes(model));
    const reset = page.getByRole("button", { name: "重置测试数据" });
    await reset.click();
    await page.getByRole("button", { name: "确认重置并重新建档" }).click();
    await page.getByRole("heading", { name: "先了解你的身体状况" }).waitFor();
    assert.deepEqual(await stored(), [false, false]);
    await page.goto(base + "/#console");
    assert.equal(await mode.inputValue(), "offline");
    assert.deepEqual(errors, []);
    checked("云端同意与预览、跨源多轮请求、急症及新伤零请求、429 回退、备份和重置密钥");
  } finally {
    await context.close();
    await new Promise(resolve => mock.close(resolve));
  }
}
const socket = createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
await new Promise((r) => socket.close(r));
const base = "http://127.0.0.1:" + port;
const server = spawn(process.execPath, ["scripts/serve.mjs"], {
  env: { ...process.env, FIRSTSET_PORT: String(port) },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser, page;
try {
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("本机服务启动失败");
    }),
  ]);
  browser = await launchTestBrowser();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: "zh-CN",
    timezoneId: "Asia/Singapore",
  });
  page = await context.newPage();
  await page.clock.setFixedTime(new Date("2026-12-01T12:00:00+08:00"));
  page.setDefaultTimeout(15000);
  const errors = [],
    foreign = [];
  page.on("pageerror", (e) => errors.push(e.message));
  context.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base + "/"))
      foreign.push(r.url());
  });
  await page.goto(base + "/#console");
  await page.getByRole("heading", { name: "设置", level: 1 }).waitFor();
  assert.equal(await page.title(), "NovisFit · AI 健身私教");
  const restStyle = page.getByRole("combobox", { name: "休息陪伴风格" });
  assert.equal(await restStyle.inputValue(), "encouraging");
  await restStyle.selectOption("silent");
  await page.reload();
  assert.equal(await restStyle.inputValue(), "silent");
  const backup = exampleArchive();
  const file = {
    name: "初练测试.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...backup, format: "chulian.training" })),
  };
  await page.getByLabel("读取备份").setInputFiles(file);
  await page.getByRole("button", { name: /确认导入新增/ }).click();
  await page.getByText("训练档案已恢复。", { exact: true }).waitFor();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出备份" }).click();
  const exported = await download;
  assert.match(exported.suggestedFilename(), /novisfit/i);
  const downloaded = JSON.parse(await readFile(await exported.path(), "utf8"));
  assert.deepEqual(downloaded.events, backup.events);
  await page.getByLabel("读取备份").setInputFiles(file);
  await page.getByText("两份记录完全一致。").waitFor();
  checked("实际导出、空档导入、同档案去重");
  const calendar = page.getByRole("region", { name: "日历导出" });
  await calendar.getByText("加入我的日历").click();
  const calendarDownload = page.waitForEvent("download");
  await calendar.getByRole("button", { name: "下载日历提醒" }).click();
  const ics = await calendarDownload;
  assert.equal(ics.suggestedFilename(), "NovisFit-训练安排.ics");
  assert.match(await readFile(await ics.path(), "utf8"), /SUMMARY:NovisFit/);
  await page.route("**/api/coach/models", (route) =>
    route.fulfill({ json: { models: ["test:local"] } }),
  );
  await page.getByLabel("教练模式").selectOption("ollama");
  await page.getByRole("button", { name: "检查本机模型" }).click();
  await page.getByLabel("本机模型名称").selectOption("test:local");
  await page.getByRole("button", { name: "保存配置" }).click();
  await verifyNavigation(page);
  const nav = page.getByRole("navigation", { name: "移动导航" });
  const activeTab = nav.locator('[aria-current="page"]');
  await nav.getByRole("button", { name: "计划", exact: true }).click();
  await activeTab.filter({ hasText: "计划" }).waitFor();
  const growth = page.getByRole("region", { name: "四阶段成长路线" });
  const stages = growth.getByRole("list", { name: "四个训练阶段" });
  assert.equal(await stages.getByRole("listitem").count(), 4);
  const reached = await stages.locator('[aria-current="step"]').innerText();
  assert.match(reached, /场馆适应期/);
  await growth.getByRole("heading", { name: "下周短板补齐建议" }).waitFor();
  await page.setViewportSize({ width: 320, height: 844 });
  assert.equal(await growth.evaluate((card) => card.scrollWidth > card.clientWidth), false);
  await growth.getByRole("button", { name: /查看.+要点/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "关闭", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await nav.getByRole("button", { name: "今日", exact: true }).click();
  await activeTab.filter({ hasText: "今日" }).waitFor();
  await page.getByRole("button", { name: /今天的恢复回访/ }).click();
  await page.getByLabel("有些酸，活动正常").check();
  await page.getByRole("button", { name: "保存回访" }).click();
  await nav.getByRole("button", { name: "画像", exact: true }).click();
  const dimensions = page.getByRole("region", { name: "NovisFit 三维画像" });
  assert.equal(await stages.locator('[aria-current="step"]').innerText(), reached);
  await dimensions.getByRole("heading", { name: "五维能力图谱" }).waitFor();
  const cardioAxis = dimensions.getByRole("listitem").filter({ hasText: "有氧耐力" });
  assert.match(await cardioAxis.innerText(), /1 天.*15 分钟/);
  assert.equal(await dimensions.getByText("待建立基线", { exact: true }).count(), 4);
  await page.getByRole("button", { name: "训练记录", exact: true }).click();
  const practice = page.getByRole("button", { name: /步行热身.*11月30日/ });
  await practice.waitFor();
  await nav.getByRole("button", { name: "知识", exact: true }).click();
  await activeTab.filter({ hasText: "知识" }).waitFor();
  await page.goto(base + "/#history");
  await activeTab.filter({ hasText: "画像" }).waitFor();
  await practice.click();
  checked("桌面和手机四项导航、320px 下的触控区、画像记录入口和原有书签");
  await page.getByText("估算这段步行的额外消耗").click();
  await page.getByLabel("平路速度").selectOption({ label: "约 4.0 km/h" });
  await page.getByText(/15 分钟约额外消耗 37 千卡/).waitFor();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "更正回访" })
    .click();
  await page.getByLabel("新发刺痛或影响活动").check();
  await page.getByRole("button", { name: "保存回访" }).click();
  checked("隔日回访、更正、按真实分钟和输入速度估算能耗");
  await nav.getByRole("button", { name: "知识", exact: true }).click();
  await page
    .getByRole("main")
    .getByRole("button", { name: "问教练", exact: true })
    .click();
  const modelRequests = [];
  const growthQuestion = "我目前处于哪个阶段，什么时候能升级？";
  for (const question of [growthQuestion, "下周先补哪个薄弱维度？", "按我的体态关注点，动作怎么自检？", "熬夜、疲劳或临时有事怎么调？"]) {
    await page.getByRole("dialog").getByRole("button", { name: question, exact: true }).waitFor();
  }
  await page.route("**/api/coach/chat", (route) => {
    const body = route.request().postDataJSON();
    modelRequests.push(body);
    return route.fulfill({ json: { reply: "本机私教回复 " + modelRequests.length } });
  });
  const question = "现场两台器械怎么选？";
  await page.getByRole("button", { name: question, exact: true }).click();
  await page.getByText("本机私教回复 1", { exact: true }).waitFor();
  await page.getByLabel("想问教练什么？").fill(growthQuestion);
  await page.getByRole("button", { name: "发送问题" }).click();
  await page.getByText("本机私教回复 2", { exact: true }).waitFor();
  await page.getByLabel("想问教练什么？").fill("我突然胸痛，还能加重量吗");
  await page.getByRole("button", { name: "发送问题" }).click();
  await page.getByText("现在先停下，找身边的人协助").waitFor();
  assert.deepEqual(modelRequests.map(body => [body.model, body.messages.at(-1).content]),
    [question, growthQuestion].map(q => ["test:local", q]));
  assert.equal(modelRequests[1].messages[2].content, "本机私教回复 1");
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  checked("设置中选择的模拟本机模型在知识页生效；胸痛问题直接使用安全规则");
  await page.goto(base + "/#profile");
  await page.getByRole("button", { name: "从体测报告填入" }).click();
  await page
    .getByLabel("选择报告文件")
    .setInputFiles({
      name: "虚构体测.pdf",
      mimeType: "application/pdf",
      buffer: pdf(),
    });
  await page.getByText("PDF 文本 · 第 1 页", { exact: false }).waitFor();
  assert.equal(
    await page.getByLabel("报告体重", { exact: true }).inputValue(),
    "71.5",
  );
  assert.equal(
    await page.getByLabel("报告测量日期").inputValue(),
    "2026-11-29",
  );
  await page.getByRole("button", { name: "确认使用这些数值" }).click();
  await page.getByText(/体重 71.5kg/).waitFor();
  checked("PDF 本机提取、单位核对、确认后写入");
  const img = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1100;
    c.height = 420;
    const g = c.getContext("2d");
    g.fillStyle = "white";
    g.fillRect(0, 0, 1100, 420);
    g.fillStyle = "black";
    g.font = "44px Microsoft YaHei, sans-serif";
    ["体重 72 kg", "腰围 84 cm", "体脂率 23 %", "2026-11-30"].forEach((s, i) =>
      g.fillText(s, 50, 80 + 85 * i),
    );
    return c.toDataURL("image/png").split(",")[1];
  });
  const photo = {
    name: "虚构体测.png",
    mimeType: "image/png",
    buffer: Buffer.from(img, "base64"),
  };
  await page.getByRole("button", { name: "从体测报告填入" }).click();
  await page.getByLabel("选择报告文件").setInputFiles(photo);
  await page
    .getByRole("button", { name: "确认使用这些数值" })
    .waitFor({ timeout: 65000 });
  assert.equal(
    await page.getByLabel("报告体重", { exact: true }).inputValue(),
    "72",
  );
  await page.getByRole("button", { name: "关闭报告" }).click();
  checked("实际中文图片通过随包离线 OCR 提取体重");
  await page.getByText("照片日记", { exact: false }).first().click();
  await page.getByLabel("照片口令").fill("exercise-qa-123");
  const bands = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 200;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "red";
    ctx.fillRect(0, 0, 120, 50);
    ctx.fillStyle = "blue";
    ctx.fillRect(0, 50, 120, 150);
    return canvas.toDataURL().split(",")[1];
  });
  await page.getByLabel("选择进度照").setInputFiles({
    name: "模拟裁剪.png", mimeType: "image/png", buffer: Buffer.from(bands, "base64"),
  });
  const cropSlider = page.getByLabel("裁去照片顶部的比例");
  await cropSlider.press("Home");
  for (let i = 0; i < 25; i++) await cropSlider.press("ArrowRight");
  await page.getByAltText("加密保存前的照片预览").waitFor();
  await page.getByRole("button", { name: "加密保存" }).click();
  await page.getByText("加密照片已保存。").waitFor();
  await page.reload();
  await page.getByText("照片日记", { exact: false }).first().click();
  await page.getByLabel("照片口令").fill("exercise-qa-123");
  await page
    .locator(".photo-list")
    .getByRole("button", { name: "查看", exact: true })
    .click();
  const cropped = await page.getByAltText(/个人进度照/).evaluate(async (img) => {
    await img.decode();
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(img, 0, 0);
    return { size: [img.naturalWidth, img.naturalHeight], pixel: [...ctx.getImageData(5, 5, 1, 1).data] };
  });
  assert.deepEqual(cropped.size, [120, 150]);
  assert(cropped.pixel[0] < 10 && cropped.pixel[2] > 245);
  await page.getByRole("button", { name: "锁定" }).click();
  checked("裁去顶部后加密保存，重新解锁的照片尺寸与像素均符合裁剪预览");
  await page
    .locator("footer")
    .filter({ hasText: "已就绪 · 可离线训练" })
    .waitFor();
  await verifyOfflineBuild(page);
  await context.setOffline(true);
  await page.reload();
  await page.getByText(/体重 71.5kg/).waitFor();
  await growth.getByText("暂缓升级", { exact: true }).waitFor();
  await page
    .getByRole("banner")
    .getByRole("button", { name: "设置", exact: true })
    .click();
  await page.getByRole("heading", { name: "设置", level: 1 }).waitFor();
  await page
    .getByRole("region", { name: "离线状态" })
    .getByText("已就绪 · 可离线训练")
    .waitFor();
  await page.getByRole("button", { name: "重置测试数据" }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  assert.equal(await restStyle.inputValue(), "silent");
  await page.getByRole("button", { name: "重置测试数据" }).click();
  await page.getByRole("button", { name: "确认重置并重新建档" }).click();
  await page.getByRole("heading", { name: "先了解你的身体状况" }).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(foreign, []);
  checked("离线冷刷新、重置与回到建档，整个流程零对外请求和页面错误");
  await page.getByRole("banner").getByRole("button", { name: "设置", exact: true }).click();
  assert.equal(await restStyle.inputValue(), "encouraging");
  checked("休息陪伴风格跨刷新保留，确认重置后恢复温和鼓励");
  await verifyCloudCoach(browser, base);
} catch (error) {
  if (page) {
    await mkdir("test-results", { recursive: true });
    await page
      .screenshot({ path: "test-results/delivery-failure.png" })
      .catch(() => {});
    console.error(
      (
        await page
          .locator("body")
          .innerText()
          .catch(() => "")
      ).slice(-2500),
    );
  }
  throw error;
} finally {
  await browser?.close();
  server.kill();
}
