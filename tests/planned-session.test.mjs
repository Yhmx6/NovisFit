import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEvent,
  dayPlan,
  emptyState,
  getNextStep,
  hasSessionActivity,
  makeEvent,
  needsReturnCheck,
  replay,
  sameStationSetup,
  stationReadiness,
  walkWarmupTarget,
} from "../src/coach.ts";
import { createOnboardingDraft } from "../src/planning.ts";
import { activities, equipmentCatalog, sources } from "../src/knowledge.ts";
import { mainExercise } from "../src/sessionRules.ts";
import { nextSetGuidance } from "../src/setPreparation.ts";
import { readArchive, trainingArchive } from "../src/backup.ts";
import { existsSync } from "node:fs";

const first = "2026-06-01",
  nextDay = "2026-06-02";
const cases = [
  ["endurance", "walk"],
  ["endurance", "treadmill-walk"],
  ["strength", "chest-press"],
  ["strength", "wall-pushup"],
  ["muscle", "leg-press"],
  ["muscle", "chair-rise"],
  ["strength", "seated-row"],
  ["strength", "dumbbell-curl"],
];
function fixture(focus, id, options = {}, version = 3) {
  const rowDay = ["seated-row", "dumbbell-curl", "lat-pulldown"].includes(id)
    ? "2026-06-08"
    : first;
  let state = emptyState(),
    n = 0;
  const events = [];
  function send(command, day = rowDay) {
    const event = makeEvent(
      version === 3 && command.type === "confirmPlan"
        ? { ...command, rulesVersion: undefined }
        : command,
      "action-" + ++n,
      new Date(day + "T12:00:00"),
    );
    if (version === 3 && command.type === "confirmPlan") {
      event.command = command;
      event.planRulesVersion = 3;
    }
    state = applyEvent(state, event);
    events.push(event);
    return state;
  }
  const draft = {
    ...createOnboardingDraft(first),
    wizardVersion: version,
    name: "合成样本",
    age: 30,
    health: "ready",
    limitationsStatus: "none",
    goalStatus: "stated",
    goal: "学习" + id,
    goalFocus: focus,
    days: [1, 4],
    minutes: 30,
    weeks: 3,
    experience: "new",
    machineExperience: "new",
    ...options,
  };
  send({ type: "confirmScheme", draft, expectedDraftRevision: null }, first);
  const equipment = activities[id].equipmentId;
  const siteReadiness = { ...options.siteReadiness, [equipment]: "ready" };
  if (rowDay !== first) siteReadiness["chest-press"] = "ready";
  const confirmed = {
    ...state.onboarding,
    ...(version === 3
      ? { siteReadiness, sessionAlternatives: { [rowDay]: id } }
      : {
          sessionChoices: { [first]: "chest-press", [rowDay]: id },
          sessionReadiness: {
            [first]: { equipmentId: "chest-press", status: "ready" },
            [rowDay]: { equipmentId: equipment, status: "ready" },
          },
        }),
  };
  send(
    {
      type: "confirmPlan",
      draft: confirmed,
      expectedDraftRevision: state.onboardingRevision,
      rulesVersion: version,
    },
    first,
  );
  const station = {
    id: id + "-loc",
    label: "测试点",
    exerciseId: id,
    setting: "",
    unit: "none",
  };
  switch (activities[id].loading) {
    case "time":
      station.kind = "cardio";
      break;
    case "bodyweight":
      station.kind = "bodyweight";
      break;
    case "selectorized":
      Object.assign(station, {
        kind: "machine",
        setting: "座椅 3",
        unit: "kg",
        direction: "resistance",
        increment: 2.5,
      });
      break;
    case "freeweight":
      Object.assign(station, {
        kind: "freeweight",
        setting: "每只哑铃",
        unit: "kg",
        direction: "resistance",
      });
      break;
  }
  const sessionId = "lesson";
  const session = () => state.sessions.find((s) => s.id === sessionId);
  function start() {
    send({
      type: "start",
      day: rowDay,
      sessionId,
      expectedPlanId: state.plan.id,
    });
  }
  function bind(chosen = station) {
    send({
      type: "confirmExerciseStation",
      sessionId,
      expectedRevision: session().revision,
      confirmed: true,
      station: chosen,
    });
  }
  function log(values) {
    const active = session(),
      next = getNextStep(active);
    const timed = active.station?.kind === "cardio";
    const command = {
      type: "set",
      sessionId,
      setId: "set-" + (active.sets.length + 1),
      expectedRevision: active.revision,
      expectedStationId: active.station?.id,
      phase: next.phase,
      feel: "steady",
      pain: "none",
      reps: timed ? 0 : 3,
      load: active.station?.unit === "none" ? null : 2.5,
      ...(timed ? { minutes: 4.5 } : {}),
      ...values,
    };
    send(command);
    return command;
  }
  return {
    send,
    start,
    bind,
    log,
    session,
    sessionId,
    station,
    rowDay,
    events,
    get state() {
      return state;
    },
  };
}

