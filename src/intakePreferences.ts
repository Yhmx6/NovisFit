import type { ActivityId } from "./knowledge.ts";

export const intakeGoals = {
  familiarize: "熟悉健身房",
  habit: "养成运动习惯",
  "fat-loss": "减脂与体重管理",
  muscle: "增加肌肉",
  strength: "提高力量",
  endurance: "改善耐力",
};

export const bodyStatusLabels = {
  unspecified: "暂不填写",
  underweight: "偏瘦",
  normal: "适中",
  overweight: "偏重",
  obese: "肥胖（自评）",
} as const;

export const postureConcernLabels = {
  "rounded-shoulders": "肩膀容易向前扣",
  "forward-head": "头容易往前伸",
  "anterior-pelvic-tilt": "站立时腰容易往前挺",
  "uneven-shoulders": "两肩高度不太一样",
  "knee-valgus": "屈膝时膝盖容易向内靠",
  none: "暂无关注点",
  unsure: "还不确定",
} as const;

export const sleepQualityLabels = {
  unspecified: "暂不填写",
  good: "较好，醒来感觉精神",
  fair: "一般，休息感时好时坏",
  poor: "较差，醒来常觉得没睡够",
} as const;

export const trainingPreferenceLabels = {
  unspecified: "AI 帮我配 · 按目标和时间安排",
  cardio: "偏有氧 · 有氧 70% / 力量 30%",
  balanced: "均衡 · 有氧 50% / 力量 50%",
  strength: "偏力量 · 有氧 30% / 力量 70%",
} as const;

export type PostureConcern = keyof typeof postureConcernLabels;
export interface SelfAssessment {
  bodyStatus?: keyof typeof bodyStatusLabels;
  postureConcerns?: PostureConcern[];
  sleepQuality?: keyof typeof sleepQualityLabels;
}

const postureCues: {
  concerns: PostureConcern[];
  activities: ActivityId[];
  context: string;
  cue: string;
}[] = [
  {
    concerns: ["rounded-shoulders", "uneven-shoulders", "forward-head"],
    activities: ["chest-press", "pec-fly"],
    context: "坐姿推胸或夹胸",
    cue: "先调好座椅，试着放松双肩，看看自己能否坐稳、轻松够到握把。",
  },
  {
    concerns: ["forward-head", "rounded-shoulders", "uneven-shoulders"],
    activities: ["seated-row", "lat-pulldown"],
    context: "划船或高位下拉",
    cue: "拉动握把时留意肩膀和躯干，保持平稳，用能控制的速度送回。",
  },
  {
    concerns: ["anterior-pelvic-tilt", "forward-head"],
    activities: ["wall-pushup"],
    context: "靠墙俯卧撑",
    cue: "先站得离墙近一点，留意头和躯干能否一起靠近墙面、一起推回。",
  },
  {
    concerns: ["knee-valgus"],
    activities: ["leg-press", "chair-rise"],
    context: "腿举或椅子坐站",
    cue: "双脚踩稳后慢慢开始，观察屈膝时膝盖和脚尖是否朝向一致。",
  },
  {
    concerns: ["anterior-pelvic-tilt"],
    activities: ["leg-press", "recumbent-bike"],
    context: "腿举或卧式单车",
    cue: "先调到背部能舒适贴靠、双脚能稳稳踩住的位置，再开始动作。",
  },
];

export function postureCuesFor(
  concerns: SelfAssessment["postureConcerns"],
  activityId?: ActivityId,
): string[] {
  return postureCues
    .filter(
      (rule) =>
        (!activityId || rule.activities.includes(activityId)) &&
        rule.concerns.some((key) => concerns?.includes(key)),
    )
    .map((rule) => (activityId ? rule.cue : rule.context + "时，" + rule.cue));
}

export function postureCueForActivity(
  concerns: SelfAssessment["postureConcerns"],
  activityId: ActivityId,
): string | undefined {
  return postureCuesFor(concerns, activityId)[0];
}

export function checkSelfAssessment(input: SelfAssessment): string | null {
  const { bodyStatus, postureConcerns, sleepQuality } = input;
  if (
    bodyStatus !== undefined &&
    (typeof bodyStatus !== "string" ||
      !Object.hasOwn(bodyStatusLabels, bodyStatus))
  )
    return "请核对体型自评选项。";
  if (
    sleepQuality !== undefined &&
    (typeof sleepQuality !== "string" ||
      !Object.hasOwn(sleepQualityLabels, sleepQuality))
  )
    return "请核对睡眠质量选项。";
  if (postureConcerns === undefined) return null;
  if (
    !Array.isArray(postureConcerns) ||
    postureConcerns.some(
      (key) =>
        typeof key !== "string" || !Object.hasOwn(postureConcernLabels, key),
    ) ||
    new Set(postureConcerns).size !== postureConcerns.length
  )
    return "请核对体态关注点。";
  if (
    postureConcerns.length > 1 &&
    (postureConcerns.includes("none") || postureConcerns.includes("unsure"))
  )
    return "「暂无关注点」和「还不确定」都需单独选择。";
  return null;
}

// 缺少字段的历史记录沿用原样；只复制本人填过的项目。
export function copySelfAssessment(input: SelfAssessment): SelfAssessment {
  const result: SelfAssessment = {};
  if (input.bodyStatus !== undefined) result.bodyStatus = input.bodyStatus;
  if (input.sleepQuality !== undefined)
    result.sleepQuality = input.sleepQuality;
  if (input.postureConcerns !== undefined)
    result.postureConcerns = [...input.postureConcerns];
  return result;
}
