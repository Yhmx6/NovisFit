import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyState } from "../src/coach.ts";
import { dayBlockPlanningContext } from "../src/dayBlockPlan.ts";
import {
  blockPresets,
  blockProgressSummary,
  buildMultiExerciseBlocks,
  nextPendingBlockIndex,
  reorderSessionBlocks,
  totalBlockMinutes,
} from "../src/multiExercise.ts";
import {
  adaptPlannedDay,
  createOnboardingDraft,
  generatePlan,
} from "../src/planning.ts";

const monday = "2026-06-01";
function stateWithPlan() {
  const state = emptyState();
  const draft = {
    ...createOnboardingDraft(monday),
    wizardVersion: 2,
    step: 4,
    adult: true,
    health: "ready",
    limitationsStatus: "none",
    goalStatus: "stated",
    experience: "some",
    machineReadiness: "ready",
    visitStage: "equipment",
    minutes: 45,
    days: [1, 4],
    goalFocus: "strength",
    goal: "熟悉推胸机",
    equipment: ["walk", "chest-press"],
  };
  state.plan = generatePlan(draft, "cycle", 2);
  return state;
}

test("预设与手动编排保留 2–4 个不同动作，连同核对、试做、组间休息和换项均在预算内", () => {
  for (const [key, preset] of Object.entries(blockPresets)) {
    for (let budget = 40; budget <= 60; budget++) {
      const blocks = buildMultiExerciseBlocks(key, budget);
      assert.deepEqual(
        blocks.map((b) => b.exerciseId),
        preset.exercises,
      );
      assert.deepEqual(
        blocks,
        buildMultiExerciseBlocks(preset.exercises, budget),
      );
      assert.equal(new Set(blocks.map((b) => b.id)).size, blocks.length);
      assert.ok(totalBlockMinutes(blocks) <= budget);
      for (const b of blocks) {
        if (b.kind === "cardio") assert.ok(b.minutes >= 5 && b.minutes <= 15);
        else
          assert.ok(
            b.requiresTrial &&
              b.workGoal >= 1 &&
              b.workGoal <= 3 &&
              b.restSeconds > 0,
          );
      }
    }
  }
  assert.equal(
    buildMultiExerciseBlocks("full-body-cardio", 60).at(-1).minutes,
    15,
  );
  for (const ids of [
    [],
    ["walk"],
    ["walk", "walk"],
    ["walk", "bad-id"],
    ["walk", "__proto__"],
    ["walk", "pec-fly", "dumbbell-curl", "seated-row", "leg-press"],
  ]) {
    assert.throws(() => buildMultiExerciseBlocks(ids, 60));
  }
  for (const budget of [0, NaN, Infinity, 10])
    assert.throws(() => buildMultiExerciseBlocks("full-body", budget));
});

test("排队只将当前项移到末尾，待练位置可循环查找，状态按 ID 汇总", () => {
  const blocks = buildMultiExerciseBlocks("full-body", 40);
  const [a, b, c] = blocks;
  assert.deepEqual(reorderSessionBlocks(blocks, a.id, c.id, "manual"), [
    a,
    b,
    c,
  ]);
  assert.deepEqual(reorderSessionBlocks(blocks, a.id, b.id, "occupied"), [
    b,
    c,
    a,
  ]);
  assert.equal(nextPendingBlockIndex(blocks, { [b.id]: "skipped" }, 0), 2);
  const statuses = { [b.id]: "skipped", [c.id]: "completed" };
  assert.equal(nextPendingBlockIndex(blocks, statuses, 2), 0);
  assert.equal(
    nextPendingBlockIndex(blocks, { ...statuses, [a.id]: "completed" }),
    -1,
  );
  assert.deepEqual(blockProgressSummary({ blocks, blockStatuses: statuses }), {
    total: 3,
    pending: 1,
    skipped: 1,
    completed: 1,
  });
  assert.deepEqual(blocks, [a, b, c]);
});