function twoWorkSets() {
  const f = fixture(
    "strength",
    "chest-press",
    {
      experience: "regular",
      machineExperience: "independent",
      intensityPreference: "moderate",
    },
    4,
  );
  f.start();
  f.bind();
  assert.equal(f.session().workGoal, 2);
  return f;
}

function preparation(f, choice) {
  const session = f.session();
  return {
    type: "prepareNextSet",
    sessionId: session.id,
    setId: session.sets.at(-1).id,
    expectedRevision: session.revision,
    choice,
  };
}

test("微调按最近的组、设备和版本采纳；备份恢复后仍只影响尚未记录的组", () => {
  const f = twoWorkSets();
  f.log({ reps: 3, feel: "easy", stability: "steady" });
  assert.equal(nextSetGuidance(f.session()).proposal.action, "keep");
  f.send(preparation(f, "keep"));
  const actual = f.log({ reps: 8, load: 5, feel: "easy", stability: "steady" });
  assert.equal(f.session().nextSetPreparation, undefined);
  const before = structuredClone(f.session().sets);
  const { proposal } = nextSetGuidance(f.session());
  assert.equal(proposal.action, "add-load");
  assert.equal(proposal.suggestedLoad, 7.5);
  const accept = preparation(f, "accept");
  assert.throws(() => f.send({ ...accept, setId: "set-1" }), /最新/);
  assert.throws(() => f.send({ ...accept, choice: "other" }), /有效/);
  f.send(accept);
  assert.deepEqual(f.session().nextSetPreparation, {
    setId: actual.setId,
    decision: "accept",
  });
  assert.deepEqual(f.session().sets, before);
  assert.throws(() => f.send({ ...accept, choice: "ready" }), /更新/);
  const rest = readArchive(JSON.stringify(trainingArchive(f.events)));
  assert.deepEqual(replay(rest.events), f.state);
  f.log({ reps: 6, load: 7.5, feel: "unsure" });
  assert.equal(f.session().nextSetPreparation, undefined);
  assert.equal(nextSetGuidance(f.session()), null);
  assert.deepEqual(f.session().sets.slice(0, 2), before);
  assert.throws(() => f.send(preparation(f, "accept")), /结束/);
});

