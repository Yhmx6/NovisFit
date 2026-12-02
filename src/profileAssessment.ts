import { dayPlan, type CoachState } from "./coach.ts";
import { equipmentCatalog, type EquipmentId } from "./equipmentCatalog.ts";
import { activities } from "./knowledge.ts";
import {
  bodyStatusLabels,
  postureConcernLabels,
  sleepQualityLabels,
  trainingPreferenceLabels,
} from "./intakePreferences.ts";
import type { Measurement } from "./measurements.ts";
import type { OnboardingDraft } from "./planning.ts";
import { profileInsights } from "./trainingEvidence.ts";

export type AssessmentStatus = "recorded" | "pending" | "missing";
export interface AssessmentItem {
  id: string;
  label: string;
  value: string;
  status: AssessmentStatus;
  source: string;
  meaning: string;
  change?: string;
  confirmedValue?: string;
  draftValue?: string;
  reference?: { label: string; url: string };
}
export interface ProfileAssessment {
  context: string;
  sections: {
    id: "profile" | "body" | "training";
    title: string;
    items: AssessmentItem[];
  }[];
}
const who = {
  label: "WHO 成人 BMI 参考",
  url: "https://www.who.int/data/nutrition/nlis/info/malnutrition-in-women",
};
const cdc = {
  label: "CDC 各年龄段睡眠建议",
  url: "https://www.cdc.gov/sleep/about/",
};
type Note = { value: string; status: AssessmentStatus };
const missing: Note = { value: "未填写", status: "missing" };
const recorded = (value: string): Note => ({ value, status: "recorded" });
const pending = (value: string): Note => ({ value, status: "pending" });
type Intake = Partial<OnboardingDraft>;
type ReadField = (input: Intake) => Note;
const textNote = (value?: string): Note =>
  value?.trim() ? recorded(value.trim()) : missing;
function scale(value: unknown, unit: string, lo: number, hi: number): Note {
  if (value == null) return missing;
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= lo &&
    value <= hi
    ? recorded(value + unit)
    : pending("数值待核对");
}
const age: ReadField = (d) => {
  if (d.age != null) {
    if (
      !Number.isInteger(d.age) ||
      d.age < 1 ||
      d.age > 120 ||
      (typeof d.adult === "boolean" && d.age >= 18 !== d.adult)
    )
      return pending("年龄与成年信息待核对");
    return recorded(d.age + " 岁");
  }
  return d.adult === true
    ? pending("已成年，年龄未填")
    : d.adult === false
      ? pending("未成年，年龄未填")
      : missing;
};
const options = (
  value: string | undefined,
  choices: Record<string, string>,
): Note =>
  !value || value === "unspecified"
    ? missing
    : choices[value]
      ? recorded(choices[value])
      : pending("待核对");
