export type EquipmentId =
  | "walk"
  | "treadmill"
  | "recumbent-bike"
  | "chest-press"
  | "pec-fly"
  | "seated-row"
  | "lat-pulldown"
  | "leg-press"
  | "leg-extension"
  | "chair"
  | "wall"
  | "dumbbells";

export interface EquipmentCard {
  name: string;
  difficulty: 1 | 2 | 3;
  difficultyLabel: string;
  difficultyNote: string;
  muscles: string;
  setupHint: string;
  recognitionCue: string;
  clues: string[];
  image?: string;
  imageAlt?: string;
  diagram?: string;
  diagramAlt?: string;
  sourceUrl: string;
  requiresSetup: boolean;
}

export const nhsStrengthUrl =
  "https://www.nhs.uk/live-well/exercise/strength-exercises/";
export const treadmillSafetyUrl =
  "https://support.lifefitness.com/hc/en-us/articles/42814055083031-Life-Fitness-Atmos-Treadmill-How-to-Use-the-Emergency-Stop-and-Prevent-Child-Use";
export const rowManualUrl =
  "https://www.lifefitness.com/en-us/catalog/strength-training/selectorized/insignia-series-row";
export const insigniaManualUrl =
  "https://support.lifefitness.com/hc/en-us/articles/360043013933-Life-Fitness-Insignia-Series-Strength-Owner-s-Manual";
export const recumbentBikeUrl =
  "https://www.lifefitness.com/en-us/catalog/cardio/bikes-indoor-cycles/activate-series-lifecycle%C2%AE-recumbent-exercise-bike";
export const pecFlyUrl =
  "https://www.lifefitness.com/en-gb/catalog/strength-training/selectorized/insignia-series-pectoral-fly-rear-deltoid";
const difficultyLabels = {
  1: "⭐ 极易上手",
  2: "⭐⭐ 进阶可控",
  3: "⭐⭐⭐ 自由动作",
} as const;

function difficulty(level: EquipmentCard["difficulty"], note: string) {
  return {
    difficulty: level,
    difficultyLabel: difficultyLabels[level],
    difficultyNote: note,
  };
}

export function compareEquipmentDifficulty(a: EquipmentId, b: EquipmentId) {
  return equipmentCatalog[a].difficulty - equipmentCatalog[b].difficulty;
}