test("正式组太难默认收尾，控制度选很稳或留空均可主动采纳降档或延时", () => {
  for (const [load, feedback, action] of [
    [10, { stability: "steady" }, "reduce-load"],
    [2.5, { stability: "steady" }, "extend-rest"],
    [10, {}, "reduce-load"],
    [2.5, {}, "extend-rest"],
  ]) {
    const f = twoWorkSets();
    f.log();
    f.log({ reps: 6, load, feel: "hard", ...feedback });
    assert.equal(getNextStep(f.session()).phase, "finish");
    assert.throws(() => f.log({ phase: "work" }), /组次/);
    const { last, restSeconds, proposal } = nextSetGuidance(f.session());
    assert.equal(proposal.action, action);
    f.send(preparation(f, "accept"));
    assert.equal(getNextStep(f.session()).phase, "work");
    if (action === "extend-rest") {
      const deadline = Date.parse(last.at) + (restSeconds + 30) * 1000;
      assert.equal(f.session().nextSetPreparation.restUntil, deadline);
      f.send(preparation(f, "accept"));
      assert.equal(f.session().nextSetPreparation.restUntil, deadline);
    }
    f.log({ reps: 6, feel: "hard", stability: "steady" });
    assert.equal(nextSetGuidance(f.session()), null);
    assert.deepEqual(replay(f.events), f.state);
  }
  for (const feedback of [
    { stability: "shaky" },
    { stability: "unsure" },
    { stability: "steady", pain: "local" },
  ]) {
    const f = twoWorkSets();
    f.log();
    f.log({ feel: "hard", ...feedback });
    assert.equal(nextSetGuidance(f.session()), null);
    assert.equal(getNextStep(f.session()).phase, feedback.pain ? "stopped" : "finish");
    assert.throws(() => f.send(preparation(f, "accept")));
  }
  const f = twoWorkSets();
  f.log();
  f.log({ reps: 6, load: 5, feel: "hard", stability: "steady" });
  f.send(preparation(f, "keep"));
  assert.equal(getNextStep(f.session()).phase, "finish");
  assert.throws(() => f.log({ phase: "work" }), /组次/);
});

test("延时从原截止与操作时刻较晚者计算；重复事件、跳过和换机可回放", () => {
  const f = twoWorkSets();
  f.log({ stability: "shaky", feel: "easy" });
  const { last, proposal, restSeconds } = nextSetGuidance(f.session());
  assert.equal(proposal.action, "check-form");
  f.send(preparation(f, "extend"));
  assert.equal(
    f.session().nextSetPreparation.restUntil,
    Date.parse(last.at) + (restSeconds + 30) * 1000,
  );
  assert.deepEqual(applyEvent(f.state, f.events.at(-1)), f.state);

  const clock = Date.parse(last.at) + 300_000;
  const late = makeEvent(
    preparation(f, "extend"),
    "after-lock-screen",
    new Date(clock),
  );
  const resumed = replay([...f.events, late]);
  assert.equal(
    resumed.sessions[0].nextSetPreparation.restUntil,
    clock + 30_000,
  );

  f.send(preparation(f, "ready"));
  assert.equal(f.session().nextSetPreparation.skipped, true);
  f.send({
    type: "confirmExerciseStation",
    sessionId: f.sessionId,
    expectedRevision: f.session().revision,
    switching: true,
    confirmed: true,
    station: { ...f.station, id: "另一台" },
  });
  assert.equal(nextSetGuidance(f.session()), null);
  assert.equal(f.session().nextSetPreparation, undefined);
  assert.deepEqual(replay(f.events), f.state);
});

test("更正次数保留控制度，回放拒绝非法控制度；减量课与恢复后首次课沿用可控目标", () => {
  const f = twoWorkSets();
  f.log();
  const row = f.log({ reps: 8, load: 5, feel: "easy", stability: "steady" });
  for (const session of [
    { ...f.session(), mode: "light" },
    { ...f.session(), returnedAfterHealthCheck: true },
  ])
    assert.equal(nextSetGuidance(session).proposal.action, "keep");
  const correction = {
    ...row,
    type: "correctSet",
    reps: 6,
    expectedRevision: f.session().revision,
  };
  delete correction.stability;
  f.send(correction);
  assert.equal(f.session().sets.at(-1).stability, "steady");
  assert.throws(
    () =>
      f.send({
        ...correction,
        expectedRevision: f.session().revision,
        stability: "invalid",
      }),
    /反馈无效/,
  );
  assert.throws(() => f.send({ ...row, stability: "shaky" }), /已保存/);
  assert.deepEqual(replay(f.events), f.state);
});