type LogKey = "weightKg" | "waistCm" | "bodyFatPct";
const measures = {
  weightKg: {
    label: "体重",
    unit: " kg",
    changeUnit: " kg",
    meaning: "用可比读数观察体重变化。单次读数不能确定本次训练重量。",
  },
  waistCm: {
    label: "腰围",
    unit: " cm",
    changeUnit: " cm",
    meaning: "同一测量方法的多次读数可观察腰围变化。",
  },
  bodyFatPct: {
    label: "体脂率",
    unit: "%",
    changeUnit: " 个百分点",
    meaning: "同一设备和条件的读数可用于追踪。单次读数不能区分体成分变化。",
  },
} as const;
function condition(device: string) {
  const key = device.trim().toLowerCase().replace(/\s+/g, " ");
  return /^(未知|不详|不知道|未记录|无|不确定|unknown|n\/a|none|-)$/.test(key)
    ? ""
    : key;
}
function validMeasurement(row: Measurement, key: LogKey) {
  const value = row[key];
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    (key !== "bodyFatPct" || value <= 100)
  );
}
function measured(
  key: LogKey,
  rows: Measurement[],
  intakeItem: AssessmentItem,
): { item: AssessmentItem; amount?: number } {
  const candidates = rows.filter((row) => validMeasurement(row, key));
  const latest = candidates[0];
  if (!latest) return { item: intakeItem };
  const current = latest[key]!;
  const format = measures[key];
  const device = (latest.device ?? "").trim();
  const keyDevice = condition(device);
  const older = keyDevice
    ? candidates.find(
        (row) =>
          row.day < latest.day && condition(row.device ?? "") === keyDevice,
      )
    : undefined;
  const item: AssessmentItem = {
    ...intakeItem,
    value: current + format.unit,
    status: "recorded",
    source:
      latest.day +
      " 测量记录" +
      (device ? " · " + device : " · 设备或条件未填") +
      (latest.source ? " · " + latest.source : ""),
  };
  if (older) {
    const delta = Number((current - older[key]!).toPrecision(10));
    const difference =
      delta === 0
        ? "读数相同"
        : (delta > 0 ? "增加 " : "减少 ") + Math.abs(delta) + format.changeUnit;
    item.change =
      "与 " +
      older.day +
      " 的读数相比，" +
      difference +
      "。两次设备或条件均记为「" +
      device +
      "」。";
  } else if (candidates.some((row) => row.day < latest.day)) {
    item.meaning += "历次记录中尚无设备或条件一致的基准。";
  }
  return { item, amount: current };
}

function adultKnown(d: Intake) {
  if (d.age == null) return d.adult === true;
  return (
    Number.isInteger(d.age) && d.age >= 18 && d.age <= 120 && d.adult !== false
  );
}
function bmiBand(value: number) {
  return value < 18.5
    ? "偏低范围"
    : value < 25
      ? "常规范围"
      : value < 30
        ? "超重范围"
        : "肥胖范围";
}
function bmiNote(d: Intake, kg?: number): Note {
  if (!adultKnown(d))
    return pending(
      d.adult === false || (d.age != null && d.age < 18)
        ? "未采用成人 BMI 分类"
        : "成年信息待确认",
    );
  if (
    !Number.isFinite(d.heightCm) ||
    !d.heightCm ||
    d.heightCm < 50 ||
    d.heightCm > 250 ||
    kg == null ||
    !Number.isFinite(kg) ||
    kg <= 0
  )
    return pending("待补有效身高和体重");
  const quotient = (kg * 10000) / (d.heightCm * d.heightCm);
  if (!Number.isFinite(quotient)) return pending("当前身高或体重待核对");
  // 在十进制输入恰落分界时抵消 IEEE 754 运算误差，不按界面的显示位数分档。
  const bmi =
    [18.5, 25, 30].find(
      (limit) => Math.abs(quotient - limit) <= Number.EPSILON * limit * 2,
    ) ?? quotient;
  const band = bmiBand(bmi);
  // 若四舍五入会跨过 WHO 边界，增加显示精度或直接标出所跨的界值。
  let display = "";
  for (let places = 1; places <= 5; places++) {
    const rounded = bmi.toFixed(places);
    if (bmiBand(Number(rounded)) === band) {
      display = rounded;
      break;
    }
  }
  if (!display) display = "<" + [18.5, 25, 30].find((limit) => bmi < limit);
  return recorded(display + " kg/m² · " + band);
}
function sleepNote(d: Intake): Note {
  const hours = scale(d.sleepHours, " 小时/天", 0, 24);
  if (hours.status !== "recorded" || !adultKnown(d) || d.age == null)
    return hours;
  const max = d.age <= 60 ? Infinity : d.age <= 64 ? 9 : 8;
  const observation =
    d.sleepHours! < 7
      ? "低于参考"
      : d.sleepHours! > max
        ? "高于参考"
        : "达到时长参考";
  return recorded(hours.value + " · " + observation);
}
function sleepMeaning(d: Intake) {
  if (!adultKnown(d) || d.age == null)
    return "成人睡眠建议按具体年龄分段。当前仅保留自报时长，睡眠质量与当天感受可另行反馈。";
  const group =
    d.age <= 60
      ? "18–60 岁每天至少 7 小时"
      : d.age <= 64
        ? "61–64 岁每天 7–9 小时"
        : "65 岁及以上每天 7–8 小时";
  return "CDC 建议 " + group + "。排当天训练还需看实际疲劳与恢复感受。";
}

