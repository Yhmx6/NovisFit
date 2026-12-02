import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEvent,
  effectivePlannedDay,
  getNextStep,
  replay,
} from "../src/coach.ts";
import { mainExercise } from "../src/sessionRules.ts";
import { nextDay } from "../src/common.ts";
import { activities } from "../src/knowledge.ts";
import { growthRoadmap } from "../src/growthRoadmap.ts";
import { totalBlockMinutes } from "../src/multiExercise.ts";
import { scheduleItems } from "../src/calendarExport.ts";
import { readArchive, trainingArchive } from "../src/backup.ts";
import { coachAnswer } from "../src/coachAnswers.ts";
import { buildNextWeekUpgrade } from "../src/weekUpgrade.ts";
import {
  weekUpgradeFixture,
  planStart,
  reviewDay,
} from "./fixtures/week-upgrade.mjs";

const monday = "2026-11-30",
  sunday = "2026-12-06";
const lower = new Set(["leg-press", "leg-extension", "chair-rise"]);
const exercises = (day) =>
  (day.blocks ?? day.items.filter((item) => item.kind !== "warmup")).map(
    (item) => item.exerciseId,
  );

function application(state, preview, preferDeload = false) {
  return {
    type: "applyNextWeekUpgrade",
    planId: state.plan.id,
    expectedPlanId: state.plan.id,
    expectedRevision: state.seen.at(-1),
    targetWeekStart: preview.targetWeekStart,
    strategy: preview.strategy,
    days: preview.days,
    preferDeload,
  };
}
function endOriginalLesson(f) {
  const id = "original-lesson";
  f.send(
    {
      type: "start",
      day: planStart,
      sessionId: id,
      expectedPlanId: f.state.plan.id,
    },
    planStart,
  );
  f.send(
    {
      type: "confirmExerciseStation",
      sessionId: id,
      expectedRevision: f.state.sessions.at(-1).revision,
      confirmed: true,
      station: {
        exerciseId: "chest-press",
        id: "press",
        label: "推胸",
        kind: "machine",
        setting: "座椅 2",
        unit: "kg",
      },
    },
    planStart,
  );
  f.send(
    {
      type: "set",
      sessionId: id,
      expectedRevision: f.state.sessions.at(-1).revision,
      setId: "trial",
      phase: "trial",
      reps: 3,
      load: 5,
      feel: "steady",
      pain: "none",
    },
    planStart,
  );
  f.send({ type: "finish", sessionId: id }, planStart);
  const date = nextDay(planStart);
  f.send({ type: "recovery", day: date, sessionId: id, feeling: "good" }, date);
}

test("按真实成长阶段、频次与预算生成可执行下周课表，优先安排记录最少的下肢维度", () => {
  for (const [historyWeeks, weekdays, minutes, stage, strategy] of [
    [1, [1, 4], 45, 1, "baseline"],
    [2, [1, 4], 40, 2, "weakness-fill"],
    [4, [1, 4], 45, 3, "upper-lower"],
    [8, [1, 3, 5], 55, 4, "push-pull-lower"],
    [8, [1, 4], 60, 4, "upper-lower"],
    [8, [1, 3, 5], 25, 4, "baseline"],
  ]) {
    const { state } = weekUpgradeFixture({
      historyWeeks,
      days: weekdays,
      minutes,
    });
    const before = structuredClone(state);
    const p = buildNextWeekUpgrade(state, reviewDay);
    assert.equal(growthRoadmap(state, reviewDay).stage, stage);
    assert.equal(p.canApply, true, p.holdReason);
    assert.equal(p.strategy, strategy);
    assert.equal(p.targetWeekStart, monday);
    assert.equal(p.targetWeekEnd, sunday);
    assert.equal(p.days.length, weekdays.length);
    assert.deepEqual(
      p.days.map((d) => new Date(d.date + "T12:00:00Z").getUTCDay()),
      weekdays,
    );
    assert.ok(p.strategyLabel && p.focusSummary && p.reasons.length);
    if (stage === 4 && minutes === 60)
      assert.ok(p.days.some((d) => d.blocks?.length === 4));
    if (historyWeeks >= 2)
      assert.ok(
        exercises(p.days[0]).some((id) => lower.has(id)),
        "下肢覆盖为 0 天，应在前一堂补齐",
      );
    for (const day of p.days) {
      assert.ok(
        day.minutes > 0 &&
          day.minutes <= day.budgetMinutes &&
          day.budgetMinutes <= minutes,
      );
      assert.ok(day.items.length, "单动作执行与缩时回退都需有真实处方");
      if (strategy === "baseline")
        assert.equal(new Set(exercises(day)).size, 1);
      else {
        assert.ok(
          day.blocks.length >= 2 && day.blocks.length <= (stage === 2 ? 3 : 4),
        );
        assert.equal(new Set(exercises(day)).size, day.blocks.length);
        assert.ok(totalBlockMinutes(day.blocks) <= day.budgetMinutes);
      }
    }
    assert.deepEqual(buildNextWeekUpgrade(state, reviewDay), p);
    assert.deepEqual(state, before);
  }
});

