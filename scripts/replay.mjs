import { pathToFileURL } from "node:url";
import {
  applyEvent,
  emptyState,
  getNextStep,
  makeEvent,
  proposals,
} from "../src/coach.ts";

/** 虚构试点记录。命令可直接在本地运行；不访问网络、不读取实际用户的数据。 */
export function buildTrainingReplay({ withPreparationVisit = false } = {}) {
  let state = emptyState();
  const events = [];
  const checkpoints = [];
  function submit(day, command) {
    const event = makeEvent(
      command,
      "demo-" + (events.length + 1),
      new Date(day + "T12:00:00"),
    );
    state = applyEvent(state, event);
    events.push(event);
  }
  function note(title, detail) {
    checkpoints.push({ title, detail });
  }
  const station = {
    id: "demo-gym-row-02",
    label: "示例馆 02 号坐姿划船机",
    exerciseId: "seated-row",
    kind: "machine",
    setting: "胸垫 2，座椅 3",
    unit: "kg",
    increment: 2.5,
    direction: "resistance",
  };
  const day1 = "2026-06-01";
  submit(day1, {
    type: "profile",
    name: "小林（虚构）",
    goal: "独立使用器械",
    minutes: 30,
    days: [1, 4],
  });
  function trainingDay(day, id) {
    submit(day, { type: "start", sessionId: id, day });
    submit(day, { type: "station", sessionId: id, station });
    for (const [key, phase, load, reps] of [
      ["warmup", "warmup", 5, 4],
      ["trial", "trial", 7.5, 5],
      ["one", "work", 10, 10],
      ["two", "work", 10, 10],
    ]) {
      submit(day, {
        type: "set",
        sessionId: id,
        setId: key,
        phase,
        reps,
        load,
        feel: "steady",
        pain: "none",
      });
    }
    submit(day, { type: "finish", sessionId: id });
  }
  trainingDay(day1, "first");
  note(
    "首次到馆",
    "已确认具体器械与座椅，试做及热身分别保存，两组正式训练由本人填写。",
  );
  submit("2026-06-02", {
    type: "recovery",
    sessionId: "first",
    day: "2026-06-02",
    feeling: "good",
  });
  note(
    "首次回访",
    "已确认一次恢复良好，重量建议数量为 " + proposals(state).length + "。",
  );
  if (withPreparationVisit) {
    const day = "2026-06-02";
    submit(day, { type: "start", sessionId: "practice", day });
    submit(day, { type: "station", sessionId: "practice", station });
    for (const phase of ["warmup", "trial"]) {
      submit(day, {
        type: "set",
        sessionId: "practice",
        setId: phase,
        phase,
        reps: 4,
        load: 5,
        feel: "easy",
        pain: "none",
      });
    }
    submit(day, { type: "finish", sessionId: "practice" });
    submit("2026-06-03", {
      type: "recovery",
      sessionId: "practice",
      day: "2026-06-03",
      feeling: "good",
    });
    note(
      "中间仅熟悉机器",
      "这次只有热身和试做，已保存实绩，进阶仍等待第二次达标的正式训练。",
    );
  }
  trainingDay("2026-06-04", "second");
  note(
    "第二次训练",
    "次日回访尚未提交，此时重量建议数量为 " + proposals(state).length + "。",
  );
  submit("2026-06-05", {
    type: "recovery",
    sessionId: "second",
    day: "2026-06-05",
    feeling: "good",
  });
  const suggestion = proposals(state)[0];
  if (!suggestion) throw new Error("回放未产生预期建议。");
  note(
    "第二次回访",
    "出现待确认建议，由 " +
      suggestion.from +
      " kg 至 " +
      suggestion.to +
      " kg。",
  );
  submit("2026-06-05", {
    type: "decision",
    proposalId: suggestion.id,
    decision: "accept",
  });
  submit("2026-06-05", {
    type: "decision",
    proposalId: suggestion.id,
    decision: "undo",
  });
  note("撤回建议", "建议已撤回，已完成训练依然是每组 10 kg。");
  submit("2026-06-05", {
    type: "recovery",
    sessionId: "second",
    day: "2026-06-05",
    feeling: "pain",
  });
  note("更正回访", "第二次回访改为疼痛，依赖旧记录的建议已失效。");
  submit("2026-06-08", {
    type: "reschedule",
    day: "2026-06-08",
    reason: "time",
    toDay: "2026-06-09",
  });
  submit("2026-06-09", {
    type: "reschedule",
    day: "2026-06-09",
    reason: "sleep",
  });
  submit("2026-06-09", { type: "start", sessionId: "walk", day: "2026-06-09" });
  submit("2026-06-09", {
    type: "station",
    sessionId: "walk",
    station: {
      id: "walk",
      label: "场馆步行",
      exerciseId: "walk",
      kind: "cardio",
      unit: "none",
      setting: "",
    },
  });
  submit("2026-06-09", {
    type: "set",
    sessionId: "walk",
    setId: "timed",
    phase: "work",
    minutes: 5,
    reps: 0,
    load: null,
    feel: "steady",
    pain: "none",
  });
  submit("2026-06-09", { type: "finish", sessionId: "walk" });
  note("睡少和改期", "原定训练顺延一天，当天缩短训练，仅记录实际步行 5 分钟。");
  submit("2026-06-12", {
    type: "start",
    sessionId: "fourth",
    day: "2026-06-12",
  });
  submit("2026-06-12", { type: "stop", sessionId: "fourth", pain: "urgent" });
  note("直接停止", getNextStep(state.sessions.at(-1)).message);
  return { events, checkpoints, state };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { checkpoints, state } = buildTrainingReplay({
    withPreparationVisit: process.argv.includes("--prep-only"),
  });
  console.log("虚构训练案例 · 本地事件回放");
  for (const point of checkpoints)
    console.log(point.title + "　" + point.detail);
  console.log(
    "共 " +
      state.sessions.length +
      " 次训练，" +
      state.seen.length +
      " 条事件。",
  );
}