for (const [focus, id] of cases) {
  test("版本三从确认方案到实际训练与回访：" + id, () => {
    const f = fixture(focus, id);
    f.start();
    assert.equal(f.session().executionVersion, 3);
    assert.equal(mainExercise(f.session()), id);
    assert.equal(getNextStep(f.session()).phase, "station");
    assert.throws(
      () =>
        f.send({ type: "station", sessionId: f.sessionId, station: f.station }),
      /核对/,
    );
    if (f.station.kind !== "bodyweight")
      assert.throws(() => f.bind({ ...f.station, kind: "bodyweight" }), /匹配/);
    f.bind();
    if (activities[id].kind === "time") {
      f.log({ minutes: 4.5 });
      assert.equal(f.session().sets[0].minutes, 4.5);
    } else {
      assert.throws(() => f.log({ phase: "work" }), /组次/);
      f.log();
      assert.equal(getNextStep(f.session()).phase, "work");
      const command = f.log({ reps: 7 });
      assert.doesNotThrow(() => f.send(command));
      assert.equal(f.session().sets.length, 2);
    }
    assert.equal(getNextStep(f.session()).phase, "finish");
    assert.throws(() => f.log({ phase: "work" }), /组次/);
    f.send({ type: "finish", sessionId: f.sessionId });
    assert.equal(hasSessionActivity(f.session()), true);
    const recoveryDay = f.rowDay === first ? nextDay : "2026-06-09";
    assert.equal(stationReadiness(f.state, id, recoveryDay).canUse, false);
    f.send(
      {
        type: "recovery",
        sessionId: f.sessionId,
        feeling: "good",
        day: recoveryDay,
      },
      recoveryDay,
    );
    assert.equal(stationReadiness(f.state, id, recoveryDay).canUse, true);
    assert.deepEqual(replay(f.events), f.state);
  });
}

for (const [focus, id] of [
  ...cases,
  ["endurance", "recumbent-bike"],
  ["strength", "pec-fly"],
  ["strength", "lat-pulldown"],
  ["muscle", "leg-extension"],
]) {
  test("版本四选择现场器械后能够执行、记录和回访：" + id, () => {
    const f = fixture(focus, id, {}, 4);
    f.start();
    f.bind();
    assert.equal(f.session().planRulesVersion, 4);
    assert.equal(f.session().station.exerciseId, id);
    if (activities[id].kind === "time") {
      assert.equal(getNextStep(f.session()).phase, "work");
      if (id === "recumbent-bike")
        assert.match(getNextStep(f.session()).title, /骑行/);
      f.log({ minutes: 7.5 });
      if (id === "recumbent-bike")
        assert.match(getNextStep(f.session()).title, /骑行/);
    } else {
      assert.equal(getNextStep(f.session()).phase, "trial");
      f.log({ reps: 2 });
      assert.equal(getNextStep(f.session()).phase, "work");
      f.log({ reps: 5 });
    }
    assert.equal(getNextStep(f.session()).phase, "finish");
    f.send({ type: "finish", sessionId: f.sessionId });
    const day = f.rowDay === first ? nextDay : "2026-06-09";
    f.send(
      { type: "recovery", sessionId: f.sessionId, day, feeling: "good" },
      day,
    );
    assert.equal(f.session().recovery.feeling, "good");
    assert.deepEqual(replay(f.events), f.state);
  });
}

test("本课步行替代单独确认、扣除已走热身，保留原课和实绩", () => {
  const f = fixture("strength", "chest-press", {
    siteReadiness: { walk: "ready" },
  });
  f.start();
  assert.equal(walkWarmupTarget(f.session(), f.state), 15);
  f.send({ type: "completeWalkWarmup", sessionId: f.sessionId, minutes: 6 });
  const replace = {
    type: "replaceSessionWithWalk",
    sessionId: f.sessionId,
    expectedRevision: f.session().revision,
    confirmed: true,
  };
  assert.throws(() => f.send({ ...replace, confirmed: false }), /重新确认/);
  f.send(replace);
  assert.equal(f.session().substitutedFrom, "chest-press");
  assert.equal(
    f.state.plan.days[0].items.some((i) => i.exerciseId === "chest-press"),
    true,
  );
  assert.equal(f.session().plannedDay.items[0].minutes, 9);
  assert.equal(f.session().walkWarmupMinutes, 6);
  assert.equal(f.session().station, null);
  f.bind({
    id: "walk",
    label: "现场走道",
    exerciseId: "walk",
    kind: "cardio",
    unit: "none",
    setting: "",
  });
  f.log({ minutes: 3.5 });
  assert.equal(f.session().sets[0].minutes, 3.5);
});