test("以自然周而非七天滚动排课，星期日、次周一和跨年边界清楚", () => {
  const { state } = weekUpgradeFixture({ weeks: 8, historyWeeks: 0 });
  for (const [today, start, end] of [
    ["2026-11-29", monday, sunday],
    ["2026-11-30", "2026-12-07", "2026-12-13"],
    ["2026-12-31", "2027-01-04", "2027-01-10"],
  ]) {
    const p = buildNextWeekUpgrade(state, today);
    assert.equal(p.targetWeekStart, start);
    assert.equal(p.targetWeekEnd, end);
    assert.ok(
      p.days.every((d) => d.date >= start && d.date <= end && d.date > today),
    );
  }
});

test("首次到馆已选择步行适应时保留该日，其余可练日仍能排课", () => {
  const { state } = weekUpgradeFixture({ historyWeeks: 0 });
  state.plan.input.firstVisitDate = planStart;
  state.plan.input.walkFirstVisit = true;
  const preview = buildNextWeekUpgrade(state, nextDay(planStart, -2));
  assert.equal(preview.canApply, true);
  assert.deepEqual(
    preview.days.map((day) => day.date),
    [nextDay(planStart, 3)],
  );
  assert.ok(preview.reasons.some((reason) => reason.includes(planStart)));
});

test("手动减载及连续恢复偏差均缩短时间和剂量，局部疼痛与紧急停止优先阻止写入", () => {
  const { state } = weekUpgradeFixture({ historyWeeks: 4 });
  const recommended = buildNextWeekUpgrade(state, reviewDay);
  function checkDeload(p) {
    assert.equal(p.canApply, true, p.holdReason);
    assert.equal(p.strategy, "deload");
    assert.equal(p.days.length, recommended.days.length);
    for (const [i, day] of p.days.entries()) {
      assert.equal(new Set(exercises(day)).size, 1);
      assert.ok(day.minutes < recommended.days[i].minutes);
      assert.ok(
        day.items
          .filter((item) => item.kind === "work")
          .every((item) => item.sets <= 1),
      );
    }
  }
  checkDeload(buildNextWeekUpgrade(state, reviewDay, { preferDeload: true }));
  const tired = structuredClone(state);
  for (const [i, s] of tired.sessions.slice(-2).entries())
    s.recovery = { day: nextDay(reviewDay, i - 1), feeling: "sore" };
  checkDeload(buildNextWeekUpgrade(tired, reviewDay));
  for (const stoppedFor of ["local", "urgent"]) {
    const stopped = structuredClone(tired);
    const visit = stopped.sessions.at(-1);
    Object.assign(visit, { status: "stopped", stoppedFor, recovery: null });
    for (const preferDeload of [false, true]) {
      const p = buildNextWeekUpgrade(stopped, reviewDay, { preferDeload });
      assert.equal(p.canApply, false);
      assert.ok(p.holdReason);
    }
  }
});

test("动作过滤遵守本周已知器材条件和健康限制，不能预排不可用器材", () => {
  const { state } = weekUpgradeFixture({ historyWeeks: 4 });
  state.plan.input.siteReadiness["leg-press"] = "unavailable";
  state.plan.input.siteReadiness["leg-extension"] = "needs-help";
  const p = buildNextWeekUpgrade(state, reviewDay);
  assert.equal(p.canApply, true, p.holdReason);
  assert.ok(exercises(p.days[0]).includes("chair-rise"));
  assert.ok(
    p.days
      .flatMap(exercises)
      .every(
        (id) =>
          !["leg-press", "leg-extension"].includes(activities[id].equipmentId),
      ),
  );
  state.plan.input.limitationsStatus = "yes";
  state.plan.input.limitations = "暂缓膝部负重，等待专业复核。";
  const held = buildNextWeekUpgrade(state, reviewDay);
  assert.equal(held.canApply, false);
  assert.ok(held.holdReason);
});

