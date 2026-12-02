const prompts = {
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
export const safetyChecks = [
  [
    "urgent",
    /(?:胸(?:口|部)?|心口)(?:感觉|突然|有点|有些|有|一阵|很|好|非常|剧烈){0,2}(?:剧痛|压迫|疼|痛|(?:发)?闷)|晕厥|昏厥|昏倒|晕倒|呼吸困难|喘不(?:上|过)(?:来)?气|气短|上气不接下气/,
  ],
  ["urgent", /\b(?:chest (?:pain|pressure|tightness)|short(?:ness)? of breath|difficulty breathing|(?:passed|passing) out|fainted|fainting)\b/i],
  [
    "injury",
    /刺痛|锐痛|扭伤|拉伤|受伤|新伤|肿胀|新(?:发|的)?(?:疼|痛)|疼痛加重|(?:膝|肩|腰|手腕|关节|脚踝).{0,3}(?:疼|痛|肿)/,
  ],
  ["injury", /\b(?:sharp pain|sprain(?:ed)?|swelling|swollen|new injury)\b/i],
  [
    "change",
    /熬夜|发烧|发热|生病|加班|改期|没睡好|没睡够|睡眠不足|赶时间|时间(?:紧|不够|只剩)|临时有事|特别累|很累|疲劳/,
  ],
];
export const postureWords = {
  "rounded-shoulders": /圆肩|含胸|肩膀.{0,3}(?:前扣|内扣)/,
  "forward-head": /头(?:部)?前(?:伸|倾)|头.{0,4}往前伸/,
  "anterior-pelvic-tilt": /骨盆前倾|腰.{0,4}往前挺/,
  "uneven-shoulders": /高低肩|两肩高度/,
  "knee-valgus": /膝(?:盖)?(?:内扣|外翻)|膝盖.{0,4}向内靠/,
};
export const contextChecks = [
  [
    "growth",
    /阶段|成长(?:路径|进度)|升级(?!重量|负荷|档位)|适应期|巩固期|分化期/,
  ],
  ["posture", /体态|姿态|动作自检/],
  ...Object.values(postureWords).map((pattern) => ["posture", pattern]),
  ["gaps", /短板|薄弱|补齐|补哪|哪些.{0,6}(?:维度|练得少|练到)|五维/],
];
const checks = [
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
function grams(q) {
  const chars = Array.from(
    q
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[^\p{L}\p{N}]+/gu, ""),
  );
  return new Set([...chars, ...chars.slice(1).map((c, i) => chars[i] + c)]);
}
const examples = Object.entries(prompts).flatMap(([id, rows]) =>
  rows.map((text) => ({ id, words: grams(text) })),
);
export function isTopic(input) {
  return Object.hasOwn(prompts, input);
}
export function routeQuestion(question) {
  const direct = checks.find(([, test]) => test.test(question));
  if (direct) return direct[0];
  if (question.trim().length < 2) return;
  const query = grams(question);
  let best = 0,
    id;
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
