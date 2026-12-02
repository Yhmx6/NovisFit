import assert from "node:assert/strict";
import test from "node:test";
import { restCompanion } from "../src/restCompanion.ts";

const station = { unit: "kg" };
const trial = {
  id: "trial",
  phase: "trial",
  reps: 3,
  load: 5,
  feel: "easy",
  pain: "none",
};
const work = {
  id: "work",
  phase: "work",
  reps: 7,
  load: 10,
  feel: "steady",
  stability: "steady",
  pain: "none",
  station: { unit: "lb" },
};
const session = {
  status: "active",
  stoppedFor: null,
  workGoal: 2,
  station,
  sets: [trial, work],
};

test("陪伴按实存的组序、组别、负荷快照与感受复盘，微提示随组更换", () => {
  const first = restCompanion("encouraging", session, "trial");
  const second = restCompanion("encouraging", session, "work");
  assert.match(first.message, /第 1 组（教学试做）.*3 次.*5 kg.*轻松/);
  assert.match(
    second.message,
    /第 2 组（正式组）.*7 次.*10 lb.*合适.*动作很稳/,
  );
  assert.notEqual(first.tip, second.tip);
  const concise = restCompanion("concise", session, "work");
  assert(concise.message.length < second.message.length);
  assert.match(concise.message, /7 次.*10 lb/);
  assert.equal(restCompanion("silent", session, "work"), null);
  assert.equal(restCompanion("encouraging", session, "不存在的组"), null);
});

test("未记录重量时只报告次数、体感与控制度，提前收尾也只复盘已做的组", () => {
  const shaky = { ...work, load: null, feel: "easy", stability: "shaky" };
  const s = { ...session, sets: [shaky] };
  const rest = restCompanion("encouraging", s, "work");
  assert.match(rest.message, /7 次.*动作有点晃/);
  assert.doesNotMatch(rest.message, /lb|kg|加重/);
  assert.match(rest.tip, /动作要点/);
  const early = restCompanion(
    "encouraging",
    { ...s, status: "finished" },
    "work",
  );
  assert.match(early.message, /提前收尾/);
  assert.equal(early.tip, undefined);
  const done = restCompanion(
    "concise",
    { ...s, status: "finished", workGoal: 1 },
    "work",
  );
  assert.doesNotMatch(done.message, /提前/);
});

test("刚点击疼痛、组记录出现疼痛或本课因不适停止时，各风格均无鼓励和微提示", () => {
  for (const style of ["encouraging", "concise", "silent"]) {
    assert.equal(restCompanion(style, session, "work", true), null);
    for (const reason of [
      "local",
      "urgent",
      "illness",
      "priorUrgent",
      "screening",
    ])
      assert.equal(
        restCompanion(
          style,
          { ...session, status: "stopped", stoppedFor: reason },
          "work",
        ),
        null,
      );
    const painful = { ...session, sets: [{ ...trial, pain: "local" }, work] };
    assert.equal(restCompanion(style, painful, "work"), null);
  }
});