const equipment: ReadField = (d) => {
  if (Number(d.wizardVersion) >= 4) {
    const chosen = { ...d.sessionChoices };
    if (d.walkFirstVisit) {
      for (const [date, entry] of Object.entries(d.sessionReadiness ?? {}))
        if (entry.equipmentId === "walk" && !chosen[date])
          chosen[date] = "walk";
    }
    const choices = Object.entries(chosen).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    if (!choices.length) return pending("待到馆选择本堂器材");
    const status = {
      ready: "已确认可用",
      found: "已找到，操作待确认",
      "needs-help": "认出，待演示",
      unavailable: "现场不可用",
      unknown: "待核对",
    };
    let waiting = false;
    const rows = choices.map(([date, id]) => {
      const answer = d.sessionReadiness?.[date];
      const card = activities[id];
      const confirmation =
        answer && answer.equipmentId === card?.equipmentId
          ? answer.status
          : "unknown";
      if (confirmation !== "ready") waiting = true;
      return (
        date +
        " " +
        (card?.name ?? id) +
        " · " +
        (status[confirmation] ?? "待核对")
      );
    });
    return waiting ? pending(rows.join("；")) : recorded(rows.join("；"));
  }
  if (Number(d.wizardVersion) >= 3 && d.siteReadiness) {
    const status = {
      ready: "已确认可用",
      found: "已找到，操作待确认",
      "needs-help": "认出，待演示",
      unavailable: "现场不可用",
      unknown: "待核对",
    };
    const entries = Object.entries(d.siteReadiness).filter(([id]) =>
      Object.hasOwn(equipmentCatalog, id),
    );
    if (entries.length) {
      const labels = entries.map(
        ([id, s]) =>
          equipmentCatalog[id as EquipmentId].name + " · " + status[s!],
      );
      return entries.some(([, s]) => s !== "ready")
        ? pending(labels.join("；"))
        : recorded(labels.join("；"));
    }
  }
  const selected = d.equipment ?? [];
  const list: string[] = [];
  if (selected.includes("walk")) list.push("现场有平地走道");
  if (selected.includes("chest-press"))
    list.push(
      d.machineReadiness === "ready"
        ? "推胸机可独立使用"
        : d.machineReadiness === "needs-help"
          ? "已认出推胸机，仍需现场演示"
          : "有推胸机，安全操作待确认",
    );
  for (const value of d.customEquipment ?? [])
    if (value.trim()) list.push(value.trim() + "（已登记）");
  if (!list.length)
    return selected.includes("none")
      ? recorded("现场无可用走道或器械")
      : selected.includes("unknown")
        ? pending("现场尚待确认")
        : missing;
  return d.visitStage === "outline" ||
    (selected.includes("chest-press") && d.machineReadiness !== "ready")
    ? pending(list.join("、"))
    : recorded(list.join("、"));
};
const schedule: ReadField = (d) => {
  const slots = {
    morning: "上午",
    afternoon: "下午",
    evening: "晚上",
    flexible: "时段灵活",
  };
  if (d.planMode === "single")
    return d.startDate && d.minutes
      ? recorded(
          [
            "一次体验",
            d.startDate,
            d.timeSlot && slots[d.timeSlot],
            d.minutes + " 分钟",
          ]
            .filter(Boolean)
            .join(" · "),
        )
      : pending("单次体验日期或时长待填写");
  if (!d.startDate && !d.frequency && !d.days?.length && d.minutes == null)
    return missing;
  const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
  const parts = [
    d.startDate && d.startDate + " 起",
    d.weeks && d.weeks + " 周",
    d.frequency && "每周 " + d.frequency + " 个时段",
    d.days?.length &&
      [...d.days]
        .sort((a, b) => a - b)
        .map((n) => "周" + weekdays[n])
        .join("、"),
    d.timeSlot && slots[d.timeSlot],
    d.minutes != null && "每次 " + d.minutes + " 分钟",
  ].filter(Boolean);
  const complete = Boolean(
    d.startDate &&
    d.weeks &&
    d.frequency &&
    d.frequency === d.days?.length &&
    d.minutes != null &&
    d.minutes > 0,
  );
  return (complete ? recorded : pending)(parts.join(" · "));
};
const health: ReadField = (d) =>
  d.health === "unsure"
    ? pending("本人尚不确定")
    : options(d.health, {
        ready: "自报可以进行轻量活动",
        limited: "自报有活动限制",
        unwell: "自报目前有不适",
      });