test("初学者的减载剂量参照基础课实际分钟数，短课也会缩量", () => {
  const { state } = weekUpgradeFixture({ historyWeeks: 0, minutes: 20 });
  state.plan.input.experience = "new";
  state.plan.input.machineExperience = "new";
  state.plan.input.intensityPreference = "gentle";
  const base = buildNextWeekUpgrade(state, reviewDay);
  const light = buildNextWeekUpgrade(state, reviewDay, { preferDeload: true });
  assert.equal(base.strategy, "baseline");
  assert.equal(light.canApply, true, light.holdReason);
  assert.equal(light.days.length, base.days.length);
  for (const [index, day] of light.days.entries()) {
    assert.ok(day.minutes >= 1 && day.minutes < base.days[index].minutes);
    assert.ok(
      day.minutes <= day.budgetMinutes &&
        day.budgetMinutes <= state.profile.minutes,
    );
  }
});

test("确认仅写入目标周，保留原课和实绩，扩展后的课可开练，重复提交与备份回放一致", () => {
  const f = weekUpgradeFixture();
  endOriginalLesson(f);
  const previous = structuredClone(f.state);
  const p = buildNextWeekUpgrade(f.state, reviewDay);
  const command = application(f.state, p);
  f.send(command);
  const after = f.state;
  assert.equal(after.plan.id, previous.plan.id);
  assert.deepEqual(after.sessions, previous.sessions);
  assert.deepEqual(
    after.plan.days.filter((d) => d.date < monday),
    previous.plan.days,
  );
  assert.deepEqual(after.planHistory.at(-1), previous.plan);
  assert.ok(after.plan.endDate >= sunday);
  assert.equal(after.plan.input.timeSlot, "evening");
  assert.equal(after.plan.lastUpgrade.strategy, p.strategy);
  assert.equal(after.plan.lastUpgrade.targetWeekStart, monday);
  assert.deepEqual(
    after.plan.days
      .filter((d) => d.date >= monday && d.date <= sunday)
      .map((d) => d.title),
    p.days.map((d) => d.title),
  );
  assert.deepEqual(
    scheduleItems(after, monday).map((d) => d.date),
    p.days.map((d) => d.date),
  );
  assert.equal(applyEvent(after, f.events.at(-1)), after);
  f.send(command);
  assert.deepEqual(f.state.plan, after.plan);
  assert.deepEqual(f.state.planHistory, after.planHistory);
  const samePreview = buildNextWeekUpgrade(f.state, reviewDay);
  f.send(application(f.state, samePreview));
  assert.deepEqual(f.state.plan, after.plan);
  assert.deepEqual(f.state.planHistory, after.planHistory);
  const day = p.days[0].date;
  const effective = effectivePlannedDay(f.state, day);
  assert.deepEqual(effective.blocks, p.days[0].blocks);
  f.send(
    {
      type: "start",
      day,
      sessionId: "new-course",
      expectedPlanId: after.plan.id,
    },
    day,
  );
  assert.equal(
    mainExercise(f.state.sessions.at(-1)),
    p.days[0].blocks[0].exerciseId,
  );
  assert.equal(getNextStep(f.state.sessions.at(-1)).phase, "station");
  const imported = readArchive(JSON.stringify(trainingArchive(f.events)));
  assert.deepEqual(replay(imported.events), f.state);
});

test("开始、完成、跳过或已跨周改期的日子保留，同时更新周中其余可练日期", () => {
  const f = weekUpgradeFixture({ weeks: 1, days: [1, 3, 5] });
  f.send({ type: "reschedule", day: planStart, toDay: monday, reason: "time" });
  const before = structuredClone(f.state);
  const preview = buildNextWeekUpgrade(f.state, reviewDay);
  assert.equal(preview.canApply, true, preview.holdReason);
  assert.ok(!preview.days.some((d) => d.date === monday));
  f.send(application(f.state, preview));
  assert.deepEqual(f.state.changes, before.changes);
  assert.deepEqual(
    effectivePlannedDay(f.state, monday),
    effectivePlannedDay(before, monday),
  );
  for (const status of ["active", "finished"]) {
    const current = structuredClone(before);
    current.sessions.push({
      ...current.sessions[0],
      id: "held",
      day: nextDay(monday, 2),
      status,
      recovery: null,
    });
    const p = buildNextWeekUpgrade(current, reviewDay);
    assert.ok(!p.days.some((d) => d.date === nextDay(monday, 2)));
  }
});

