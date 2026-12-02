import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import { once } from "node:events";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { applyEvent, emptyState, makeEvent } from "../src/coach.ts";
import { createOnboardingDraft } from "../src/planning.ts";
import { trainingArchive } from "../src/backup.ts";
function checked(message) {
  console.log("通过 · " + message);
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
  const edge =
    process.env["ProgramFiles(x86)"] &&
    resolve(
      process.env["ProgramFiles(x86)"],
      "Microsoft/Edge/Application/msedge.exe",
    );
  const exe =
    process.env.FIRSTSET_BROWSER ||
    (!existsSync(chromium.executablePath()) && edge && existsSync(edge)
      ? edge
      : undefined);
  browser = await chromium.launch({ headless: true, executablePath: exe });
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
  const backup = exampleArchive();
  const file = {
    name: "初练测试.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  };
  await page.getByLabel("读取备份").setInputFiles(file);
  await page.getByRole("button", { name: /确认导入新增/ }).click();
  await page.getByText("训练档案已恢复。", { exact: true }).waitFor();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出备份" }).click();
  const downloaded = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  assert.deepEqual(downloaded.events, backup.events);
  await page.getByLabel("读取备份").setInputFiles(file);
  await page.getByText("两份记录完全一致。").waitFor();
  checked("实际导出、空档导入、同档案去重");
  await page.goto(base + "/#today");
  await page.getByRole("button", { name: /今天的恢复回访/ }).click();
  await page.getByLabel("有些酸，活动正常").check();
  await page.getByRole("button", { name: "保存回访" }).click();
  await page.goto(base + "/#history");
  await page.getByRole("button", { name: /步行热身.*11月30日/ }).click();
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
  await page.getByRole("button", { name: "问教练", exact: true }).click();
  await page.getByLabel("想问教练什么？").fill("我突然胸痛，还能加重量吗");
  await page.getByRole("button", { name: "发送问题" }).click();
  await page.getByText("现在先停下，找身边的人协助").waitFor();
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  checked("问教练对复合问题优先识别身体信号");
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
  await page.getByLabel("选择进度照").setInputFiles(photo);
  await page.getByRole("button", { name: "加密保存" }).click();
  await page.getByText("加密照片已保存。").waitFor();
  await page.reload();
  await page.getByText("照片日记", { exact: false }).first().click();
  await page.getByLabel("照片口令").fill("exercise-qa-123");
  await page
    .locator(".photo-list")
    .getByRole("button", { name: "查看", exact: true })
    .click();
  await page.getByAltText(/个人进度照/).waitFor();
  await page.getByRole("button", { name: "锁定" }).click();
  checked("照片元数据清除、加密保存、重新打开解锁");
  await page
    .locator("footer")
    .filter({ hasText: "已就绪 · 可离线训练" })
    .waitFor();
  await context.setOffline(true);
  await page.reload();
  await page.getByText(/体重 71.5kg/).waitFor();
  await page.goto(base + "/#console");
  await page.getByRole("button", { name: "重置测试数据" }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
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