const limits: ReadField = (d) =>
  d.limitations?.trim()
    ? recorded(d.limitations.trim())
    : d.limitationsStatus === "yes"
      ? pending("自报有限制，具体情况待补")
      : d.limitationsStatus === "none"
        ? recorded("自报无已知活动限制")
        : d.limitationsStatus === "unsure"
          ? pending("本人尚不确定")
          : missing;
const posture: ReadField = (d) => {
  if (!d.postureConcerns?.length) return missing;
  const concerns = [...new Set(d.postureConcerns)];
  if (concerns.some((value) => !Object.hasOwn(postureConcernLabels, value)))
    return pending("关注点待核对");
  return recorded(
    concerns.map((value) => postureConcernLabels[value]).join("、"),
  );
};
const preferredSession: ReadField = (d) => {
  const style = options(d.trainingPreference, {
    strength: "力量为主",
    cardio: "有氧为主",
    balanced: "两种都练",
  });
  const first =
    d.walkFirstVisit === true
      ? "首课想先走一走"
      : d.walkFirstVisit === false
        ? "未勾选首课先走"
        : "首课偏好未知";
  if (style.status === "missing" && d.walkFirstVisit == null) return missing;
  const value =
    (style.status === "recorded" ? style.value : "训练形式待确认") +
    " · " +
    first;
  return style.status === "recorded" || d.walkFirstVisit
    ? recorded(value)
    : pending(value);
};

