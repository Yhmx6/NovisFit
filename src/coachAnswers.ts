import {
  dayPlan,
  effectivePlannedDay,
  proposals,
  getNextStep,
  type CoachState,
} from "./coach.ts";
import { activities, sources, type ActivityId } from "./knowledge.ts";
import { hasAdjustableLesson, isSchemeConfirmed, resolveSchemeEquipment } from "./planning.ts";
import { currentStationSets } from "./sessionRules.ts";
import { goalEvidence, weeklyFacts } from "./outcomes.ts";
import { growthRoadmap } from "./growthRoadmap.ts";
import {
  postureConcernLabels,
  postureCuesFor,
  type PostureConcern,
} from "./intakePreferences.ts";
export type CoachDestination =
  | "today"
  | "plan"
  | "profile/history"
  | "knowledge"
  | "profile"
  | "intake"
  | "adjust";
type Intent =
  | "start"
  | "equipment"
  | "weight"
  | "effect"
  | "energy"
  | "body"
  | "recovery"
  | "change"
  | "growth"
  | "gaps"
  | "posture"
  | "progress"
  | "goal"
  | "urgent"
  | "injury";
export interface Answer {
  title: string;
  body: string;
  action?: string;
  to?: CoachDestination;
  source?: { name: string; url: string };
  topic?: Intent;
}
const prompts: Record<Intent, string[]> = {
  start: [
    "第一次来健身房从哪里开始",
    "下一步做什么",
    "今天练什么动作",
    "我现在应该干嘛",
    "怎么开始训练",
    "还没去健身房可以先做什么",
    "从哪开始",
  ],
  equipment: [
    "如何识别器械",
    "怎么判断是哪台机器",
    "找不到器械怎么办",
    "器材被别人占了",
    "我不会用机器",
    "现场没有这台",
    "要选几个器械",
    "两台机器有什么区别",
    "现场另一台也可以吗",
  ],
  weight: [
    "第一次选多重",
    "组数和次数怎么记",
    "选什么重量",
    "哑铃用多少公斤",
    "做几组几次",
    "重量太轻了怎么办",
    "这个重量太重了",
  ],
  effect: [
    "怎么知道这次训练有效",
    "今天练得怎么样",
    "练到位了吗",
    "怎么算有收获",
    "没出汗有用吗",
    "有没有练出肌肉",
    "能不能减脂",
  ],
  energy: [
    "这次消耗多少热量",
    "千卡 卡路里 大卡",
    "力量训练能算消耗吗",
    "走路消耗多少",
    "怎么算热量",
  ],
  body: [
    "性别影响训练吗",
    "体脂率需要填写吗",
    "身高和体重有什么作用",
    "年龄有什么用",
    "身体参数如何影响计划",
    "照片能看体态吗",
    "报告是怎么用的",
  ],
  recovery: [
    "第二天酸胀怎么办",
    "昨天练了今天感觉如何",
    "次日回访在哪里",
    "没有酸痛有效吗",
    "更正恢复反馈",
    "什么时候填回访",
  ],
  change: [
    "临时加班不能去了",
    "我想改期",
    "时间只剩十分钟",
    "熬夜没睡好",
    "今天特别累疲劳",
    "今天发烧生病",
    "取消今天的课程",
  ],
  growth: ["我目前处于哪个阶段", "什么时候升级到下一阶段", "我的长期成长进度"],
  gaps: ["我有哪些薄弱部位需要补齐", "哪些维度还没练到", "下周先补哪项练习"],
  posture: [
    "我有圆肩训练要注意什么",
    "骨盆前倾时如何自检动作",
    "如何按体态关注点练习",
  ],
  progress: [
    "为什么没让我加重",
    "什么时候可以加重量",
    "进阶的依据是什么",
    "两次正式组怎么看",
    "撤回加重建议",
    "我变强了吗",
  ],
  goal: [
    "为什么给我这个计划",
    "我的目标是什么",
    "想改变训练方向",
    "增肌和减脂的安排有什么区别",
    "一周计划怎么安排",
    "为什么安排今天",
  ],
  urgent: ["胸口压迫或胸痛并伴异常气短", "突然晕厥", "明显呼吸困难"],
  injury: ["突然刺痛", "关节疼痛", "刚扭伤了", "受伤了", "膝盖疼", "造成损伤"],
};
const safetyChecks: [Intent, RegExp][] = [
  [
    "urgent",
    /胸(?:口|部)?(?:剧痛|(?:有)?压迫|疼|痛|(?:发)?闷)|晕厥|昏厥|昏倒|晕倒|呼吸困难|喘不(?:上|过)气|异常气短/,
  ],
  [
    "injury",
    /刺痛|锐痛|扭伤|受伤|新(?:发|的)(?:疼|痛)|疼痛加重|(?:膝|肩|腰|手腕|关节|脚踝).{0,3}(?:疼|痛)/,
  ],
  [
    "change",
    /熬夜|发烧|发热|生病|加班|改期|没睡好|没睡够|睡眠不足|赶时间|时间(?:紧|不够|只剩)|临时有事|特别累|很累|疲劳/,
  ],
];
const postureWords: Partial<Record<PostureConcern, RegExp>> = {
  "rounded-shoulders": /圆肩|含胸|肩膀.{0,3}(?:前扣|内扣)/,
  "forward-head": /头(?:部)?前(?:伸|倾)|头.{0,4}往前伸/,
  "anterior-pelvic-tilt": /骨盆前倾|腰.{0,4}往前挺/,
  "uneven-shoulders": /高低肩|两肩高度/,
  "knee-valgus": /膝(?:盖)?(?:内扣|外翻)|膝盖.{0,4}向内靠/,
};
const contextChecks: [Intent, RegExp][] = [
  [
    "growth",
    /阶段|成长(?:路径|进度)|升级(?!重量|负荷|档位)|适应期|巩固期|分化期/,
  ],
  ["posture", /体态|姿态|动作自检/],
  ...Object.values(postureWords).map((pattern): [Intent, RegExp] => [
    "posture",
    pattern,
  ]),
  ["gaps", /短板|薄弱|补齐|补哪|哪些.{0,6}(?:维度|练得少|练到)|五维/],
];
const checks: [Intent, RegExp][] = [
  ...safetyChecks,
  ...contextChecks,
  ["energy", /热量|大卡|卡路里|千卡|消耗/],
  ["progress", /加重|进阶|加重量|变强/],
  ["body", /性别|身高|体脂率|报告|三维|体态/],
  [
    "equipment",
    /不会调|认不出|被占|没空机|不会用|找不到|没这台|怎么选.*(?:机器|器械)|选哪台|两台.*(?:区别|怎么选)|(?:夹胸|推胸).*(?:区别|选哪)/,
  ],
];
function grams(q: string) {
  const chars = Array.from(
    q
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}]+/gu, ""),
  );
  return new Set([...chars, ...chars.slice(1).map((c, i) => chars[i] + c)]);
}
const examples = Object.entries(prompts).flatMap(([id, rows]) =>
  rows.map((text) => ({ id: id as Intent, words: grams(text) })),
);
export function isTopic(input: string): input is Intent {
  return Object.hasOwn(prompts, input);
}
export function routeQuestion(question: string): Intent | undefined {
  const direct = checks.find(([, test]) => test.test(question));
  if (direct) return direct[0];
  if (question.trim().length < 2) return;
  const query = grams(question);
  let best = 0,
    id: Intent | undefined;
  for (const row of examples) {
    let hits = 0;
    for (const word of query) if (row.words.has(word)) hits++;
    const score = hits / Math.sqrt(query.size * row.words.size);
    if (score > best) {
      best = score;
      id = row.id;
    }
  }
  return best >= 0.46 ? id : undefined;
}
const exerciseWords: Record<string, RegExp> = {
  "recumbent-bike": /卧式(?:车|单车|健身车)|靠背单车/,
  "pec-fly": /夹胸|蝴蝶机/,
  "lat-pulldown": /高位下拉|下拉机/,
  "leg-extension": /腿屈伸|伸腿机/,
  "chest-press": /推胸|chest.?press/i,
  "seated-row": /坐姿划船|器械划船|seated.?row/i,
  "leg-press": /腿举|蹬腿机|leg.?press/i,
  "wall-pushup": /靠墙俯卧撑|墙壁俯卧撑/,
  "chair-rise": /椅子坐站|坐下起立|椅子起身/,
  "dumbbell-curl": /哑铃弯举|二头弯举/,
  "treadmill-walk": /跑步机/,
  walk: /平地步行|轻松走/,
};
export function coachAnswer(
  state: CoachState,
  day: string,
  topic?: string,
  question = "",
): Answer {
  const safetyTopic = safetyChecks.find(([, test]) => test.test(question))?.[0];
  if (safetyTopic === "urgent" || topic === "urgent") topic = "urgent";
  else if (safetyTopic === "injury" || topic === "injury") topic = "injury";
  else topic = safetyTopic ?? contextChecks.find(([, test]) => test.test(question))?.[0] ?? topic;
  const input = state.plan?.input ?? state.onboarding;
  const plan = state.plan;
  const active = state.sessions.find((s) => s.status === "active");
  const lesson = active?.plannedDay ?? effectivePlannedDay(state, day);
  const basis = dayPlan(state, day),
    facts = weeklyFacts(state, day);
  const result = (
    title: string,
    body: string,
    action?: string,
    to?: CoachDestination,
    source?: Answer["source"],
  ): Answer => ({ title, body, action, to, source, topic: topic as Intent });
  const named = (Object.keys(exerciseWords) as ActivityId[]).filter(
    (id) => Object.hasOwn(activities, id) && exerciseWords[id].test(question),
  );
  const explainExercise = ![
    "urgent",
    "injury",
    "change",
    "energy",
    "progress",
    "recovery",
    "growth",
    "gaps",
    "posture",
  ].includes(topic ?? "");
  if (named.length > 1 && explainExercise && topic !== "weight") {
    return result("这两种练法有什么区别", named.slice(0, 2).map(id => activities[id].name + "：" + activities[id].intro).join(" "), "看实物图和操作要点", "knowledge");
  }
  if (
    named.length === 1 && topic !== "equipment" &&
    explainExercise &&
    !/多少公斤|选多重|怎么选重/.test(question)
  ) {
    const card = activities[named[0]],
      source = sources.find((s) => card.sourceIds.includes(s.id));
    return result(
      card.name,
      card.intro + (card.steps.length ? " " + card.steps.join(" ") : ""),
      "打开动作与器械图库",
      "knowledge",
      source,
    );
  }
  switch (topic) {
    case "urgent":
      return result(
        "现在先停下，找身边的人协助",
        "如果你正在经历新的胸痛、明显呼吸困难或晕厥，请立即联系当地急救。由现场人员协助，暂缓训练。",
        "查看调整入口",
        "adjust",
        {
          name: "美国心脏协会 · 心脏事件警示信号",
          url: "https://www.heart.org/en/health-topics/heart-attack/warning-signs-of-a-heart-attack",
        },
      );
    case "injury":
      return result(
        "先停止引起疼痛的动作",
        "新发锐痛或伤处加重时，记录这次情况并暂停。若疼痛明显、持续加重或无法负重，请及时寻求专业医疗协助。",
        "调整今天的安排",
        "adjust",
        {
          name: "NHS · 扭伤和拉伤",
          url: "https://www.nhs.uk/conditions/sprains-and-strains/",
        },
      );
    case "weight":
      if (active?.station) {
        const next = getNextStep(active, state),
          prev = currentStationSets(active).at(-1);
        return result(
          next.title,
          active.station.label +
            " · " +
            next.message +
            (next.targetReps
              ? " 本组目标 " + next.targetReps.join("–") + " 次。"
              : "") +
            (prev?.load != null
              ? " 上一组实际使用 " +
                prev.load +
                " " +
                (active.station.unit === "level" ? "档" : active.station.unit) +
                "，这组按实际设置记录。"
              : ""),
          "回到今日训练",
          "today",
        );
      }
      return result(
        "先试出今天可控制的负荷",
        "第一次用一台机器，先认清型号、调好座椅和插销，用能控制的轻档试做。如果最轻档也控制不住，先收尾或请现场人员演示。",
        "看本次训练",
        "today",
      );
    case "equipment": {
      const queue = active?.blocks ?? lesson?.blocks;
      if (queue && queue.length >= 2) {
        return result(
          "按本课顺序核对器材",
          queue.map((block) => block.title).join(" → ") + "。每一项开练前核对本机设置；遇到排队，可以先练另一项。",
          active ? "回到这堂训练" : "查看计划与器材",
          active ? "today" : "plan",
        );
      }
      if (lesson?.upgradeStrategy) {
        const item = lesson.items.find((entry) => entry.kind !== "warmup") ?? lesson.items[0];
        if (item) {
          const activity = activities[item.exerciseId];
          return result(
            lesson.title,
            "本课安排" + activity.name + "。开练前请核对" + activity.equipment + "和现场条件，按本课预览的剂量练习。",
            "查看本课安排",
            "today",
          );
        }
      }
      if (input?.wizardVersion === 4 && isSchemeConfirmed(input)) {
        const slots = resolveSchemeEquipment(input).days;
        const slot =
          slots.find((slot) => slot.date === (lesson?.originalDate ?? day)) ??
          slots.find((slot) => slot.date >= day);
        if (slot?.machineOptions.length) {
          const machines = slot.candidates.filter(
            (option) => option.group === "machine",
          );
          const fallback = slot.fallbackOptions
            .map((id) => activities[id].name)
            .join("、");
          const quote = machines
            .map((option) => activities[option.id].name + "：" + option.reason)
            .join(" ");
          return result(
            slot.title + "，现场选一台",
            quote + " 都不合适时可选" + fallback + "。",
            active ? "回到这堂训练" : plan ? "查看本课器械" : "去现场选择",
            active ? "today" : plan ? "plan" : "intake",
          );
        }
      }
      return result(
        "只核对这堂课需要的条件",
        lesson
          ? "本次涉及" +
              [
                ...new Set(
                  lesson.items.map((i) => activities[i.exerciseId].equipment),
                ),
              ].join("、") +
              "。打开课程可核对动作；到场发现器械不可用时，可在开练后选择本次替代或收尾。"
          : "先确认训练方向。到馆后，对照课程给出的实物图和辨认特征，分别确认认得这台、自己会用。看不清时可以保留待核或选择本次替代。",
        "查看计划与器材",
        "plan",
      );
    }
    case "effect":
      return result(
        "看这周真正完成了什么",
        "这周实际练习 " +
          facts.days +
          " 天，步行 " +
          facts.walk +
          " 分钟" +
          (facts.cycling ? "、骑行 " + facts.cycling + " 分钟" : "") +
          "，记下 " +
          facts.work +
          " 组正式练习。" +
          goalEvidence(input?.goalFocus),
        "查看我的训练变化",
        "profile",
      );
    case "energy":
      return result(
        "有实际时长和速度时，可估算步行消耗",
        "打开一条有步行分钟的记录，在小结中选择平路或零坡度跑步机的实际速度、核对当时体重。19–59 岁可查看扣除静息部分的估算。力量练习查看组数、次数和负荷。",
        "打开训练记录",
        "profile/history",
        {
          name: "2024 成人活动代谢当量表",
          url: "https://pacompendium.com/walking/",
        },
      );
    case "body":
      return result(
        "这些数据分别影响不同决定",
        "年龄用于判断自主训练范围和适用参考。身高、体重帮助观察体重趋势和成人 BMI，体重还能帮助估算步行能耗。性别和体脂率可选，起始配重由本机实测和试做决定。",
        "看我的逐项评估",
        "profile",
      );
    case "growth": {
      const road = growthRoadmap(state, day);
      const { activeWeeks, visitDays, workSets, comparableProgressions } =
        road.metrics;
      const evidence = `已记录 ${activeWeeks} 个训练周、${visitDays} 个到访日、${workSets} 个力量正式组和 ${comparableProgressions} 次可比进展。`;
      const missing = road.conditions.filter(
        (condition) => condition.remaining > 0,
      );
      const next =
        road.nextStage && missing.length
          ? `进入第 ${road.nextStage} 阶段还需满足` +
            missing
              .map(
                (c) =>
                  `${c.label}（${c.current}/${c.required}，还差 ${c.remaining} ${c.unit}）`,
              )
              .join("、") +
            "。"
          : "";
      return result(
        `第 ${road.stage} 阶段 · ${road.title}`,
        evidence +
          (road.holdReason ? "暂缓升级。" + road.holdReason : road.goal) +
          next,
        "查看成长路径",
        plan ? "plan" : "profile",
      );
    }
    case "gaps": {
      const road = growthRoadmap(state, day);
      const action = "查看五维能力图谱";
      if (road.holdReason)
        return result("这周先关注恢复", road.holdReason, action, "profile");
      if (road.recommendationStatus === "baseline")
        return result(
          "五个维度待建立近期基线",
          "最近 28 天还没有记下具体动作。按本课安排试做后，记下一组实际次数或活动分钟，图谱就能显示练过的维度。",
          action,
          "profile",
        );
      const { axes } = road.coverage;
      const fewest = Math.min(...axes.map((axis) => axis.days));
      if (road.recommendationStatus === "balanced")
        return result(
          "近期五维都有同样多的练习日",
          `最近 28 天，每个维度都有 ${fewest} 天的动作记录。下周可沿用已确认的课表。`,
          action,
          "profile",
        );
      const options = road.recommendations.map((r) => {
        const exercise = activities[r.activityId].name;
        return r.axisLabel + "可试" + exercise +
          (exercise === r.equipmentName ? "" : "（" + r.equipmentName + "）");
      });
      const coverage = axes
        .filter((axis) => axis.days === fewest)
        .map((axis) => axis.label)
        .join("、");
      const next = options.length
        ? "下周可从中挑一项。" +
          options.join("，") +
          "。先核对现场条件，每次只引入一个变化。"
        : "下周先核对课表与现场可用的器材，再选一项练习。";
      return result(
        "从练得较少的维度选一项",
        `最近 28 天，${coverage}各有 ${fewest} 天的动作记录。` +
          next +
          "图谱依据练习频次，肌力变化需要多次可比实绩。",
        action,
        "profile",
      );
    }
    case "posture": {
      const recorded =
        (input ?? state.profile)?.postureConcerns?.filter(
          (key) => key !== "none" && key !== "unsure",
        ) ?? [];
      const mentioned = (Object.keys(postureWords) as PostureConcern[]).filter(
        (key) => postureWords[key]?.test(question),
      );
      const concerns = mentioned.length ? mentioned : recorded;
      const opening = concerns.length
        ? (mentioned.length ? "你问到" : "你在画像中关注") +
          concerns.map((key) => "「" + postureConcernLabels[key] + "」").join("、") + "。"
        : "可在画像中补充本人关注的姿势，也可以只检查眼前这个动作。";
      const hold = growthRoadmap(state, day).holdReason;
      if (hold)
        return result(
          "先按恢复记录处理",
          opening + hold,
          "查看我的画像",
          "profile",
        );
      const cues = new Set<string>();
      for (const concern of concerns) {
        const exercise = named[0];
        const cue = exercise && postureCuesFor([concern], exercise)[0];
        cues.add(
          cue
            ? activities[exercise].name + "时，" + cue
            : postureCuesFor([concern])[0],
        );
      }
      const advice =
        [...cues].slice(0, 2).join("") ||
        "先检查站位或座椅是否舒适，再看动作能否缓慢、平稳地完成。";
      return result(
        "把体态关注点用在动作自检上",
        opening + advice + "出现新痛或不适时先停下。持续不适请寻求专业评估。",
        "查看我的体态关注点",
        "profile",
      );
    }
    case "recovery":
      return result(
        "回访会改变下一课",
        state.sessions.some((s) => s.recovery)
          ? "你已填过恢复反馈。在训练记录里可以更正；如果从一般酸胀改为疼痛，系统会重新评估关联的进阶建议。"
          : "有实际练习的课在收尾次日开放回访。按身体真实感受回答，未填时恢复状态保持待确认。",
        "打开训练记录",
        "profile/history",
      );
    case "change": {
      const illness = /生病|发烧|发热/.test(question);
      const available = Boolean(active || plan);
      const presets = illness
        ? ["生病/发热"]
        : [
            /熬夜|没睡好|没睡够|睡眠不足/.test(question) && "熬夜没睡好",
            /疲劳|很累|特别累/.test(question) && "感觉特别累",
            /临时有事|加班|时间|改期/.test(question) && "临时有事/时间紧",
          ].filter(Boolean);
      const options = presets.length
        ? presets.map((label) => "「" + label + "」").join("、")
        : "相符的预设";
      const lead = illness ? "生病或发热时先暂停练习。" : "";
      let guidance: string;
      if (!available)
        guidance =
          "可先建档，确认计划后便能通过「今天状态有变」选择" + options + "。";
      else if (!hasAdjustableLesson(state, day))
        guidance =
          "今天没有待调整的课。仍可打开「今天状态有变」，选" +
          options +
          "记录今天的状态。";
      else if (!basis.canStart)
        guidance = basis.message + "可打开「今天状态有变」补充实际情况。";
      else {
        const effect = illness
          ? "可暂停这次训练。"
          : (presets.includes("熬夜没睡好") || presets.includes("感觉特别累")
              ? "睡眠不足或疲劳时可降低这堂课的训练量。"
              : "") +
            (presets.includes("临时有事/时间紧")
              ? "时间紧时可缩短练习，未开始的课也可以改期。"
              : "");
        guidance =
          "打开「今天状态有变」选" + options + "。" + effect + "确认后生效。";
      }
      return result(
        "按今天的实际情况调整",
        lead + guidance,
        available ? "今天状态有变" : "去建档",
        available ? "adjust" : "intake",
      );
    }
    case "progress": {
      const proposal = proposals(state, day)
        .filter((p) => p.status === "pending" || p.status === "accepted")
        .at(-1);
      return result(
        "加重前看同一动作的可比记录",
        proposal
          ? proposal.label + " · " + proposal.explanation
          : "系统会核对同一器械、设置、单位、正式组和次日恢复。试做、明细缺失或新报告的不适都不会直接触发加重。",
        "查看实绩和依据",
        "profile",
      );
    }
    case "goal":
      return result(
        "按目标和可用时间排课",
        input?.goal
          ? "你写下的目标是「" +
              input.goal +
              "」。" +
              (input.minutes ? "每次最多 " + input.minutes + " 分钟。" : "") +
              goalEvidence(input.goalFocus)
          : "先写下你真正希望改变的事情，再选择一次体验或多周安排、能练的日期与单次时长。确认方向之后才需要认器材。",
        "查看我的方案",
        "plan",
      );
    case "start":
      if (!plan)
        return result(
          "先完成眼前这一步",
          state.onboarding && isSchemeConfirmed(state.onboarding)
            ? "训练方向已经确认，到馆后核对这堂课需要的器材或空间。"
            : "先填写基本情况，再确认目标与时段。现在还没到健身房也可以完成方案确认。",
          "继续制定计划",
          "intake",
        );
      if (!basis.canStart)
        return result("今天的安排已调整", basis.message, "查看今天", "today");
      return result(
        active ? "继续已经开始的课" : lesson ? lesson.title : "今天查看日历",
        active
          ? "之前的实绩已保存在当前设备，可以从上一步继续。"
          : lesson
            ? (lesson.blocks && lesson.blocks.length >= 2 ? lesson.blocks : lesson.items).map((i) => i.title).join(" → ")
            : "今天没有已经就绪的课程。打开计划查看最近的一堂，或核对尚待确认的器材。",
        "打开训练安排",
        "today",
      );
    default:
      return result(
        "这句话还没匹配到可靠的教练资料",
        "可以问本周练得怎样、今天如何选重、该怎么改期，或查看当前支持的动作和现场辨认要点。",
        "看动作知识",
        "knowledge",
      );
  }
}
