import {
  equipmentCatalog,
  recumbentBikeUrl,
  pecFlyUrl,
  nhsStrengthUrl,
  rowManualUrl,
  treadmillSafetyUrl,
  type EquipmentId,
} from "./equipmentCatalog.ts";
export { equipmentCatalog, type EquipmentId } from "./equipmentCatalog.ts";

/** 仅用于已经确定是计时的活动。历史有氧主练均为步行。 */
export function timedActivityLabel(id: string | undefined) {
  return id === "recumbent-bike" ? "骑行" : "步行";
}

export type ActivityId =
  | "walk"
  | "treadmill-walk"
  | "recumbent-bike"
  | "chest-press"
  | "pec-fly"
  | "seated-row"
  | "lat-pulldown"
  | "leg-press"
  | "leg-extension"
  | "chair-rise"
  | "wall-pushup"
  | "dumbbell-curl";

interface ActivityCard {
  name: string;
  equipment: string;
  equipmentId: EquipmentId;
  loading: "time" | "selectorized" | "freeweight" | "bodyweight";
  kind: "time" | "reps";
  intro: string;
  steps: string[];
  stop: string;
  sourceIds: string[];
}

interface KnowledgeSource {
  id: string;
  name: string;
  url: string;
  role: string;
}

export const knowledgeVersion = "2026-12-01.4";
export const knowledgeReview =
  "已核对公开来源，中文动作卡待专业教练签审。适用于能自主活动的普通成年人试用。";

const stopForDiscomfort =
  "出现新的疼痛或控制不住动作时，先安全停下。出现不明原因的胸部压迫、明显异常气短或晕厥，立即联系当地急救、请身边的人协助。";