test("V4 已开课但机器被占，换成本堂另一台后重新核对、试做，保留原课", () => {
  const f = fixture("strength", "chest-press", {}, 4);
  f.start();
  f.bind();
  const change = (id) => ({
    type: "replacePlannedActivity",
    sessionId: f.sessionId,
    activityId: id,
    confirmed: true,
    expectedRevision: f.session().revision,
  });
  assert.throws(() => f.send(change("lat-pulldown")));
  const expired = change("pec-fly");
  f.send(change("pec-fly"));
  assert.equal(f.session().station, null);
  assert.equal(f.session().substitutedFrom, "chest-press");
  assert.equal(mainExercise(f.session()), "pec-fly");
  assert.equal(getNextStep(f.session()).phase, "station");
  assert.throws(() => f.send(expired), /更新/);
  assert.throws(() => f.bind(), /匹配/);
  const fly = {
    ...f.station,
    id: "另一台夹胸机",
    exerciseId: "pec-fly",
    unit: "level",
    setting: "座椅 2 / 夹胸模式",
  };
  f.bind(fly);
  f.log({ reps: 2, load: 1 });
  assert.equal(f.session().sets[0].station.exerciseId, "pec-fly");
  assert.throws(() => f.send(change("chest-press")), /主练组/);
  assert.equal(
    f.state.plan.days[0].items.some((i) => i.exerciseId === "chest-press"),
    true,
  );
  assert.deepEqual(replay(f.events), f.state);
});

test("未知重量允许真实次数，不能把另一台或新设置当作同一份证据", () => {
  const f = fixture("strength", "chest-press");
  f.start();
  f.bind();
  assert.throws(() => f.log({ load: 0 }), /负荷/);
  assert.throws(() => f.log({ load: null }), /负荷/);
  f.log({ load: null, loadUnknown: true, feel: "hard" });
  assert.equal(f.session().sets[0].load, null);
  assert.equal(getNextStep(f.session()).phase, "finish");
  for (const [key, value] of Object.entries({
    id: "另一台",
    exerciseId: "leg-press",
    setting: "座椅 5",
    unit: "lb",
    increment: 5,
    direction: "assistance",
    kind: "freeweight",
  })) {
    assert.equal(
      sameStationSetup(f.station, { ...f.station, [key]: value }),
      false,
    );
  }
});

test("并发过期的动作或组提交不能覆盖；更正保留当时疼痛", () => {
  const f = fixture("strength", "chest-press");
  f.start();
  const startRevision = f.session().revision;
  f.bind();
  assert.throws(() => f.log({ expectedRevision: startRevision }), /其他页面/);
  const logged = f.log({ pain: "local", feel: "unstable" });
  assert.equal(f.session().status, "stopped");
  assert.throws(
    () =>
      f.send({
        ...logged,
        type: "correctSet",
        expectedRevision: f.session().revision,
        pain: "none",
      }),
    /疼痛/,
  );
  f.send({
    ...logged,
    type: "correctSet",
    expectedRevision: f.session().revision,
    reps: 2,
  });
  assert.equal(f.session().sets[0].reps, 2);
  assert.equal(f.session().stoppedFor, "local");
});