export function assessProfile(
  state: CoachState,
  day: string,
  draft?: OnboardingDraft | null,
): ProfileAssessment {
  const plan = state.plan;
  const candidate = draft === undefined ? state.onboarding : draft;
  const legacy: Intake | undefined = state.profile
    ? {
        name: state.profile.name,
        goal: state.profile.goal,
        days: state.profile.days,
        frequency: state.profile.days.length,
        minutes: state.profile.minutes,
        bodyStatus: state.profile.bodyStatus,
        postureConcerns: state.profile.postureConcerns,
        sleepQuality: state.profile.sleepQuality,
      }
    : undefined;
  const primary: Intake | undefined = plan?.input ?? candidate ?? legacy;
  const input = primary ?? {};
  const source = plan
    ? "已确认档案 · 周期自 " + plan.startDate + " 起"
    : candidate
      ? "本人填写的未确认草案"
      : legacy
        ? "以往保存的档案"
        : "尚无档案";
  function field(
    id: string,
    label: string,
    read: ReadField,
    meaning: string,
  ): AssessmentItem {
    const result = read(input);
    const row: AssessmentItem = { id, label, ...result, source, meaning };
    if (plan && candidate) {
      const next = read(candidate);
      if (next.value !== result.value || next.status !== result.status) {
        row.confirmedValue = result.value;
        row.draftValue = next.value;
      }
    }
    return row;
  }
  const rows = [...(state.measurements ?? [])]
    .reverse()
    .filter((row) => row.day <= day)
    .sort((a, b) => b.day.localeCompare(a.day));
  function bodyLog(key: LogKey) {
    const m = measures[key];
    return measured(
      key,
      rows,
      field(
        key,
        m.label,
        (d) =>
          d[key] === 0
            ? pending("数值待核对")
            : scale(d[key], m.unit, 0, key === "bodyFatPct" ? 100 : Infinity),
        m.meaning,
      ),
    );
  }
  const weight = bodyLog("weightKg");
  const bodyWeight = weight.amount ?? input.weightKg ?? undefined;
  const bmi = field(
    "bmi",
    "成人 BMI",
    (d) => bmiNote(d, weight.amount ?? d.weightKg ?? undefined),
    "体重（kg）÷ 身高（m）的平方。成人筛查分档用于描述身高和体重的关系，训练负荷仍需看实际动作与恢复。",
  );
  bmi.reference = who;
  if (bmi.status === "recorded")
    bmi.source =
      "身高与成年信息来自" + source + "，体重来自" + weight.item.source;
  if (bodyWeight == null && !primary) bmi.status = "missing";
  const sleep = field("sleepHours", "平均睡眠", sleepNote, sleepMeaning(input));
  sleep.reference = cdc;
  const facts = profileInsights(state, day);
  const latest = facts.recovery[0];
  const recoveryLabels = {
    good: "和平时差不多",
    sore: "有些酸，活动正常",
    pain: "新发疼痛或影响活动",
    unwell: "身体不舒服",
  };
  const outstanding = facts.pendingRecovery.length;
  const recovery: AssessmentItem = {
    id: "recovery",
    label: "恢复反馈",
    status: outstanding ? "pending" : latest ? "recorded" : "missing",
    value:
      [
        latest && recoveryLabels[latest.feeling],
        outstanding && outstanding + " 次训练待回访",
      ]
        .filter(Boolean)
        .join(" · ") || "暂无已填写回访",
    source:
      [
        latest && latest.recoveryDay + " 回访 · " + latest.day + " 训练",
        outstanding && facts.pendingRecovery[0].day + " 训练待回访",
      ]
        .filter(Boolean)
        .join("，") || "本机训练回访",
    meaning: "按本人训练后的反馈判断是否需要调整下一课，未填反馈时保留待确认。",
  };
  const earned = facts.earned;
  const load: AssessmentItem = {
    id: "progression",
    label: "器械负荷进阶",
    status: earned.length
      ? "recorded"
      : facts.recorded.length
        ? "pending"
        : "missing",
    value: earned.length
      ? earned.map((p) => p.label + "有同机进阶依据").join("、")
      : "暂无加量依据",
    source: earned.length
      ? earned
          .flatMap((p) => p.sessionIds)
          .map((id) => state.sessions.find((s) => s.id === id)?.day)
          .filter(Boolean)
          .join("、") + " 正式组及恢复回访"
      : "本机训练日志与恢复回访",
    meaning: earned.length
      ? "请在器械建议中核对并自行决定是否采纳。"
      : "需核对同机同设置的正式组、相邻配重档差与恢复反馈。",
  };
  if (
    !earned.length &&
    facts.recorded.length &&
    dayPlan(state, day).mode !== "normal"
  )
    load.meaning = dayPlan(state, day).message;
  const actualSchedule = field(
    "schedule",
    "周期与时段",
    schedule,
    plan
      ? plan.summary
      : "已填的时段供排课使用，待计划确认后才会生成具体课程。",
  );
  const goal: ReadField = (d) => {
    const summary = d.goal?.trim();
    const original = d.goalStatement?.trim();
    const value =
      summary && original && original !== summary
        ? summary + " · " + original
        : summary || original;
    const goalValue =
      d.goalStatus === "undecided"
        ? pending(value || "目标尚未确定")
        : value
          ? recorded(
              (d.goalStatus === "temporary-confirmed" ? "暂定 · " : "") + value,
            )
          : missing;
    return d.goalDate
      ? { ...goalValue, value: goalValue.value + " · 目标日期 " + d.goalDate }
      : goalValue;
  };
  return {
    context: plan
      ? candidate
        ? "当前排课使用已确认版本。另列修订草案中的改动，确认后才会用于排课。"
        : "当前排课使用已确认档案，测量和训练反馈按实际记录更新。"
      : candidate
        ? "正在查看本人填写的草案。现场条件和计划尚待确认。"
        : legacy
          ? "正在查看以往保存的档案，当前周期尚待确认。"
          : "尚未建立档案，可先填写已知项目。",
    sections: [
      {
        id: "profile",
        title: "档案资料",
        items: [
          field(
            "name",
            "称呼",
            (d) => textNote(d.name),
            "使用本人填写的称呼。",
          ),
          field(
            "concerns",
            "训练顾虑",
            (d) => textNote(d.concerns),
            "保留本人想先解决的问题，便于安排首课。",
          ),
          field(
            "movementDifficulty",
            "动作困扰",
            (d) => textNote(d.movementDifficulty),
            "供训练前核对动作与活动限制。",
          ),
        ],
      },
      {
        id: "body",
        title: "身体指标",
        items: [
          field(
            "age",
            "年龄",
            age,
            "成年信息影响自主训练范围，具体年龄用于选择睡眠参考。",
          ),
          field(
            "sex",
            "性别",
            (d) => options(d.sex, { female: "女", male: "男", other: "其他" }),
            "本人选填资料，当前首课不按性别设定重量。",
          ),
          field(
            "heightCm",
            "身高",
            (d) => scale(d.heightCm, " cm", 50, 250),
            "结合体重计算成人 BMI。",
          ),
          weight.item,
          bmi,
          bodyLog("waistCm").item,
          bodyLog("bodyFatPct").item,
          field(
            "bodyStatus",
            "体型自评",
            (d) => options(d.bodyStatus, bodyStatusLabels),
            "保留你对自己体型的描述，训练安排依据活动条件和已完成的练习。",
          ),
          field(
            "postureConcerns",
            "体态关注点",
            posture,
            "你希望在动作中留意的部位和姿势。",
          ),
          sleep,
          field(
            "sleepQuality",
            "近期睡眠质量",
            (d) => options(d.sleepQuality, sleepQualityLabels),
            "结合自报时长，回看近期休息感受。",
          ),
        ],
      },
      {
        id: "training",
        title: "训练状态",
        items: [
          field(
            "experience",
            "日常活动",
            (d) =>
              options(d.experience, {
                new: "日常活动较少",
                some: "偶尔活动",
                regular: "经常活动",
                returning: "最近活动减少",
              }),
            "作为训练起点的自述，动作熟练程度由实绩另行记录。",
          ),
          field(
            "machineExperience",
            "器械经验",
            (d) =>
              options(d.machineExperience, {
                new: "未用过器械",
                assisted: "在指导下用过",
                independent: "可独立使用熟悉器械",
              }),
            "现场还需逐台确认安全操作与设置。",
          ),
          field(
            "intensityPreference",
            "期望强度",
            (d) =>
              options(d.intensityPreference, {
                gentle: "轻松起步",
                moderate: "适中",
                challenging: "希望有挑战",
              }),
            "结合活动经验、现场熟练程度与时间预算，影响有氧目标时长或力量组数；体感与恢复会继续调整。",
          ),
          field(
            "trainingPreference",
            "训练形式与首课偏好",
            preferredSession,
            "训练形式影响本周期的课型。选择首课先走时，需要现场有可用的平地走道。",
          ),
          field(
            "preferenceMix",
            "有氧 / 力量参考占比",
            (d) =>
              d.trainingPreference === "unspecified"
                ? pending(trainingPreferenceLabels.unspecified)
                : options(d.trainingPreference, trainingPreferenceLabels),
            "这是本人偏好的参考比例，已落实的课次分布可在计划中查看。",
          ),
          field(
            "goal",
            "本周期目标",
            goal,
            "用于确定本周期重点，并在周期结束时按本人原目标回顾。",
          ),
          field(
            "health",
            "当前身体状态",
            health,
            "开始当日训练前再核对身体状况。",
          ),
          field(
            "limitations",
            "活动限制",
            limits,
            "训练安排以适合的活动范围为前提，有待核对的限制时先暂停排课。",
          ),
          field(
            "equipment",
            "可用场地与器械",
            equipment,
            "只按现场已确认的走道和可安全操作的受支持器械排课。",
          ),
          actualSchedule,
          recovery,
          load,
        ],
      },
    ],
  };
}
