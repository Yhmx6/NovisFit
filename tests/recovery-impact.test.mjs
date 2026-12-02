import assert from "node:assert/strict";
import test from "node:test";
import { buildTrainingReplay } from "../scripts/replay.mjs";
import { applyEvent, emptyState, makeEvent, replay } from "../src/coach.ts";
import { recoveryImpact } from "../src/recoveryImpact.ts";

const day = "2026-06-05";
const events = buildTrainingReplay().events;
const baseline = replay(
  events.slice(
    0,
    events.findIndex((e) => e.command.type === "decision"),
  ),
);
function send(state, command, date = day) {
  return applyEvent(
    state,
    makeEvent(
      command,
      "test-" + state.seen.length,
      new Date(date + "T12:00:00"),
    ),
  );
}
function review(state, id, feeling, date = day) {
  return send(
    state,
    { type: "recovery", sessionId: id, day: date, feeling },
    date,
  );
}

test("未回访时隐藏结论，同日多次补答按回访提交顺序，更正组数据不改变回访顺序", () => {
  assert.equal(recoveryImpact(emptyState(), day), null);
  assert.equal(recoveryImpact(baseline, "2026-06-01"), null);
  assert.equal(recoveryImpact(baseline, day).session.id, "second");
  let state = review(baseline, "first", "sore");
  assert.equal(recoveryImpact(state, day).session.id, "first");
  const session = state.sessions[1];
  const work = session.sets.at(-1);
  state = send(state, {
    ...work,
    type: "correctSet",
    sessionId: session.id,
    setId: work.id,
    reps: 9,
  });
  assert.equal(recoveryImpact(state, day).session.id, "first");
});

test("回访仅在真实加重建议失效时报告失效，更正为良好后重新计算", () => {
  assert.match(recoveryImpact(baseline, day).notes.join(""), /建议等你确认/);
  const changed = review(baseline, "second", "pain");
  const paused = recoveryImpact(changed, day);
  assert.match(paused.title, /暂停/);
  assert.match(paused.notes.join(""), /坐姿.*划船.*已暂停/);
  assert.match(paused.notes.join(""), /加重建议已失效/);
  const well = recoveryImpact(review(changed, "second", "good"), day);
  assert.match(well.notes.join(""), /建议等你确认/);
  assert.doesNotMatch(well.notes.join(""), /失效|已暂停/);
  const oneVisit = replay(
    events.slice(
      0,
      events.findIndex((e) => e.command.sessionId === "second"),
    ),
  );
  assert.doesNotMatch(
    recoveryImpact(review(oneVisit, "first", "pain"), day).notes.join(""),
    /加重建议已失效/,
  );
});

test("同日进行中的课被酸胀反馈减量，回访改为良好后仍展示本课的实际预算", () => {
  const active = send(baseline, { type: "start", sessionId: "next", day });
  const light = review(active, "second", "sore");
  const impact = recoveryImpact(light, day);
  assert.match(impact.title, /本课按减量安排/);
  assert.match(impact.notes.join(""), /20 分钟/);
  assert.match(impact.notes.join(""), /轻松试做/);
  assert.match(
    recoveryImpact(review(light, "second", "good"), day).title,
    /本课按减量安排/,
  );
});

test("普通良好回访不能解除既有紧急停止；跨午夜报告新发疼痛也会暂停进行中的课", () => {
  const active = send(baseline, { type: "start", sessionId: "next", day });
  const nextDay = "2026-06-06";
  const change = { type: "reschedule", day: nextDay, reason: "pain" };
  assert.equal(send(active, change, nextDay).sessions.at(-1).status, "active");
  const paused = send(active, { ...change, pauseOngoing: true }, nextDay);
  assert.equal(paused.sessions.at(-1).status, "stopped");
  assert.equal(paused.sessions.at(-1).endedDay, nextDay);
  assert.deepEqual(paused.sessions[1].sets, baseline.sessions[1].sets);

  const urgent = send(active, {
    type: "stop",
    sessionId: "next",
    pain: "urgent",
  });
  const good = review(urgent, "next", "good", nextDay);
  const result = recoveryImpact(good, nextDay);
  assert.match(result.title, /暂停/);
  assert.match(result.notes.join(""), /专业人员/);
});