test("另一页改变日程、安全状态或确认范围时，拒绝旧预览和被改过的处方", () => {
  const f = weekUpgradeFixture({ weeks: 4 });
  const p = buildNextWeekUpgrade(f.state, reviewDay);
  const command = application(f.state, p);
  for (const changed of [
    { planId: "wrong" },
    { expectedPlanId: "wrong" },
    { targetWeekStart: planStart },
    { days: [{ ...p.days[0], date: planStart }, ...p.days.slice(1)] },
    { days: [{ ...p.days[0], minutes: 999 }, ...p.days.slice(1)] },
  ])
    assert.throws(() => f.send({ ...command, ...changed }));
  f.send({ type: "reschedule", day: monday, reason: "time", skip: true });
  assert.throws(() => f.send(command));
  assert.ok(
    !buildNextWeekUpgrade(f.state, reviewDay).days.some(
      (d) => d.date === monday,
    ),
  );
  const before = f.state.plan;
  f.send({ type: "reschedule", day: reviewDay, reason: "pain" });
  assert.equal(buildNextWeekUpgrade(f.state, reviewDay).canApply, false);
  assert.throws(() =>
    f.send({ ...command, expectedRevision: f.state.seen.at(-1) }),
  );
  assert.deepEqual(f.state.plan, before);
});

test("恢复偏差按不同记录日计算，后续良好回访打断连续疲劳，同日重报不会重复计数", () => {
  const f = weekUpgradeFixture({ historyWeeks: 4 });
  const one = nextDay(reviewDay, -2),
    two = nextDay(reviewDay, -1);
  f.send({ type: "reschedule", day: one, reason: "fatigue" }, one);
  f.send({ type: "reschedule", day: one, reason: "fatigue" }, one);
  assert.notEqual(buildNextWeekUpgrade(f.state, reviewDay).strategy, "deload");
  f.send(
    {
      type: "reschedule",
      day: two,
      reason: "sleep",
      reasons: ["sleep", "fatigue"],
    },
    two,
  );
  assert.equal(buildNextWeekUpgrade(f.state, reviewDay).strategy, "deload");
  f.send({
    type: "recovery",
    sessionId: f.state.sessions.at(-1).id,
    day: reviewDay,
    feeling: "good",
  });
  assert.notEqual(buildNextWeekUpgrade(f.state, reviewDay).strategy, "deload");
});

test("已有周期内的待核和已排课程按目标周更新，减载和正常方案可重选，前后周保持原样", () => {
  const f = weekUpgradeFixture({ weeks: 4 });
  const original = structuredClone(f.state.plan);
  const outside = (d) => d.date < monday || d.date > sunday;
  assert.ok(original.pendingSlots.some((d) => !outside(d)));
  const light = buildNextWeekUpgrade(f.state, reviewDay, {
    preferDeload: true,
  });
  f.send(application(f.state, light, true));
  const lighter = f.state.plan;
  assert.ok(lighter.pendingSlots.every(outside));
  assert.deepEqual(lighter.pendingSlots, original.pendingSlots.filter(outside));
  assert.deepEqual(lighter.days.filter(outside), original.days.filter(outside));
  assert.equal(lighter.endDate, original.endDate);
  const lightDay = light.days[0];
  const answer = coachAnswer(f.state, lightDay.date, "equipment");
  assert.match(
    JSON.stringify(answer),
    new RegExp(activities[exercises(lightDay)[0]].name),
  );
  const normal = buildNextWeekUpgrade(f.state, reviewDay);
  assert.equal(normal.strategy, "weakness-fill");
  assert.ok(normal.days.every((d) => d.blocks?.length >= 2));
  f.send(application(f.state, normal));
  assert.equal(f.state.planHistory.length, 2);
  assert.deepEqual(
    f.state.planHistory.map((p) => p.lastUpgrade?.strategy),
    [undefined, "deload"],
  );
  assert.deepEqual(
    replay(readArchive(JSON.stringify(trainingArchive(f.events))).events),
    f.state,
  );
});