test("同堂换机保存逐组设备、要求新试做并按原设备更正，不能增加正式组", () => {
  const f = fixture("strength", "chest-press", {
    machineExperience: "independent",
    intensityPreference: "moderate",
  });
  f.start();
  f.bind();
  f.log();
  f.log({ reps: 7 });
  const original = f.session().sets[1],
    second = { ...f.station, id: "测试 B", unit: "lb", setting: "椅背 4" };
  const change = () =>
    f.send({
      type: "confirmExerciseStation",
      sessionId: f.sessionId,
      expectedRevision: f.session().revision,
      confirmed: true,
      switching: true,
      station: second,
    });
  change();
  assert.equal(getNextStep(f.session()).phase, "trial");
  assert.equal(f.session().sets[1].station.unit, "kg");
  assert.throws(() => f.log({ phase: "work" }), /组次/);
  f.log({ reps: 2, load: 3 });
  f.log({ reps: 6, load: 4 });
  assert.equal(getNextStep(f.session()).phase, "finish");
  assert.equal(f.session().sets.filter((r) => r.phase === "work").length, 2);
  assert.equal(f.session().sets.at(-1).station.id, second.id);
  f.send({ type: "finish", sessionId: f.sessionId });
  f.send({
    type: "correctSet",
    sessionId: f.sessionId,
    setId: original.id,
    expectedStationId: f.station.id,
    expectedRevision: f.session().revision,
    phase: "work",
    reps: 5,
    load: 1.25,
    feel: "easy",
    pain: "none",
  });
  const corrected = f.session().sets[1];
  assert.deepEqual(
    [corrected.reps, corrected.load, corrected.station.unit],
    [5, 1.25, "kg"],
  );
  assert.deepEqual(replay(f.events), f.state);
});

test("完全没空不产生训练实绩和回访，做过再跳过仍保留回访", () => {
  for (const didAct of [false, true]) {
    const f = fixture("strength", "chest-press");
    f.start();
    if (didAct) {
      f.bind();
      f.log();
    }
    f.send({ type: "reschedule", day: first, reason: "time", skip: true });
    assert.equal(f.session().skipped, true);
    assert.equal(hasSessionActivity(f.session()), didAct);
    const recover = () =>
      f.send(
        {
          type: "recovery",
          sessionId: f.sessionId,
          day: nextDay,
          feeling: "good",
        },
        nextDay,
      );
    if (didAct) recover();
    else assert.throws(recover, /无需训练后回访/);
    assert.equal(dayPlan(f.state, first).canStart, false);
  }
});

test("调整合并疲劳和时间，病痛优先，另一日复练须明确报告身体状态", () => {
  const f = fixture("endurance", "walk");
  f.send({
    type: "reschedule",
    day: first,
    reason: "time",
    reasons: ["fatigue"],
  });
  assert.deepEqual(
    [dayPlan(f.state, first).mode, dayPlan(f.state, first).minutes],
    ["light", 15],
  );
  f.send({
    type: "reschedule",
    day: first,
    reason: "time",
    reasons: ["illness"],
    skip: true,
  });
  assert.equal(dayPlan(f.state, first).canStart, false);
  const day = "2026-06-04",
    cmd = {
      type: "start",
      day,
      sessionId: "return",
      expectedPlanId: f.state.plan.id,
    };
  assert.equal(needsReturnCheck(f.state, day), true);
  assert.throws(() => f.send(cmd, day), /重新确认/);
  f.send({ ...cmd, healthReconfirmed: true }, day);
  assert.equal(f.state.sessions.at(-1).returnedAfterHealthCheck, true);
  assert.equal(needsReturnCheck(f.state, day), false);
});

test("每个训练动作都能打开随包现场实拍及可追溯资料", () => {
  const sourceIds = new Set(sources.map((s) => s.id));
  assert.equal(sourceIds.size, sources.length);
  for (const act of Object.values(activities)) {
    assert.ok(
      act.sourceIds.length && act.sourceIds.every((s) => sourceIds.has(s)),
    );
    const eq = equipmentCatalog[act.equipmentId];
    assert.ok(eq.clues.length && eq.imageAlt && eq.diagramAlt);
    assert.ok(existsSync(new URL("../public" + eq.image, import.meta.url)));
    assert.ok(existsSync(new URL("../public" + eq.diagram, import.meta.url)));
  }
});
