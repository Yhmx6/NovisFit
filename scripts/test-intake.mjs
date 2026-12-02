import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { preview } from "vite";

// 运行前先 npm run build。所有档案均在新建的无痕上下文中；固定日期用于验证跨周期与回访。
const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");
assert(
  existsSync(join(project, "dist", "index.html")),
  "请先运行 npm run build",
);
const artifactDir = process.env.FIRSTSET_TEST_SCREENSHOTS;
if (artifactDir) await mkdir(artifactDir, { recursive: true });
const edge =
  process.env["ProgramFiles(x86)"] &&
  join(
    process.env["ProgramFiles(x86)"],
    "Microsoft",
    "Edge",
    "Application",
    "msedge.exe",
  );
const executable =
  process.env.FIRSTSET_BROWSER ||
  (!existsSync(chromium.executablePath()) && edge && existsSync(edge)
    ? edge
    : undefined);
const app = await preview({
  root: project,
  preview: { host: "127.0.0.1", port: 0 },
  logLevel: "silent",
});
const base = "http://127.0.0.1:" + app.httpServer.address().port;
let browser, active;
const errors = [];
async function capture(page, name, fullPage = false) {
  if (artifactDir)
    await page.screenshot({ path: join(artifactDir, name), fullPage });
}
async function storeRows(page) {
  return page.evaluate(async () => {
    const db = await new Promise((yes, no) => {
      const r = indexedDB.open("private-gym-coach");
      r.onsuccess = () => yes(r.result);
      r.onerror = () => no(r.error);
    });
    try {
      return await new Promise((yes, no) => {
        const r = db.transaction("events").objectStore("events").getAll();
        r.onsuccess = () => yes(r.result);
        r.onerror = () => no(r.error);
      });
    } finally {
      db.close();
    }
  });
}
async function fresh(width = 375, allowWorker = false) {
  const ctx = await browser.newContext({
    viewport: { width, height: 812 },
    locale: "zh-CN",
    timezoneId: "Asia/Singapore",
    serviceWorkers: allowWorker ? "allow" : "block",
  });
  const p = await ctx.newPage();
  activate(p);
  await p.clock.setFixedTime(new Date("2026-12-01T12:00:00+08:00"));
  await p.goto(base + "/#intake");
  return p;
}
function activate(p) {
  active = p;
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => errors.push(e.message));
}
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function heading(p, name) {
  await p.getByRole("heading", { name, exact: true }).waitFor();
}
async function fillBody(p, health = "ready", opt = {}) {
  await heading(p, "先了解你的身体状况");
  const group = p.getByRole("group", { name: "基本身体资料" });
  for (const label of ["年龄（岁）", "性别", "身高（厘米）", "体重（公斤）"])
    assert(
      await group
        .getByRole(label === "性别" ? "combobox" : "spinbutton", {
          name: label,
          exact: true,
        })
        .isVisible(),
      label + " " + (await group.ariaSnapshot()),
    );
  assert.equal(await group.getByLabel("年龄（岁）").inputValue(), "");
  assert.equal(await group.getByLabel("性别").inputValue(), "unspecified");
  await group.getByLabel("年龄（岁）").fill("29");
  await group.getByLabel("身高（厘米）").fill("169");
  await group.getByLabel("体重（公斤）").fill("69");
  await p.getByLabel("今天的身体状态").selectOption(health);
  await p
    .getByRole("combobox", { name: "是否有活动限制或专业建议", exact: true })
    .selectOption(health === "ready" ? "none" : "yes");
  if (opt.dimensions) {
    await p.getByText("体型自评与体态关注点（选填）", { exact: true }).click();
    const body = p.getByLabel("你觉得自己的体型如何？");
    await body.selectOption("overweight");
    const posture = p.getByRole("group", { name: /你希望练习时多留意/ });
    const shoulder = button(posture, "肩膀容易向前扣");
    const knee = button(posture, "屈膝时膝盖容易向内靠");
    const none = button(posture, "暂无关注点");
    const unsure = button(posture, "还不确定");
    await shoulder.click();
    await knee.click();
    assert.equal(await posture.locator('[aria-pressed="true"]').count(), 2);
    await none.click();
    assert.equal(await posture.locator('[aria-pressed="true"]').count(), 1);
    await unsure.click();
    assert.equal(await none.getAttribute("aria-pressed"), "false");
    await shoulder.click();
    assert.equal(await unsure.getAttribute("aria-pressed"), "false");
    await p.getByText("补充称呼、睡眠或训练顾虑（选填）", { exact: true }).click();
    await p.getByLabel("近期睡眠质量").selectOption("fair");
    await p.getByText("正面 / 侧面全身照记录（选填）", { exact: true }).click();
    await button(p, "打开照片日记").click();
    const diary = p.getByRole("dialog", { name: "记录正面或侧面全身照" });
    assert(await diary.getByLabel("选择进度照").isVisible());
    await button(diary, "关闭").click();
    assert.equal(await body.inputValue(), "overweight");
    assert.equal(await shoulder.getAttribute("aria-pressed"), "true");
    assert.equal(await p.getByLabel("近期睡眠质量").inputValue(), "fair");
  }
  if (opt.report) {
    await p
      .getByText("从已有体测报告补充数据（选填）", { exact: true })
      .click();
    await button(p, "从体测报告填入").click();
    await p.getByLabel("报告文字").fill("2026-12-01\n腰围 80 cm\n体脂率 23%");
    await button(p, "提取数值").click();
    await p.getByLabel("报告测量日期").fill("2026-12-01");
    await button(p, "确认使用这些数值").click();
    await button(p, "从体测报告填入").waitFor();
    assert.equal(await group.getByLabel("体重（公斤）").inputValue(), "69");
  }
  await button(p, "下一步 · 填写目标与时间").click();
  await heading(p, "你想练什么，什么时候有空？");
}
async function schedule(
  p,
  {
    goal = "提高力量",
    single = true,
    minutes = 20,
    walkOnly = false,
    statement = "",
    preference = "",
    weeks = 2,
  } = {},
) {
  await button(p, goal).click();
  if (statement) await p.getByLabel("我的训练目标").fill(statement);
  if (preference) {
    await p.getByRole("group", { name: "偏好的训练形式" })
      .locator(`input[type="radio"][value="${preference}"]`).check();
  }
  await p.getByLabel("先安排多久").selectOption(single ? "single" : "cycle");
  await p.getByLabel("这次最多有多少时间（分钟）").fill(String(minutes));
  if (walkOnly) await p.getByLabel("第一堂只想在平地走走，熟悉场地").check();
  if (!single) {
    await p.getByLabel("周期长度（周）").fill(String(weeks));
    await p.getByLabel("每周训练几天").selectOption("3");
    for (const day of ["周二", "周四", "周六"]) await button(p, day).click();
  }
  await button(p, "查看训练方案").click();
  await heading(p, "看看这份训练方案");
  assert.equal(await p.locator(".equipment-fields").count(), 0);
  const mix = p
    .locator(".scheme-facts > div")
    .filter({ has: p.getByText("拟定课型", { exact: true }) })
    .locator("dd");
  assert(await mix.isVisible(), "方案确认前可见各课型的拟定堂数");
  assert.match(await mix.innerText(), /\d/);
  if (statement) {
    const summary = p.getByRole("region", { name: "训练方案摘要" });
    assert.equal(await summary.locator(".scheme-goal h3").innerText(), goal);
    assert(
      (await summary.locator(".scheme-statement").innerText()).includes(
        statement,
      ),
    );
    assert((await summary.innerText()).includes("有氧为主"));
    if (weeks === 4 && preference === "cardio") {
      const counts = await mix.innerText();
      assert.match(counts, /有氧\s*7\s*堂/);
      assert.match(counts, /力量\s*5\s*堂/);
      assert.match(counts, /按堂数计算，有氧占 58%/);
      await capture(p, "intake-scheme-target-375.png", true);
    }
  }
  await button(p, "确认这份训练方案").click();
}
async function inspectVisual(locator, kind) {
  const element = locator.locator('img[data-visual-kind="' + kind + '"]');
  await element.waitFor();
  await element.evaluate((node) => node.decode());
  const url = await element.getAttribute("src");
  assert(url.endsWith(kind === "diagram" ? ".svg" : ".webp"), url);
}
async function checkMobileComparison(page) {
  const cards = page.locator(".machine-compare-row");
  assert.equal(await cards.count(), 2);
  assert(
    await cards.first().getByText("建议先看", { exact: true }).isVisible(),
  );
  assert.equal(await cards.locator('[aria-pressed="true"]').count(), 0);
  assert.deepEqual(await cards.locator(".machine-difficulty b").allInnerTexts(), [
    "⭐ 极易上手", "⭐⭐ 进阶可控",
  ]);
  for (const card of await cards.all()) {
    assert((await card.locator(".machine-difficulty span").innerText()).trim());
    assert((await card.locator(".machine-target").innerText()).trim());
    assert((await card.locator(".machine-purpose").innerText()).trim());
    assert((await card.locator(".machine-compare-clue").innerText()).trim());
    const box = await card.boundingBox();
    assert(
      box.y + box.height <= page.viewportSize().height - 50,
      "手机首屏可完整对比两台机器",
    );
    const image = card.locator(".machine-thumbnail img");
    const width = (await image.boundingBox()).width;
    assert(width >= 95 && width <= 109, "手机比对图片宽度为 96–108 像素");
    await image.evaluate((el) => el.decode());
  }
}
async function verifyPlanAndEquipment() {
  const p = await fresh();
  await heading(p, "先了解你的身体状况");
  await capture(p, "intake-baseline-375.png");
  await fillBody(p, "ready", { report: true, dimensions: true });
  await schedule(p, { single: false });
  await heading(p, "到馆后，核对第一堂课");
  assert.equal(await p.locator(".machine-compare-row").count(), 2);
  assert.equal(await p.locator(".equipment-recognition").count(), 0);
  await checkMobileComparison(p);
  await capture(p, "intake-site-375.png", true);
  const zoom = button(p, "放大配重式坐姿推胸机图片");
  const chestRow = p.getByRole("article", {
    name: "配重式坐姿推胸机",
    exact: true,
  });
  await inspectVisual(chestRow, "diagram");
  await button(chestRow, "看配重式坐姿推胸机实拍").click();
  await inspectVisual(chestRow, "photo");
  assert.equal(
    await chestRow.locator(".machine-pick").getAttribute("aria-pressed"),
    "false",
  );
  await zoom.click();
  const dialog = p.getByRole("dialog", { name: "配重式坐姿推胸机" });
  assert(await dialog.isVisible());
  await inspectVisual(dialog, "photo");
  await button(dialog, "看配重式坐姿推胸机示意图").click();
  await inspectVisual(dialog, "diagram");
  assert((await dialog.locator("figcaption").innerText()).length > 10);
  await capture(p, "intake-equipment-zoom-375.png");
  await p.keyboard.press("Escape");
  assert(await zoom.evaluate((e) => document.activeElement === e));
  await inspectVisual(chestRow, "diagram");
  assert.equal(await p.locator(".equipment-fields input:checked").count(), 0);
  await button(p, "保留已确认方案，稍后到馆").click();
  assert(/#welcome/.test(p.url()), p.url());
  await p.goto(base + "/#intake");
  await heading(p, "到馆后，核对第一堂课");
  await button(p, "本堂选择配重式坐姿夹胸机").click();
  const prescription = p.getByRole("region", { name: "本堂执行处方预览" });
  assert.match(await prescription.innerText(), /坐姿器械夹胸试做 · 1 组 · 每组 1–5 次/);
  assert.equal(await button(p, "确认并查看第一堂课").count(), 0);
  await p.getByLabel("还没到馆，稍后确认").check();
  await p.reload();
  await heading(p, "到馆后，核对第一堂课");
  assert(await p.getByLabel("还没到馆，稍后确认").isChecked());
  await button(p, "重新比较器械").click();
  await button(p, "本堂选择配重式坐姿推胸机").click();
  await p.getByLabel("我找到了这台配重式坐姿推胸机").check();
  assert(!(await p.getByLabel("操作还需核对，先请现场人员演示").isChecked()));
  await p.getByLabel("操作还需核对，先请现场人员演示").check();
  assert.equal(await button(p, "确认并查看第一堂课").count(), 0);
  await p.locator(".equipment-operation input").first().check();
  await button(p, "确认并查看第一堂课").waitFor();
  await button(p, "撤销本堂选择").click();
  assert.equal(await p.locator(".machine-compare-row").count(), 2);
  await button(p, "本堂选择配重式坐姿夹胸机").click();
  assert.equal(await p.locator(".equipment-fields input:checked").count(), 0);
  assert.equal(await button(p, "确认并查看第一堂课").count(), 0);
  await p.getByLabel(/^我找到了这台/).check();
  await p.locator(".equipment-operation input").first().check();
  await button(p, "确认并查看第一堂课").waitFor();
  await p.reload();
  await button(p, "确认并查看第一堂课").waitFor();
  await button(p, "确认并查看第一堂课").click();
  await p.waitForURL("**/#plan");
  const rows = await storeRows(p);
  const commands = rows.map((row) => row.command ?? row);
  assert(
    commands.some(
      (c) =>
        c.type === "recordMeasurement" &&
        c.values.weightKg === null &&
        c.values.waistCm === 80 &&
        c.values.device === "" &&
        c.values.source === "本人粘贴报告",
    ),
  );
  assert(
    commands.some((c) => c.type === "confirmScheme" && !c.draft.siteReadiness),
  );
  const confirm = commands.findLast((c) => c.type === "confirmPlan");
  assert(confirm && Object.keys(confirm.draft.sessionChoices).length === 1);
  const [firstDate] = Object.keys(confirm.draft.sessionChoices);
  assert.equal(confirm.draft.sessionChoices[firstDate], "pec-fly");
  assert.deepEqual(confirm.draft.sessionReadiness[firstDate], {
    equipmentId: "pec-fly",
    status: "ready",
  });
  assert.equal(confirm.draft.weightKg, 69);
  assert.equal(confirm.draft.waistCm, 80);
  assert.equal(confirm.draft.bodyStatus, "overweight");
  assert.deepEqual(confirm.draft.postureConcerns, ["rounded-shoulders"]);
  assert.equal(confirm.draft.sleepQuality, "fair");
  console.log(
    "通过 · 手机首屏并排或相邻对比两台器械、未经核对不放行、选择/恢复/撤回及跨设备切换",
  );
  const articles = p.locator(".plan-date").filter({
    has: p.getByRole("button", { name: /^(选择|核对)这堂课的器材$/ }),
  });
  const pendingArticle = articles.first();
  const pendingDate = await pendingArticle
    .locator("time")
    .getAttribute("datetime");
  const before = await articles.count();
  const originalPlanId = rows.findLast(
    (r) => r.command.type === "confirmPlan",
  ).id;
  await pendingArticle
    .getByRole("button", { name: /^(选择|核对)这堂课的器材$/ })
    .click();
  await heading(p, "核对这堂课的现场条件");
  assert(p.url().includes(pendingDate));
  assert.equal(await p.locator(".machine-compare-row").count(), 2);
  await button(p, "本堂选择配重式坐姿腿屈伸机").click();
  await p.getByLabel(/^我找到了这台/).check();
  assert.equal(await p.locator(".equipment-operation :checked").count(), 0);
  await p.locator(".equipment-operation input").first().check();
  await button(p, "确认并更新这堂课").waitFor();
  await button(p, "稍后再确认").click();
  await p.waitForURL("**/#plan");
  assert.equal(await articles.count(), before);
  const staleSite = await p.context().newPage();
  activate(staleSite);
  await staleSite.goto(base + "/#intake/" + pendingDate);
  await heading(staleSite, "核对这堂课的现场条件");
  await pendingArticle
    .getByRole("button", { name: /^(选择|核对)这堂课的器材$/ })
    .click();
  await heading(p, "核对这堂课的现场条件");
  assert(await p.locator(".equipment-operation input").first().isChecked());
  await button(p, "确认并更新这堂课").click();
  await p.waitForURL("**/#plan");
  assert.equal(await articles.count(), before - 1);
  await button(staleSite, "返回当前计划").click();
  await staleSite.waitForURL("**/#plan");
  const after = (await storeRows(p)).map((r) => r.command);
  const finalized = after.filter(
    (c) => c.type === "resolvePlanEquipment" && !c.saveOnly,
  );
  assert.equal(finalized.length, 1);
  assert.equal(finalized[0].planId, originalPlanId);
  assert.equal(finalized[0].date, pendingDate);
  assert.equal(finalized[0].draft.sessionChoices[firstDate], "pec-fly");
  assert.equal(finalized[0].draft.sessionChoices[pendingDate], "leg-extension");
  await p.getByLabel("查看第几周").selectOption("2");
  await articles
    .first()
    .getByRole("button", { name: /^(选择|核对)这堂课的器材$/ })
    .click();
  await heading(p, "核对这堂课的现场条件");
  assert.match(
    await p
      .locator(".machine-compare-row")
      .first()
      .locator(".machine-purpose")
      .innerText(),
    /以前已确认会用/,
    "先看项展示来自先前本人现场确认的理由",
  );
  await button(p, "本堂选择配重式坐姿夹胸机").click();
  assert.equal(
    await p.locator(".equipment-recognition :checked").count(),
    0,
    "上一课会用同型机器不等于今天找到并确认这一台",
  );
  assert.equal(await button(p, "确认并更新这堂课").count(), 0);
  await button(p, "保留进度，返回计划").click();
  await p.waitForURL("**/#plan");
  await p.getByLabel("查看第几周").selectOption("1");
  await articles
    .first()
    .getByRole("button", { name: /^(选择|核对)这堂课的器材$/ })
    .click();
  await heading(p, "核对这堂课的现场条件");
  assert(await button(p, "本堂选择配重式高位下拉机").isVisible());
  await p.locator(".machine-fallback>summary").click();
  await p.getByRole("button", { name: /仅本堂改为站姿哑铃弯举/ }).click();
  assert.equal(await button(p, "确认并更新这堂课").count(), 0);
  await p.getByLabel("我已核对两只哑铃等重且锁紧，可以控制这对重量").check();
  await button(p, "确认并更新这堂课").waitFor();
  await button(p, "撤销本堂选择").click();
  assert(await button(p, "本堂选择配重式高位下拉机").isVisible());
  console.log(
    "通过 · 后续课程自动保存现场核对，只在用户确认时更新该课，旧标签可返回计划",
  );
  return confirm.draft;
}
async function verifySafety() {
  const blocked = await fresh(320);
  await fillBody(blocked, "unwell");
  await schedule(blocked);
  await heading(blocked, "开课前，先核对身体情况");
  assert.equal(await blocked.locator(".equipment-fields").count(), 0);
  assert.equal(await button(blocked, "确认并查看第一堂课").count(), 0);
  const over = await blocked.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  );
  assert.equal(over, false);
  console.log("通过 · 320 像素宽，无横向滚动，身体不适时保留方案并暂缓开课");
}
async function verifySchemeGoalAndLibrary() {
  const page = await fresh();
  await fillBody(page);
  await schedule(page, {
    single: false,
    weeks: 4,
    goal: "提高力量",
    preference: "cardio",
    statement: "我想减脂，周末走路能轻松些",
  });
  await heading(page, "到馆后，核对第一堂课");
  await button(page.getByRole("navigation", { name: "移动导航" }), "知识").click();
  await page.waitForURL("**/#knowledge");
  const library = page.locator(".equipment-library-item");
  assert.equal(await library.count(), 12);
  const card = library.filter({
    has: button(page, "放大配重式坐姿推胸机图片"),
  });
  await inspectVisual(card, "diagram");
  await capture(page, "equipment-knowledge-375.png");
  await button(card, "看配重式坐姿推胸机实拍").click();
  await inspectVisual(card, "photo");
  await card.locator(".equipment-library-open").click();
  assert(await page.getByRole("dialog").isVisible());
  await page.keyboard.press("Escape");
  await page.route("**/equipment/diagrams/chest-press.svg", (route) =>
    route.abort(),
  );
  await page.reload();
  await inspectVisual(card, "photo");
  assert.equal(await button(card, "看配重式坐姿推胸机示意图").count(), 0);
  await page.context().close();
  console.log(
    "通过 · 确认前区分排课方向、自由目标与按课次的实际有氧比例；知识库可独立切换实拍并查看动作",
  );
}
async function verifyShortWalk() {
  const phone = await fresh(736);
  await fillBody(phone);
  await schedule(phone, { goal: "熟悉健身房", minutes: 8, walkOnly: true });
  await heading(phone, "到馆后，核对第一堂课");
  await heading(phone, "轻松走 8 分钟热身");
  await phone.getByLabel("我在现场看过，走道平坦、通畅，可以安全往返").check();
  await button(phone, "确认并查看第一堂课").click();
  await phone.waitForURL("**/#plan");
  console.log("通过 · 736 像素宽，8 分钟上限的熟悉场地步行");
}
async function verifyCardioOptions() {
  for (const goal of [
    "熟悉健身房",
    "养成运动习惯",
    "减脂与体重管理",
    "改善耐力",
  ]) {
    const page = await fresh(320);
    await fillBody(page);
    await schedule(page, { goal });
    await heading(page, "到馆后，核对第一堂课");
    assert(await button(page, "本堂选择跑步机").isVisible());
    assert(await button(page, "本堂选择卧式固定单车").isVisible());
    assert.equal(await page.locator(".machine-compare-row").count(), 2);
    await checkMobileComparison(page);
    if (goal === "熟悉健身房") await capture(page, "intake-site-320.png");
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    await page.context().close();
  }
  console.log(
    "通过 · 320 像素宽，熟悉场地、习惯、减脂和耐力方案均展示两种有氧机器",
  );
}
async function verifyShortStrengthBudget() {
  const page = await fresh();
  await fillBody(page);
  await schedule(page, { goal: "提高力量", minutes: 3 });
  await heading(page, "到馆后，核对第一堂课");
  assert.equal(await page.locator(".equipment-photo").count(), 0);
  assert.equal(await page.locator(".equipment-recognition").count(), 0);
  const fallback = page.getByRole("button", { name: /仅本堂改为平地步行/ });
  if (!(await fallback.isVisible()))
    await page.locator(".machine-fallback>summary").click();
  await fallback.click();
  await heading(page, "轻松走 3 分钟热身");
  await page.getByLabel("我在现场看过，走道平坦、通畅，可以安全往返").check();
  await button(page, "确认并查看第一堂课").click();
  await page.waitForURL("**/#plan");
  console.log(
    "通过 · 时间不够力量试做时直接提示原因，只在本人同意并核对走道后改为短步行",
  );
}
async function verifyCrossTab() {
  const tab1 = await fresh();
  const tab2 = await tab1.context().newPage();
  activate(tab2);
  await tab2.goto(base + "/#intake");
  await heading(tab2, "先了解你的身体状况");
  await tab1.getByLabel("年龄（岁）").fill("34");
  await tab1.getByText("已保存在本机", { exact: true }).waitFor();
  await tab2.getByLabel("年龄（岁）").fill("41");
  await tab2.getByText("刷新并载入最新版本", { exact: true }).waitFor();
  await button(tab2, "刷新并载入最新版本").click();
  await heading(tab2, "先了解你的身体状况");
  assert.equal(await tab2.getByLabel("年龄（岁）").inputValue(), "34");
  console.log("通过 · 两个标签的旧草稿无法覆盖新版");
}
async function verifyOffline() {
  const desk = await fresh(1440, true);
  await heading(desk, "先了解你的身体状况");
  await capture(desk, "intake-baseline-1440.png");
  await fillBody(desk);
  await schedule(desk, { goal: "增加肌肉", minutes: 20 });
  await heading(desk, "到馆后，核对第一堂课");
  await capture(desk, "intake-site-1440.png");
  await desk.waitForFunction(() => !!navigator.serviceWorker.controller);
  await desk
    .getByText("已就绪 · 可离线训练", { exact: false })
    .last()
    .waitFor({ timeout: 30000 });
  await desk.context().setOffline(true);
  await desk.reload();
  await heading(desk, "到馆后，核对第一堂课");
  const offlineImages = desk.locator(".machine-thumbnail img");
  assert.equal(await offlineImages.count(), 2);
  for (const image of await offlineImages.all())
    assert(await image.evaluate((im) => im.complete && im.naturalWidth > 0));
  const offlineCard = desk.locator(".machine-compare-row").first();
  await inspectVisual(offlineCard, "diagram");
  await offlineCard.getByRole("button", { name: /^看.+实拍$/ }).click();
  await inspectVisual(offlineCard, "photo");
  await button(desk, "本堂选择配重式坐姿腿屈伸机").click();
  await desk.getByLabel(/^我找到了这台/).check();
  await desk.locator(".equipment-operation input").first().check();
  await button(desk, "确认并查看第一堂课").click();
  await desk.waitForURL("**/#plan");
  assert(
    (await storeRows(desk)).some((r) => r.command?.type === "confirmPlan"),
  );
  console.log("通过 · 桌面断网冷启动、器材实拍缓存与离线确认课程");
}
async function verifyMigration(referenceDraft) {
  const migrating = await fresh();
  await heading(migrating, "先了解你的身体状况");
  const prior = structuredClone(referenceDraft);
  prior.step = 4;
  prior.wizardVersion = 2;
  delete prior.planMode;
  delete prior.siteReadiness;
  delete prior.sessionAlternatives;
  delete prior.sessionChoices;
  delete prior.sessionReadiness;
  delete prior.schemeConfirmation;
  prior.equipment = ["chest-press"];
  prior.machineReadiness = "ready";
  await migrating.evaluate(async (input) => {
    const db = await new Promise((y, n) => {
      const r = indexedDB.open("private-gym-coach");
      r.onsuccess = () => y(r.result);
      r.onerror = () => n(r.error);
    });
    try {
      await new Promise((yes, no) => {
        const tx = db.transaction("events", "readwrite");
        tx.oncomplete = () => yes();
        tx.onerror = () => no(tx.error);
        tx.objectStore("events").add({
          id: "legacy-ui-only",
          at: "2026-12-01T09:00:00.000Z",
          localDay: "2026-12-01",
          command: {
            type: "saveOnboarding",
            draft: input,
            expectedDraftRevision: null,
          },
        });
      });
    } finally {
      db.close();
    }
  }, prior);
  await migrating.reload();
  await heading(migrating, "看看这份训练方案");
  assert(
    (await migrating.locator(".scheme-summary").innerText()).includes(
      "提高力量",
    ),
  );
  await button(migrating, "确认这份训练方案").click();
  await heading(migrating, "到馆后，核对第一堂课");
  assert.equal(
    await migrating.locator(".equipment-fields input:checked").count(),
    0,
  );
  await button(migrating, "本堂选择配重式坐姿推胸机").click();
  await migrating.getByLabel(/^我找到了这台/).check();
  await migrating.locator(".equipment-operation input").first().check();
  await button(migrating, "确认并查看第一堂课").waitFor();
  await button(migrating, "上一步").click();
  await heading(migrating, "你已确认的训练方案");
  await button(migrating, "上一步").click();
  await button(migrating, "改善耐力").click();
  await button(migrating, "查看训练方案").click();
  await heading(migrating, "看看这份训练方案");
  await button(migrating, "确认这份训练方案").click();
  await heading(migrating, "到馆后，核对第一堂课");
  assert.equal(
    await migrating.locator(".equipment-fields input:checked").count(),
    0,
  );
  assert.equal(await migrating.locator(".machine-compare-row").count(), 2);
  assert(await button(migrating, "本堂选择跑步机").isVisible());
  console.log("通过 · 旧版档案恢复，方案方向修改后重新核对现场");
}
async function verifyRenewal() {
  const renewal = await fresh(1024);
  await renewal.clock.setFixedTime(new Date("2026-11-02T12:00:00+08:00"));
  await renewal.reload();
  await fillBody(renewal);
  await schedule(renewal, { single: false });
  await heading(renewal, "到馆后，核对第一堂课");
  await button(renewal, "本堂选择配重式坐姿推胸机").click();
  await renewal.getByLabel(/^我找到了这台/).check();
  await renewal.locator(".equipment-operation input").first().check();
  await button(renewal, "确认并查看第一堂课").click();
  await renewal.waitForURL("**/#plan");
  await renewal.clock.setFixedTime(new Date("2026-12-01T12:00:00+08:00"));
  await renewal.reload();
  await button(renewal, "我的画像与回顾").click();
  await button(renewal, "填写周期回顾").click();
  await renewal
    .getByLabel("原定的训练频次适合你吗？")
    .selectOption("too-often");
  await renewal.getByLabel("下个周期最想调整的一件事").fill("每周两次就好");
  await button(renewal, "保存回顾").click();
  await button(renewal, "修改周期回顾").waitFor();
  await renewal.goto(base + "/#plan");
  await button(renewal, "安排下个周期").click();
  await heading(renewal, "先了解你的身体状况");
  assert.equal(await renewal.getByLabel("年龄（岁）").inputValue(), "29");
  await button(renewal, "下一步 · 填写目标与时间").click();
  await heading(renewal, "你想练什么，什么时候有空？");
  assert.equal(await renewal.getByLabel("每周训练几天").inputValue(), "3");
  assert(
    (
      await renewal.getByRole("region", { name: "上一周期回顾" }).innerText()
    ).includes("每周两次就好"),
  );
  await button(renewal, "采用每周 2 次").click();
  assert.equal(await renewal.getByLabel("每周训练几天").inputValue(), "2");
  assert(
    (await button(renewal, "星期待定").getAttribute("aria-pressed")) === "true",
  );
  console.log("通过 · 到期周期回顾，续订时手动采纳建议并重选星期");
}
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: executable,
  });
  const draft = await verifyPlanAndEquipment();
  await verifySafety();
  await verifySchemeGoalAndLibrary();
  await verifyShortWalk();
  await verifyCardioOptions();
  await verifyShortStrengthBudget();
  await verifyCrossTab();
  await verifyOffline();
  await verifyMigration(draft);
  await verifyRenewal();
  assert.deepEqual(errors, []);
  console.log("通过 · 浏览器未报告运行异常");
} catch (error) {
  console.error(error);
  if (active)
    console.error(
      (
        await active
          .locator("body")
          .innerText()
          .catch(() => "")
      ).slice(-3000),
    );
  process.exitCode = 1;
} finally {
  await browser?.close();
  await app.close();
}