export const activities: Record<ActivityId, ActivityCard> = {
  walk: {
    name: "平地步行",
    equipment: "平坦通畅的走道",
    equipmentId: "walk",
    loading: "time",
    kind: "time",
    intro: "轻松走 15 分钟热身。",
    steps: [],
    stop: "新出现疼痛就先停下。胸口有不明原因的压迫或疼痛、异常明显的气短或晕厥时，立即联系当地急救，请身边的人协助。",
    sourceIds: [
      "wger-walk",
      "who-activity",
      "cdc-talk",
      "acsm-screen",
      "aha-warning",
    ],
  },
  "chest-press": {
    name: "坐姿器械推胸",
    equipment: "配重式坐姿推胸机",
    equipmentId: "chest-press",
    loading: "selectorized",
    kind: "reps",
    intro:
      "认准器械铭牌上的 Chest Press 或“推胸”。第一次先了解这台机怎样调、怎样停，再从自己能控制的轻档试做。",
    steps: [
      "照本机图示确认座椅调节、插销和回位方式。调好后检查锁定。看不懂铭牌或型号不同，请现场人员演示。",
      "坐稳，背靠垫、双脚踩稳。按本机图示选握把与起始位置，确认不用耸肩或探身才能握住。",
      "从轻档缓缓推开，再控制握把回到起点。一推一回算一次。若最轻档也控制不住，就结束试做。",
    ],
    stop: "肩部刺痛或握把失控时，先按本机方式安全回位并停下。胸口有不明原因的压迫或疼痛、异常明显的气短或晕厥时，立即联系当地急救，请现场人员协助。",
    sourceIds: [
      "wger-press",
      "life-fitness",
      "acsm-strength",
      "cuny-training",
      "acsm-screen",
      "aha-warning",
    ],
  },
  "treadmill-walk": {
    name: "跑步机步行",
    equipment: equipmentCatalog.treadmill.name,
    equipmentId: "treadmill",
    loading: "time",
    kind: "time",
    intro: "只按自己能平稳行走的速度步行，先学会停机。",
    steps: [
      "按眼前机型说明确认固定踏边、停止键和急停装置。需要安全夹的机型先夹好，再依本机说明启动；不熟悉时请工作人员演示。",
      "起步后保持平稳，能轻松交谈即可。结束时逐步减速，待跑带完全停止后再下机。",
    ],
    stop: stopForDiscomfort,
    sourceIds: ["lf-treadmill", "cdc-talk", "aha-warning"],
  },
  "seated-row": {
    name: "坐姿器械划船",
    equipment: equipmentCatalog["seated-row"].name,
    equipmentId: "seated-row",
    loading: "selectorized",
    kind: "reps",
    intro: "坐稳后，把身前的握把拉向身体，再慢慢送回。",
    steps: [
      "依本机图示调好座椅、胸垫（若有）和配重插销。双脚踩稳，从自己能控制的轻档试做。",
      "保持躯干平稳，手肘沿身体两侧向后拉，再慢慢送回起点。一拉一回算一次，避免借身体后仰甩动握把。",
    ],
    stop: stopForDiscomfort,
    sourceIds: ["lf-row", "mayo-row", "acsm-strength", "aha-warning"],
  },
  "leg-press": {
    name: "坐姿器械腿举",
    equipment: equipmentCatalog["leg-press"].name,
    equipmentId: "leg-press",
    loading: "selectorized",
    kind: "reps",
    intro: "背部贴住靠背，双脚踩踏板，平稳蹬出后缓缓回到舒适位置。",
    steps: [
      "先按本机铭牌确认座椅、起始位置、配重插销及回位方式。两脚稳踩踏板，选自己能控制的轻档。",
      "让双膝与脚尖方向一致，缓慢蹬出，保持膝关节略有余量。背臀保持贴垫，控制回来算一次。",
    ],
    stop: stopForDiscomfort,
    sourceIds: ["life-fitness", "mayo-leg", "acsm-strength", "aha-warning"],
  },
  "chair-rise": {
    name: "椅子坐站",
    equipment: equipmentCatalog.chair.name,
    equipmentId: "chair",
    loading: "bodyweight",
    kind: "reps",
    intro: "从稳固椅子上站起来，再慢慢坐下。",
    steps: [
      "坐在稳固无滚轮的椅子前部，双脚平放地面，与髋部大致同宽。",
      "上身稍向前倾，双脚踩实站起，再有控制地坐回椅面。一站一坐算一次。若难以稳住，先停止。",
    ],
    stop: stopForDiscomfort,
    sourceIds: ["nhs-strength", "aha-warning"],
  },
  "wall-pushup": {
    name: "靠墙俯卧撑",
    equipment: equipmentCatalog.wall.name,
    equipmentId: "wall",
    loading: "bodyweight",
    kind: "reps",
    intro: "双手撑住结实的墙，身体靠近墙面，再推回原位。",
    steps: [
      "面向墙站稳，双手约与肩同高、略宽于肩；脚下要防滑。先站得近一点，找到能稳住的位置。",
      "身体保持一线，屈肘让身体缓缓靠近墙面，再推回起点。一靠一推算一次。",
    ],
    stop: stopForDiscomfort,
    sourceIds: ["nhs-strength", "aha-warning"],
  },
  "dumbbell-curl": {
    name: "站姿哑铃弯举",
    equipment: equipmentCatalog.dumbbells.name,
    equipmentId: "dumbbells",
    loading: "freeweight",
    kind: "reps",
    intro: "每手一只等重轻哑铃，同时弯举，按单只重量记录。",
    steps: [
      "站在通畅的地面，双脚踩稳，手臂自然垂在身体两侧，掌心朝前。",
      "让手肘靠近身侧，两手同时向上弯举，保持身体稳定，再缓慢放下。一上一下算一次。",
    ],
    stop: stopForDiscomfort,
    sourceIds: ["nhs-strength", "acsm-strength", "aha-warning"],
  },
  "recumbent-bike": {
    name: "卧式固定单车骑行",
    equipment: equipmentCatalog["recumbent-bike"].name,
    equipmentId: "recumbent-bike",
    loading: "time",
    kind: "time",
    intro: "背靠座椅，用能从容交谈的节奏踩踏，按实际骑行分钟记录。",
    steps: [
      "先按本机铭牌调座椅前后并锁好。双脚能稳靠踏板，踏到最远处时膝盖仍有余量。先确认阻力、启停和坐稳上下车的方式。",
      "用自己能轻松控制的低阻力开始。想结束时逐渐放慢，按本机方式停止，踏板停稳后再下车。",
    ],
    stop: stopForDiscomfort,
    sourceIds: ["lf-recumbent", "cdc-talk", "aha-warning"],
  },
  "pec-fly": {
    name: "坐姿器械夹胸",
    equipment: equipmentCatalog["pec-fly"].name,
    equipmentId: "pec-fly",
    loading: "selectorized",
    kind: "reps",
    intro: "背靠垫坐稳，让两侧力臂向身前合拢，再缓慢回到舒适的起点。",
    steps: [
      "确认夹胸模式和本机示范图，调好座高与两侧力臂起点。双功能机若不清楚面向哪边或怎样回位，先请工作人员演示。",
      "选能稳定控制的轻档，肩膀放松，按机型扶住握把或靠住臂垫。缓慢夹合后控制回程，一合一回算一次，避免让双肩被器械拉向身后。",
    ],
    stop: stopForDiscomfort,
    sourceIds: ["lf-pec", "life-fitness", "acsm-strength", "aha-warning"],
  },
  "lat-pulldown": {
    name: "坐姿器械高位下拉",
    equipment: equipmentCatalog["lat-pulldown"].name,
    equipmentId: "lat-pulldown",
    loading: "selectorized",
    kind: "reps",
    intro: "坐稳后将头顶握把拉向身体前方，再缓慢送回。",
    steps: [
      "查本机铭牌，调好座椅、压腿垫和配重插销。从能平稳拿到、放回握把的轻档试做；够不到请现场人员协助。",
      "稳住躯干，肩膀放松，沿机型轨迹把握把拉向上胸前方，手肘向身侧下移。慢慢送回算一次；避免拉到颈后或靠后仰甩动。",
    ],
    stop: stopForDiscomfort,
    sourceIds: [
      "mayo-pulldown",
      "life-fitness",
      "acsm-strength",
      "aha-warning",
    ],
  },
  "leg-extension": {
    name: "坐姿器械腿屈伸",
    equipment: equipmentCatalog["leg-extension"].name,
    equipmentId: "leg-extension",
    loading: "selectorized",
    kind: "reps",
    intro: "坐稳后用小腿带动滚垫向前抬起，再缓缓放回。",
    steps: [
      "按本机图示调靠背，使膝关节接近器械转轴。滚垫置于小腿前方、踝部上方，核对起始位置和配重插销。",
      "从能控制的轻档开始，背贴靠垫，缓慢伸膝到舒适范围，再控制回位。一次抬起并放回算一次；膝部疼痛时先停。",
    ],
    stop: stopForDiscomfort,
    sourceIds: [
      "mayo-extension",
      "life-fitness",
      "acsm-strength",
      "aha-warning",
    ],
  },
};

