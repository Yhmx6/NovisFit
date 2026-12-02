import assert from "node:assert/strict";
import { test } from "node:test";
import { proposeSetTuning } from "../src/setTuning.ts";

const machine = Object.freeze({
  kind: "machine",
  unit: "kg",
  direction: "resistance",
  increment: 2.5,
});
const work = Object.freeze({
  phase: "work",
  load: 10,
  reps: 8,
  pain: "none",
  feel: "easy",
  stability: "steady",
});
const range = Object.freeze([6, 10]);
const tune = (set = {}, station = {}) =>
  proposeSetTuning({ ...work, ...set }, { ...machine, ...station }, range, 60);

test("稳定轻松的正式组可试一个已核对的阻力档差，沿用原单位并保留历史实绩", () => {
  const result = proposeSetTuning(work, machine, range, 60);
  assert.equal(result.action, "add-load");
  assert.equal(result.suggestedLoad, 12.5);
  assert.equal(result.suggestedReps, 6);
  assert.match(result.reason, /8 次.*10 kg.*轻松/);
  assert.match(tune({}, { unit: "lb" }).reason, /10 lb/);
  assert.equal(tune({ load: 0.1 }, { increment: 0.2 }).suggestedLoad, 0.3);
  assert.equal(
    tune({ load: 2 }, { unit: "level", increment: 1 }).suggestedLoad,
    3,
  );
});

test("合适和说不准均维持当前目标，旧事件和未填写的控制度不推定稳定", () => {
  for (const feel of ["right", "steady", "unsure"]) {
    const result = tune({ feel });
    assert.equal(result.action, "keep");
    assert.equal(result.suggestedLoad, work.load);
  }
  for (const stability of [undefined, "unsure"]) {
    assert.equal(tune({ stability }).action, "keep");
  }
});

test("动作不稳或旧的不稳定反馈优先复核动作，轻松与已知档差不能覆盖此分流", () => {
  for (const set of [
    { stability: "shaky" },
    { feel: "unstable" },
    { feel: "hard", stability: "shaky" },
  ]) {
    const result = tune(set);
    assert.equal(result.action, "check-form");
    assert.equal(result.suggestedLoad, undefined);
    assert.equal(result.suggestedReps, undefined);
  }
});

test("疼痛和紧急不适直接交给既有停止流程，计时活动不生成力量微调", () => {
  for (const pain of ["local", "urgent"]) {
    for (const feel of ["easy", "hard", "unstable", "unsure"])
      assert.equal(tune({ pain, feel }), null);
  }
  assert.equal(tune({ reps: 0 }, { kind: "cardio", unit: "none" }), null);
});

test("试做与热身维持起始重量，助力与未知方向不能增加重量", () => {
  for (const phase of ["trial", "warmup"]) {
    const result = tune({ phase, reps: 3 });
    assert.equal(result.action, "keep");
    assert.equal(result.suggestedLoad, work.load);
    assert.equal(result.suggestedReps, undefined);
  }
  for (const direction of ["assistance", "unknown", undefined]) {
    const result = tune({}, { direction });
    assert.equal(result.action, "add-reps");
    assert.equal(result.suggestedLoad, work.load);
  }
});

test("未知档差、未知负荷或徒手优先在目标范围内加次数，至上限保持", () => {
  for (const increment of [undefined, 0, -2.5, NaN, Infinity, 0.001, 1001]) {
    const result = tune({}, { increment });
    assert.equal(result.action, "add-reps");
    assert.equal(result.suggestedReps, 9);
    assert.equal(result.suggestedLoad, 10);
    assert.equal(tune({ reps: 10 }, { increment }).action, "keep");
  }
  for (const result of [
    tune({ load: null, loadUnknown: true }),
    tune({ load: null }, { kind: "bodyweight", unit: "none" }),
  ]) {
    assert.equal(result.action, "add-reps");
    assert.equal(result.suggestedLoad, undefined);
  }
  assert.equal(tune({ reps: 4 }).suggestedReps, 6);
  assert.equal(tune({ reps: 1 }).action, "keep");
  assert.equal(tune({ load: 10000 }).action, "add-reps");
});

test("太难优先沿阻力方向减一个正值档位，无法可靠减档可多休 30 秒", () => {
  const result = tune({ feel: "hard" });
  assert.equal(result.action, "reduce-load");
  assert.equal(result.suggestedLoad, 7.5);
  for (const fallback of [
    tune({ feel: "hard", load: 2.5 }),
    tune({ feel: "hard", load: 1 }),
    tune({ feel: "hard", load: null }),
    tune({ feel: "hard" }, { increment: undefined }),
    tune({ feel: "hard" }, { direction: "assistance" }),
  ]) {
    assert.equal(fallback.action, "extend-rest");
    assert.equal(fallback.extraRestSeconds, 30);
    assert.equal(fallback.suggestedLoad, undefined);
    assert.match(fallback.reason, /60 秒.*30 秒/);
  }
});

test("空缺或无效的次数目标及未完成实绩不生成下一组提案", () => {
  for (const target of [null, [10, 5], [0, 5], [1, 1001], [4.5, 8]]) {
    assert.equal(proposeSetTuning(work, machine, target, 60), null);
  }
  for (const reps of [0, -1, NaN, 8.5, 1001])
    assert.equal(tune({ reps }), null);
});