export const equipmentCatalog: Record<EquipmentId, EquipmentCard> = {
  walk: {
    name: "平坦走道",
    ...difficulty(1, "只需选平地，步速自己定。"),
    muscles: "轻松步行，练习持续活动",
    setupHint: "只需核对地面和路线",
    recognitionCue: "平整、可安全往返的路面",
    diagram: "/equipment/diagrams/walk.svg",
    diagramAlt: "平坦步道和转身空间的线描示意",
    image: "/equipment/walk.webp",
    imageAlt: "公园草地间可往返的平整铺装步道",
    clues: ["选能安全往返的平地，转身处有空间，地面干燥。"],
    sourceUrl:
      "https://www.cdc.gov/physical-activity-basics/adding-adults/what-counts.html",
    requiresSetup: false,
  },
  treadmill: {
    name: "跑步机",
    ...difficulty(2, "跑带会动，须会调速急停。"),
    muscles: "步行耐力",
    setupHint: "需会调速度、按停及使用急停装置",
    recognitionCue: "连续跑带、两侧踏边和控制台",
    clues: [
      "连续跑带、两侧固定踏边和面前的控制台。",
      "能找到眼前机器的停止键，并会按铭牌使用急停夹。",
    ],
    diagram: "/equipment/diagrams/treadmill.svg",
    diagramAlt: "连续跑带、扶手和控制台的线描示意",
    image: "/equipment/treadmill.webp",
    imageAlt: "跑步机的控制台、扶手和连续跑带",
    sourceUrl: treadmillSafetyUrl,
    requiresSetup: true,
  },
  "chest-press": {
    name: "配重式坐姿推胸机",
    ...difficulty(1, "靠背支撑，沿固定轨道前推。"),
    muscles: "胸肌、上臂后侧",
    setupHint: "调座椅和配重插销",
    recognitionCue: "靠背两侧有向前推的握把",
    clues: [
      "机身标有 Chest Press 或推胸，坐下后背靠垫子。",
      "两侧握把向前推，配重片用插销选择。",
    ],
    diagram: "/equipment/diagrams/chest-press.svg",
    diagramAlt: "坐姿推胸机的靠背、前推握把和配重塔示意",
    image: "/equipment/chest-press.webp",
    imageAlt: "坐姿推胸机的靠背、两侧推柄和旁边的配重片",
    sourceUrl: insigniaManualUrl,
    requiresSetup: true,
  },
  "seated-row": {
    name: "配重式坐姿划船机",
    ...difficulty(1, "坐稳后沿握把轨道向后拉。"),
    muscles: "背部和屈肘肌群",
    setupHint: "调座椅、胸垫和配重",
    recognitionCue: "坐垫前方有一对能拉回的握把",
    diagram: "/equipment/diagrams/seated-row.svg",
    diagramAlt: "坐姿划船机的座位、前方握把和配重塔示意",
    image: "/equipment/seated-row.webp",
    imageAlt: "配重式坐姿划船机的座垫、胸垫、前方握把和插销配重塔",
    clues: [
      "找机身标有 Row 或坐姿划船的力量器械，固定座椅前方有握把。",
      "面向握把，拉动时配重片升起。若看到长滑轨和风扇，那是有氧划船器。",
    ],
    sourceUrl: rowManualUrl,
    requiresSetup: true,
  },
  "leg-press": {
    name: "插销配重坐姿腿举机",
    ...difficulty(1, "背靠座椅，沿踏板轨道蹬出。"),
    muscles: "臀部、大腿前侧",
    setupHint: "核对起始位置和插销",
    recognitionCue: "靠背前方有可踩双脚的宽踏板",
    diagram: "/equipment/diagrams/leg-press.svg",
    diagramAlt: "坐姿腿举机的宽踏板、靠背和配重塔示意",
    image: "/equipment/leg-press.webp",
    imageAlt: "坐姿腿举机前方的大踏板、后方靠背和中央插销配重塔",
    clues: [
      "机身标有 Seated Leg Press 或坐姿腿举，坐垫前方有可放双脚的宽踏板。",
      "查看配重插销和本机调节标记。本课只使用坐姿插销式机型。",
    ],
    sourceUrl: insigniaManualUrl,
    requiresSetup: true,
  },
  chair: {
    name: "稳固的椅子",
    ...difficulty(1, "椅面帮你找到坐回的位置。"),
    muscles: "臀腿及日常起身能力",
    setupHint: "只需合适高度和无滚轮稳固座椅",
    recognitionCue: "四脚着地、没有滑轮",
    diagram: "/equipment/diagrams/chair.svg",
    diagramAlt: "稳固四脚座椅的线描示意",
    image: "/equipment/chair.webp",
    imageAlt: "一张有靠背、四脚、无轮的椅子",
    clues: [
      "椅面能坐稳，座高适合双脚平放。选择无滚轮的稳固椅子，周围留出起身空间。",
    ],
    sourceUrl: nhsStrengthUrl,
    requiresSetup: false,
  },
  wall: {
    name: "稳固墙面",
    ...difficulty(1, "双手撑墙，站近就能省力。"),
    muscles: "胸部、上臂后侧",
    setupHint: "以站墙距离调轻重",
    recognitionCue: "可平放双手的牢固墙面",
    diagram: "/equipment/diagrams/wall.svg",
    diagramAlt: "双手撑墙练习位置的线描示意",
    image: "/equipment/wall.webp",
    imageAlt: "一位示范者面向墙面、双手撑墙站立",
    clues: ["选择伸手可及的稳固墙面，手掌能够压实；双脚所站的地面干燥防滑。"],
    sourceUrl: nhsStrengthUrl,
    requiresSetup: false,
  },
  dumbbells: {
    name: "哑铃",
    ...difficulty(3, "双手持铃，动作轨迹自己控制。"),
    muscles: "本课用于上臂屈肘",
    setupHint: "核对单只重量，需自行控制轨迹",
    recognitionCue: "单手短柄的两端有配重",
    clues: [
      "中间是单手可握的短柄，两端固定或锁紧。",
      "看清每只哑铃标出的重量和单位。",
    ],
    diagram: "/equipment/diagrams/dumbbells.svg",
    diagramAlt: "成对哑铃短握柄和两端配重的线描示意",
    image: "/equipment/dumbbells.webp",
    imageAlt: "并放的一对哑铃，短握柄连接两端配重",
    sourceUrl: nhsStrengthUrl,
    requiresSetup: false,
  },
  "recumbent-bike": {
    name: "卧式固定单车",
    ...difficulty(1, "有靠背，坐稳后轻踩即可。"),
    muscles: "坐姿骑行耐力",
    setupHint: "调座椅前后与阻力，需会停机",
    recognitionCue: "低位靠背座椅，踏板在身前",
    clues: [
      "找有靠背的低位座椅和前方两只脚踏板，车体固定在地面。",
      "按本机图示锁好座椅，核对踏板、阻力和停止方式。",
    ],
    diagram: "/equipment/diagrams/recumbent-bike.svg",
    diagramAlt: "带靠背座椅、前置踏板和控制台的卧式单车示意",
    image: "/equipment/recumbent-bike.webp",
    imageAlt: "带低位靠背座椅、前置脚踏板和显示台的卧式固定单车",
    sourceUrl: recumbentBikeUrl,
    requiresSetup: true,
  },
  "pec-fly": {
    name: "配重式坐姿夹胸机",
    ...difficulty(2, "须选对模式并调好力臂起点。"),
    muscles: "胸肌",
    setupHint: "核对夹胸模式、座高和起始角度",
    recognitionCue: "坐垫两侧有向中间合拢的力臂",
    clues: [
      "找 Pectoral Fly、Chest Fly 或夹胸标记，座椅两侧的力臂向身前合拢。",
      "双功能机需确认夹胸模式、靠背方向及力臂起点；不熟悉请现场示范。",
    ],
    diagram: "/equipment/diagrams/pec-fly.svg",
    diagramAlt: "坐姿夹胸机的侧方夹合力臂和靠背示意",
    image: "/equipment/pec-fly.webp",
    imageAlt: "坐姿夹胸机的两侧夹合力臂、靠背座椅和配重机构",
    sourceUrl: pecFlyUrl,
    requiresSetup: true,
  },
  "lat-pulldown": {
    name: "配重式高位下拉机",
    ...difficulty(2, "须调好腿垫，稳稳取放拉杆。"),
    muscles: "背阔肌和屈肘肌群",
    setupHint: "须调压腿垫，确认上方握把与插销",
    recognitionCue: "头顶上方有握把，坐垫处有压腿垫",
    clues: [
      "找 Lat Pulldown 或高位下拉标记，上方有握把或横杆，下方有坐垫与压腿垫。",
      "核对坐姿、压腿垫和配重插销。按具体型号领取、放回握把。",
    ],
    diagram: "/equipment/diagrams/lat-pulldown.svg",
    diagramAlt: "上方下拉握把和坐姿压腿垫示意",
    image: "/equipment/lat-pulldown.webp",
    imageAlt: "坐姿高位下拉机的高位握把、座椅与压腿垫",
    sourceUrl: insigniaManualUrl,
    requiresSetup: true,
  },
  "leg-extension": {
    name: "配重式坐姿腿屈伸机",
    ...difficulty(2, "须对齐膝部转轴并调好滚垫。"),
    muscles: "大腿前侧（股四头肌）",
    setupHint: "须对齐膝部转轴，调小腿滚垫位置",
    recognitionCue: "坐椅前方有横向小腿滚垫",
    clues: [
      "找 Leg Extension 或腿屈伸标记，坐好后小腿前方有可抬起的滚垫。",
      "核对座椅起始位置、膝部转轴、滚垫和配重插销；腿弯举的受力方向不同。",
    ],
    diagram: "/equipment/diagrams/leg-extension.svg",
    diagramAlt: "坐姿腿屈伸机的座位和小腿滚垫示意",
    image: "/equipment/leg-extension.webp",
    imageAlt: "坐姿腿屈伸机的靠背、膝部转轴和小腿前方滚垫",
    sourceUrl: insigniaManualUrl,
    requiresSetup: true,
  },
};