export const sources: KnowledgeSource[] = [
  {
    id: "lf-recumbent",
    name: "Life Fitness · 卧式固定单车",
    url: recumbentBikeUrl,
    role: "核对低位靠背座椅、调座与脚踏结构。具体操作依所用型号。",
  },
  {
    id: "lf-pec",
    name: "Life Fitness · 坐姿夹胸／反向飞鸟双功能机",
    url: pecFlyUrl,
    role: "核对夹胸与后束两个模式，以及可调起始位置。",
  },
  {
    id: "mayo-pulldown",
    name: "Mayo Clinic · 坐姿器械高位下拉",
    url: "https://www.mayoclinic.org/healthy-lifestyle/fitness/multimedia/lat-pull-down/vid-20084683",
    role: "核对上背部训练、握把向胸前拉、稳定身体与控制回程。",
  },
  {
    id: "mayo-extension",
    name: "Mayo Clinic · 坐姿器械伸膝",
    url: "https://www.mayoclinic.org/healthy-lifestyle/fitness/multimedia/knee-extension/vid-20084686",
    role: "核对大腿前侧、膝关节对齐转轴及滚垫接触位置。",
  },
  {
    id: "nhs-strength",
    name: "英国 NHS · 日常力量练习",
    url: nhsStrengthUrl,
    role: "核对椅子坐站、靠墙俯卧撑和哑铃弯举动作与稳定支撑要求。",
  },
  {
    id: "lf-row",
    name: "Life Fitness · Insignia 系列坐姿划船机",
    url: rowManualUrl,
    role: "核对配重式坐姿划船机的器械类别与外形，本机调节依实际型号。",
  },
  {
    id: "lf-treadmill",
    name: "Life Fitness · 跑步机急停装置",
    url: treadmillSafetyUrl,
    role: "核对特定 Atmos 型号的停止键与安全夹。现场以本人使用机型为准。",
  },
  {
    id: "mayo-row",
    name: "Mayo Clinic · 坐姿器械划船",
    url: "https://www.mayoclinic.org/healthy-lifestyle/fitness/multimedia/seated-row/vid-20084688",
    role: "核对平稳坐姿、向后拉和控制送回的动作方向。",
  },
  {
    id: "mayo-leg",
    name: "Mayo Clinic · 坐姿器械腿举",
    url: "https://www.mayoclinic.org/healthy-lifestyle/fitness/multimedia/leg-press/vid-20084684",
    role: "核对坐姿腿推的发力方向、膝盖与脚尖方向以及控制回程。",
  },
  {
    id: "wger-walk",
    name: "wger · Walking",
    url: "https://wger.de/api/v2/exerciseinfo/1104/?format=json",
    role: "核对英文名称、动作编号 1104 和徒手分类。条目标注 CC BY-SA 4.0。",
  },
  {
    id: "wger-press",
    name: "wger · Chest Press",
    url: "https://wger.de/api/v2/exerciseinfo/129/?format=json",
    role: "核对动作名称和编号 129。条目署名 wger.de，标注 CC BY-SA 3.0。",
  },
  {
    id: "who-activity",
    name: "WHO 身体活动和久坐行为指南",
    url: "https://www.who.int/publications/i/item/9789240015128",
    role: "提供一般人群从少量活动起步、循序增加的公共卫生背景。",
  },
  {
    id: "cdc-talk",
    name: "CDC 成人活动强度说明",
    url: "https://www.cdc.gov/physical-activity-basics/adding-adults/what-counts.html",
    role: "用说话时的呼吸感受理解相对强度。本次步行可自行放慢。",
  },
  {
    id: "life-fitness",
    name: "Life Fitness 原厂推胸器械资料",
    url: "https://support.lifefitness.com/hc/en-us/articles/360043013933-Life-Fitness-Insignia-Series-Strength-Owner-s-Manual",
    role: "供核对 Insignia 系列具体型号。现场调节和回位须依本机铭牌与说明书。",
  },
  {
    id: "acsm-strength",
    name: "ACSM 2026 健康成人抗阻训练立场声明",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823/",
    role: "界定健康成人研究范围，支持按经验和能力调整阻力训练。",
  },
  {
    id: "cuny-training",
    name: "CUNY 开放教材 · 抗阻训练编排",
    url: "https://cuny.manifoldapp.org/read/introduction-to-exercise-science-for-fitness-professionals-6d99a763-85bb-4c6a-bf07-32da4448ea60/section/1614ea7b-08b7-4ba3-9947-ebb4820d8a9c",
    role: "教练教育背景。教材注明 CC BY 4.0，例外内容依其单独标注。",
  },
  {
    id: "acsm-screen",
    name: "ACSM 运动前筛查共识",
    url: "https://pubmed.ncbi.nlm.nih.gov/26473759/",
    role: "说明活动习惯、当前症状或相关疾病及计划强度对运动前筛查的作用。",
  },
  {
    id: "aha-warning",
    name: "美国心脏协会 · 需要紧急求助的警示信号",
    url: "https://www.heart.org/en/health-topics/heart-attack/warning-signs-of-a-heart-attack",
    role: "用于训练中出现不明原因胸部压迫或疼痛等警示信号时的停练和求助提示。",
  },
];
