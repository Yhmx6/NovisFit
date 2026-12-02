import assert from "node:assert/strict";
import { test } from "node:test";
import { indexedDB } from "fake-indexeddb";
import { compareArchive, readArchive, trainingArchive } from "../src/backup.ts";
import { makeEvent, emptyState } from "../src/coach.ts";
import { practiceResult, sessionFacts, walkingEnergy, weeklyFacts } from "../src/outcomes.ts";
import { createOnboardingDraft, confirmSchemeDraft } from "../src/planning.ts";
import { routeQuestion, coachAnswer } from "../src/coachAnswers.ts";
import { calendarText, recoveryItem } from "../src/calendarExport.ts";
import { parseReportText } from "../src/reportFields.ts";
import { sealPhoto, openPhoto } from "../src/privatePhotos.ts";
import {
  changePhoto,
  listPhotos,
  loadCoachGeneration,
  exportArchive,
  resetCoach,
  restoreArchive,
  dispatch,
  eraseMeasurement,
} from "../src/storage.ts";
Object.defineProperty(globalThis, "indexedDB", {
  value: indexedDB,
  configurable: true,
});
const day = "2026-06-02";
function event(id, name = "初练者") {
  return makeEvent(
    { type: "profile", name, goal: "规律训练", minutes: 20, days: [2] },
    id,
    new Date(day + "T10:00:00Z"),
  );
}
test("备份先回放，保留两条分叉、拒绝损坏或重复的日志", async () => {
  const one = event("1"),
    two = event("2"),
    diff = event("2", "变更");
  const good = readArchive(JSON.stringify(trainingArchive([one, two])));
  assert.equal(compareArchive([one], good.events).status, "append");
  assert.equal(compareArchive(good.events, [one]).status, "older");
  assert.equal(compareArchive([one, diff], good.events).status, "diverged");
  assert.throws(
    () => readArchive(JSON.stringify(trainingArchive([one, one]))),
    /重复/,
  );
  assert.throws(
    () =>
      readArchive(
        JSON.stringify(trainingArchive([{ ...one, localDay: "2026-02-31" }])),
      ),
    /无法/,
  );
  const generation = await loadCoachGeneration();
  const state = await restoreArchive(good, generation);
  assert.equal(state.seen.length, 2);
  await restoreArchive(good, generation);
  assert.equal((await exportArchive()).events.length, 2);
  await assert.rejects(
    restoreArchive(trainingArchive([one, diff]), generation),
    /不同记录/,
  );
  assert.equal((await exportArchive()).events.length, 2);
});
test("照片以独立盐和密钥加密，清档同时删除照片，过期页面不能重新写入", async () => {
  const generation = await loadCoachGeneration();
  const bytes = new TextEncoder().encode("虚构照片").buffer;
  const a = await sealPhoto(bytes, "训练测试口令123", day, "front"),
    b = await sealPhoto(bytes, "训练测试口令123", day, "side");
  assert.notDeepEqual(a.cipher, b.cipher);
  assert.equal(
    new TextDecoder().decode(await openPhoto(a, "训练测试口令123")),
    "虚构照片",
  );
  await assert.rejects(openPhoto(a, "错误测试口令123"), /口令/);
  await changePhoto(generation, a.id, a);
  assert.equal((await listPhotos()).length, 1);
  assert.ok(!JSON.stringify(await exportArchive()).includes(a.id));
  await resetCoach(generation);
  assert.deepEqual(await listPhotos(), []);
  await assert.rejects(changePhoto(generation, b.id, b), /已清空/);
});
test("报告只提取有单位的实测字段，参考范围、单位冲突、体脂肪量和无效日期不混入", () => {
  const r = parseReportText(
    "2026/6/1\n体重(kg): 70.5\n体脂肪率 22 %\n腰围 83cm\n目标体重 65 kg\n体脂肪量 16kg\nBMI 23",
  );
  assert.deepEqual(r.fields, {
    weightKg: [70.5],
    waistCm: [83],
    bodyFatPct: [22],
  });
  assert.deepEqual(r.dates, ["2026-06-01"]);
  assert.deepEqual(
    parseReportText(
      "体重 150 lb\n腰围参考 60 cm\n体重 68 kg\n体重 70 kg\n2026-02-30",
    ).fields.weightKg,
    [68, 70],
  );
  assert.deepEqual(
    parseReportText("体重 150 斤\n体脂肪量 20 kg").fields.bodyFatPct,
    [],
  );
});
test("带标题和单位的体测 CSV 从对应列提取", () => {
  const text = "测量日期,体重(kg),腰围(cm),体脂率(%)\n2026-11-29,71.2,82,22.3";
  assert.deepEqual(parseReportText(text).fields, {
    weightKg: [71.2],
    waistCm: [82],
    bodyFatPct: [22.3],
  });
});
test("测量逐条删除会擦除本机原值和更正值，保留其余记录", async () => {
  const g = await loadCoachGeneration();
  const id = "erase-this";
  const base = {
    day: "2026-11-29",
    weightKg: 87.456,
    bodyFatPct: null,
    waistCm: null,
    device: "私人仪器-A",
  };
  await dispatch(
    { type: "recordMeasurement", id, expectedRevision: null, values: base },
    "initial-measure",
    g,
  );
  await dispatch(
    {
      type: "recordMeasurement",
      id,
      expectedRevision: "initial-measure",
      values: { ...base, weightKg: 87.012 },
    },
    "edit-measure",
    g,
  );
  await assert.rejects(eraseMeasurement(id, "initial-measure", g), /其他页面/);
  await eraseMeasurement(id, "edit-measure", g);
  const archive = await exportArchive();
  assert.doesNotMatch(JSON.stringify(archive), /87.456|87.012|私人仪器-A/);
  assert.ok(readArchive(JSON.stringify(archive)));
});
test("次日回访日历文件无健康明细、按自选时间，已答或空记录不生成提醒", async () => {
  const s = {
    id: "虚构训练编号",
    day: "2026-11-30",
    endedDay: "2026-11-30",
    status: "finished",
    sets: [],
    walkWarmupMinutes: 15,
    recovery: null,
  };
  const item = recoveryItem(s);
  assert.equal(item.date, "2026-12-01");
  assert.equal(recoveryItem({ ...s, walkWarmupMinutes: 0 }), null);
  assert.equal(
    recoveryItem({ ...s, recovery: { day: "2026-12-01", feeling: "good" } }),
    null,
  );
  const ics = await calendarText(
    [item],
    "20:30",
    new Date("2026-12-01T00:00:00Z"),
  );
  assert.match(ics, /DTSTART:20261201T203000/);
  assert.match(ics, /BEGIN:VALARM/);
  assert.doesNotMatch(ics, /虚构训练编号/);
  assert.ok(ics.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
});
test("骑行按骑行目标回看，步行和热量估算不能取用单车的分钟", () => {
  const ride = { day, status: "finished", station: {exerciseId: "recumbent-bike"},
    plannedDay:{items:[{kind:"cardio",exerciseId:"recumbent-bike",minutes:15}]},
    sets:[{phase:"work",reps:0,minutes:8}] };
  const facts = sessionFacts(ride);
  assert.equal(facts.cycling,8);
  assert.equal(facts.ground+facts.treadmill,0);
  assert.equal(practiceResult(ride),"主练骑行完成 8 分钟，本课安排 15 分钟。");
  assert.equal(weeklyFacts({...emptyState(),sessions:[ride]},day).walk,0);
});
test("净步行消耗依赖实际时长、速度和适用年龄，拒绝缺失值", () => {
  assert.equal(walkingEnergy(3, 70, 15, 32), 37);
  assert.equal(walkingEnergy(3.5, 70, 15, 32), 46);
  assert.equal(walkingEnergy(3, 70, 15, 60), null);
  assert.equal(walkingEnergy(3, 0, 15, 32), null);
  assert.equal(walkingEnergy(3, 70, 0, 32), null);
});
test("周报按真实活动天数、路段分钟和正式组计，空收尾、试做都不计为正式组", () => {
  const state = emptyState();
  state.sessions = [
    {
      day,
      status: "finished",
      station: { exerciseId: "treadmill-walk" },
      sets: [{ phase: "work", reps: 0, minutes: 11 }],
      walkWarmupMinutes: 3,
    },
    {
      day,
      status: "finished",
      sets: [
        { phase: "trial", reps: 6 },
        { phase: "work", reps: 8 },
      ],
      station: { exerciseId: "chair-rise" },
    },
    { day: "2026-06-01", status: "finished", sets: [] },
  ];
  assert.equal(sessionFacts(state.sessions[0]).ground, 3);
  assert.deepEqual(weeklyFacts(state, day), {
    first: "2026-06-01",
    days: 1,
    walk: 14,
    cycling: 0,
    work: 1,
    trial: 1,
    recovered: 0,
  });
});
test("离线教练能追溯实际记录，身体异常优先且无法匹配时不会生成处方", () => {
  assert.equal(routeQuestion("我熬夜今天特别累，怎么选重"), "change");
  assert.equal(routeQuestion("我突然胸痛，还能加重量吗"), "urgent");
  assert.equal(routeQuestion("运动会消耗多少千卡"), "energy");
  assert.equal(routeQuestion("下棋残局"), undefined);
  const draft = {...createOnboardingDraft(day), adult:true, health:"ready", limitationsStatus:"none", goal:"能自己用器械",goalStatus:"stated",goalFocus:"strength",frequency:1,days:[2],minutes:25,weeks:4};
  const state = {...emptyState(),onboarding:confirmSchemeDraft(draft,"scheme",day)};
  const answer = coachAnswer(state,day,routeQuestion("推胸机被占了怎么办"),"推胸机被占了怎么办");
  assert.match(answer.body,/夹胸/);
  assert.match(answer.body,/靠墙/);
  assert.equal(answer.to,"intake");
  assert.match(coachAnswer(emptyState(), day, "effect").body, /实际练习 0 天/);
  assert.match(coachAnswer(emptyState(), day).title, /还没匹配/);
});

test("问成长与短板时使用当天可见的真实到访、正式组和五维覆盖", () => {
  const empty = emptyState();
  assert.match(
    coachAnswer(empty, day, "growth").title,
    /第 1 阶段.*场馆适应期/,
  );
  assert.match(coachAnswer(empty, day, "gaps").body, /还没有记下具体动作/);
  const state = {
    ...empty,
    sessions: ["2026-05-25", "2026-05-27", "2026-06-01", day, "2026-06-08"].map(
      (date) => ({
        id: date,
        day: date,
        status: "finished",
        endedDay: date,
        recovery: null,
        station: {
          id: "wall-A",
          label: "墙",
          setting: "",
          exerciseId: "wall-pushup",
          kind: "bodyweight",
          unit: "none",
        },
        sets: [
          {
            id: date + "-1",
            phase: "work",
            reps: 6,
            load: null,
            pain: "none",
            feel: "steady",
          },
        ],
      }),
    ),
  };
  const growth = coachAnswer(
    state,
    day,
    routeQuestion("我的训练阶段什么时候升级？"),
  );
  assert.match(growth.title, /第 2 阶段.*动作巩固期/);
  assert.match(growth.body, /2 个训练周、4 个到访日、4 个力量正式组/);
  assert.match(growth.body, /进入第 3 阶段.*还差/);
  assert.equal(growth.to, "profile");
  const question = "练过靠墙俯卧撑了，我有哪些薄弱部位需要补齐？";
  const gaps = coachAnswer(state, day, routeQuestion(question), question);
  assert.match(gaps.body, /上肢拉.*下肢.*有氧耐力.*0 天/);
  assert.match(gaps.body, /每次只引入一个变化/);
  assert.equal(gaps.to, "profile");
  state.sessions[3].status = "stopped";
  state.sessions[3].stoppedFor = "local";
  assert.match(coachAnswer(state, day, "growth").body, /暂缓升级/);
  const held = coachAnswer(state, day, "gaps");
  assert.match(held.body, /恢复|回访/);
  assert.doesNotMatch(held.body, /每次只引入|可选/);
});

test("体态答复区分提问中的关注点与画像自评，明确动作和紧急症状优先分流", () => {
  const state = {
    ...emptyState(),
    profile: {
      name: "示例",
      goal: "",
      days: [2],
      minutes: 20,
      postureConcerns: ["rounded-shoulders"],
    },
  };
  const saved = coachAnswer(
    state,
    day,
    "posture",
    "按我的体态关注点，动作怎么自检？",
  );
  assert.match(saved.body, /画像中关注「肩膀容易向前扣」.*座椅/);
  const question = "我有骨盆前倾，腿举时要注意什么？";
  const answer = coachAnswer(state, day, routeQuestion(question), question);
  assert.match(answer.body, /你问到「站立时腰容易往前挺」/);
  assert.match(answer.body, /背部能舒适贴靠、双脚能稳稳踩住/);
  assert.doesNotMatch(answer.body, /画像中关注|确诊/);
  assert.equal(coachAnswer(state, day, "equipment", question).topic, "posture");
  assert.equal(coachAnswer(state, day, "urgent", question).topic, "urgent");
  for (const [question, expected] of [
    ["圆肩想补短板，但突然胸痛", "urgent"],
    ["我想升级，今天膝盖有点疼", "injury"],
    ["我想了解训练阶段，今天发热", "change"],
    ["我很疲劳，能做器械进阶吗", "change"],
    ["我临时有事，能改练腿举吗", "change"],
  ]) {
    assert.equal(routeQuestion(question), expected);
    assert.equal(coachAnswer(state, day, "growth", question).topic, expected);
  }
});

test("临时变化按实际入口引导，回答本身不改训练日志", () => {
  const state = emptyState();
  const question = "临时有事，熬夜又没睡好该怎么调？";
  const answer = coachAnswer(state, day, routeQuestion(question), question);
  assert.equal(answer.to, "intake");
  assert.match(answer.body, /熬夜没睡好.*临时有事/);
  state.plan = {
    id: "rest-day",
    mode: "training",
    days: [],
    input: createOnboardingDraft(day),
  };
  const rest = coachAnswer(state, day, "change", "临时有事");
  assert.equal(rest.to, "adjust");
  assert.match(rest.body, /没有待调整的课.*记录今天的状态/);
  assert.doesNotMatch(rest.body, /可缩短练习/);
  state.sessions.push({
    id: "active",
    day,
    status: "active",
    station: null,
    sets: [],
  });
  const before = structuredClone(state);
  const active = coachAnswer(state, day, "change", "感觉特别累怎么调？");
  assert.equal(active.to, "adjust");
  assert.equal(active.action, "今天状态有变");
  assert.match(active.body, /感觉特别累.*降低.*确认/);
  assert.deepEqual(state, before);
});