test("编排核对实际预算、过期/已开课、首次适应、现场禁用及专业活动限制", () => {
  const state = stateWithPlan();
  const lesson = state.plan.days[0];
  const context = () => dayBlockPlanningContext(state, lesson.date, monday);
  assert.equal(context().allowed, true);
  assert.equal(context().budgetMinutes, 45);
  assert.equal(
    dayBlockPlanningContext(state, lesson.date, "2027-01-01").allowed,
    false,
  );
  state.plan.input.siteReadiness = {
    "seated-row": "unavailable",
    chair: "needs-help",
  };
  state.plan.input.sessionReadiness = {
    [lesson.date]: { equipmentId: "leg-press", status: "needs-help" },
  };
  const allowed = context().allowedExerciseIds;
  assert.ok(allowed.includes("chest-press"));
  assert.ok(
    ["seated-row", "leg-press", "chair-rise"].every(
      (id) => !allowed.includes(id),
    ),
  );
  state.plan.input.limitations = "专业人员建议暂缓力量训练";
  assert.equal(context().allowed, false);
  state.plan.input.limitations = "";
  lesson.courseType = "familiarity";
  assert.equal(context().allowed, false);
  lesson.courseType = "strength";
  lesson.budgetMinutes = 30;
  assert.equal(context().allowed, false);
  lesson.budgetMinutes = 45;
  state.sessions.push({
    id: "open",
    day: lesson.date,
    status: "active",
    sets: [],
    planId: state.plan.id,
  });
  assert.equal(context().allowed, false);
});

test("旧版只安排熟悉场地的热身或试做课沿用原入口，普通力量课可编排", () => {
  const state = stateWithPlan();
  const lesson = state.plan.days[0];
  const originalItems = lesson.items;
  for (const version of [1, 2]) {
    state.plan.rulesVersion = version;
    for (const kinds of [["warmup"], ["trial"], ["warmup", "trial"]]) {
      lesson.items = originalItems.filter((item) => kinds.includes(item.kind));
      assert.equal(
        dayBlockPlanningContext(state, lesson.date, monday).allowed,
        false,
      );
    }
    lesson.items = originalItems;
    assert.equal(
      dayBlockPlanningContext(state, lesson.date, monday).allowed,
      true,
    );
  }
});

test("编排未来课程时，未来的回访和其他课的器材答复不能提前解除当前限制", () => {
  const state = stateWithPlan();
  const day = state.plan.days[1].date;
  state.plan.input.siteReadiness = { "leg-press": "unavailable" };
  state.plan.input.sessionReadiness = {
    "2026-06-02": { equipmentId: "leg-press", status: "ready" },
  };
  state.sessions.push({
    id: "press",
    day: monday,
    endedDay: monday,
    status: "finished",
    workGoal: 1,
    station: {
      id: "01",
      exerciseId: "chest-press",
      kind: "machine",
      setting: "",
      unit: "kg",
      direction: "resistance",
    },
    sets: [{ reps: 8, phase: "work", load: 5, feel: "right", pain: "none" }],
    recovery: { day: "2026-06-02", feeling: "good" },
  });
  const before = dayBlockPlanningContext(state, day, monday);
  assert.ok(before.allowed);
  assert.ok(!before.allowedExerciseIds.includes("chest-press"));
  assert.ok(!before.allowedExerciseIds.includes("leg-press"));
  const after = dayBlockPlanningContext(state, day, "2026-06-02");
  assert.ok(after.allowedExerciseIds.includes("chest-press"));
  assert.ok(after.allowedExerciseIds.includes("leg-press"));
});

test("未开练的多动作课遇到减时或恢复降量时沿用原单项处方，保存的计划不受影响", () => {
  const state = stateWithPlan();
  const original = state.plan.days[0];
  const blocks = buildMultiExerciseBlocks("full-body", 45);
  const lesson = { ...original, blocks, blocksRevision: "revision" };
  assert.deepEqual(adaptPlannedDay(lesson, 45, false).blocks, blocks);
  assert.equal(
    adaptPlannedDay(lesson, 45, false).minutes,
    totalBlockMinutes(blocks),
  );
  for (const [minutes, light] of [
    [15, false],
    [20, true],
  ]) {
    const adapted = adaptPlannedDay(lesson, minutes, light);
    assert.equal(adapted.blocks, undefined);
    assert.ok(adapted.minutes <= minutes);
    assert.deepEqual(
      adapted.items,
      adaptPlannedDay(original, minutes, light).items,
    );
  }
  assert.equal(lesson.blocks.length, 3);
});
