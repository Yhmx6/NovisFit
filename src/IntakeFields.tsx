import type { OnboardingDraft } from "./planning";
import { weekdays } from "./common";
import { equipmentCatalog, type EquipmentId } from "./knowledge";
import { frequencyFit, goalProgress } from "./cycleReview";
import {
  bodyStatusLabels,
  postureConcernLabels,
  sleepQualityLabels,
  trainingPreferenceLabels,
  type PostureConcern,
} from "./intakePreferences";

export interface IntakeFieldsProps {
  draft: OnboardingDraft;
  change: (patch: Partial<OnboardingDraft>) => void;
}

const dailyActivity = {
  unspecified: "暂不确定",
  new: "一天多半坐着，平时活动较少",
  some: "偶尔散步、做家务或运动",
  regular: "平时经常走动、做体力活或运动",
  returning: "以前经常活动，最近减少了",
};
const machineExperience = {
  unspecified: "暂不确定",
  new: "没用过健身器械",
  assisted: "有人指导时用过",
  independent: "可以独立使用熟悉的器械",
};
const sexLabels = {
  unspecified: "暂不填写",
  female: "女",
  male: "男",
  other: "其他",
};
const health = {
  ready: "身体如常，可以自主做轻量活动",
  limited: "有活动限制或专业人员的建议",
  unwell: "现在有疼痛或身体不适",
  unsure: "暂不确定",
};
const limits = {
  "": "请选择",
  none: "没有已知活动限制",
  yes: "有活动限制或专业建议",
  unsure: "暂不确定",
};
const measures = {
  age: ["年龄（岁）", 1, 120],
  heightCm: ["身高（厘米）", 50, 250],
  weightKg: ["体重（公斤）", 15, 350],
  waistCm: ["腰围（厘米）", 20, 300],
  bodyFatPct: ["体脂率（%）", 1, 75],
  sleepHours: ["平均睡眠（小时）", 0, 24],
} as const;
function Measure({
  draft,
  change,
  field,
}: IntakeFieldsProps & { field: keyof typeof measures }) {
  const [label, min, max] = measures[field];
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={field === "age" ? 1 : "any"}
        inputMode={field === "age" ? "numeric" : "decimal"}
        value={draft[field] ?? ""}
        placeholder="可稍后填写"
        onChange={(event) => {
          const value =
            event.currentTarget.value === ""
              ? null
              : event.currentTarget.valueAsNumber;
          change({
            [field]: value,
            ...(field === "age" && value !== null ? { adult: null } : {}),
          });
        }}
      />
    </label>
  );
}

export function BodyFields({ draft, change }: IntakeFieldsProps) {
  const selectedConcerns = draft.postureConcerns ?? [];
  function toggleConcern(key: PostureConcern) {
    const remaining = selectedConcerns.filter((value) => value !== key);
    if (selectedConcerns.includes(key)) change({ postureConcerns: remaining });
    else if (key === "none" || key === "unsure")
      change({ postureConcerns: [key] });
    else
      change({
        postureConcerns: [
          ...remaining.filter(
            (value) => value !== "none" && value !== "unsure",
          ),
          key,
        ],
      });
  }
  return (
    <>
      <div
        className="intake-grid intake-baseline"
        role="group"
        aria-label="基本身体资料"
      >
        <Measure draft={draft} change={change} field="age" />
        <label>
          性别
          <select
            value={draft.sex ?? "unspecified"}
            onChange={(e) =>
              change({ sex: e.target.value as OnboardingDraft["sex"] })
            }
          >
            {Object.entries(sexLabels).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <Measure draft={draft} change={change} field="heightCm" />
        <Measure draft={draft} change={change} field="weightKg" />
      </div>
      <p className="intake-hint">
        年龄用于确认是否适用成人训练。性别、身高和体重可以稍后补。
      </p>
      {draft.age == null && (
        <details
          className="intake-disclosure"
          open={draft.adult !== null || undefined}
        >
          <summary>只确认是否成年</summary>
          <label>
            是否已满 18 岁
            <select
              value={draft.adult === null ? "" : String(draft.adult)}
              onChange={(e) =>
                change({
                  adult:
                    e.target.value === "" ? null : e.target.value === "true",
                })
              }
            >
              <option value="">稍后确认</option>
              <option value="true">已满 18 岁</option>
              <option value="false">未满 18 岁</option>
            </select>
          </label>
        </details>
      )}
      <div className="intake-grid">
        <label>
          平时的日常活动
          <select
            value={draft.experience}
            onChange={(e) =>
              change({
                experience: e.target.value as OnboardingDraft["experience"],
              })
            }
          >
            {Object.entries(dailyActivity).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          使用健身器械的经验
          <select
            value={draft.machineExperience ?? "unspecified"}
            onChange={(e) =>
              change({
                machineExperience: e.target
                  .value as OnboardingDraft["machineExperience"],
              })
            }
          >
            {Object.entries(machineExperience).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          今天的身体状态
          <select
            value={draft.health}
            onChange={(e) =>
              change({ health: e.target.value as OnboardingDraft["health"] })
            }
          >
            <option value="">请选择</option>
            {Object.entries(health).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          是否有活动限制或专业建议
          <select
            value={draft.limitationsStatus ?? ""}
            onChange={(e) =>
              change({
                limitationsStatus: e.target
                  .value as OnboardingDraft["limitationsStatus"],
              })
            }
          >
            {Object.entries(limits).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {(draft.limitationsStatus === "yes" ||
        Boolean(draft.limitations.trim())) && (
        <label>
          请写下活动限制或专业建议（选填）
          <textarea
            rows={2}
            maxLength={500}
            value={draft.limitations}
            onChange={(e) => change({ limitations: e.target.value })}
          />
        </label>
      )}
      <details className="intake-disclosure">
        <summary>体型自评与体态关注点（选填）</summary>
        <div className="intake-optional-fields">
          <label>
            你觉得自己的体型如何？
            <select
              value={draft.bodyStatus ?? "unspecified"}
              onChange={(e) =>
                change({
                  bodyStatus: e.target.value as OnboardingDraft["bodyStatus"],
                })
              }
            >
              {Object.entries(bodyStatusLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>你希望练习时多留意哪些姿势？（可多选）</legend>
            <div className="chips posture-choices">
              {(Object.keys(postureConcernLabels) as PostureConcern[]).map(
                (key) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={selectedConcerns.includes(key)}
                    className={selectedConcerns.includes(key) ? "selected" : ""}
                    onClick={() => toggleConcern(key)}
                  >
                    {postureConcernLabels[key]}
                  </button>
                ),
              )}
            </div>
          </fieldset>
          <p className="intake-copy">
            按自己的感受选就好，这些记录用于回看，也会帮助我提醒你留意相应的动作细节。
          </p>
        </div>
      </details>
      <details className="intake-disclosure">
        <summary>补充称呼、睡眠或训练顾虑（选填）</summary>
        <div className="intake-optional-fields">
          <label>
            怎么称呼你
            <input
              autoComplete="nickname"
              maxLength={60}
              value={draft.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          </label>
          <div className="intake-grid">
            <Measure draft={draft} change={change} field="sleepHours" />
            <label>
              近期睡眠质量
              <select
                value={draft.sleepQuality ?? "unspecified"}
                onChange={(e) =>
                  change({
                    sleepQuality: e.target
                      .value as OnboardingDraft["sleepQuality"],
                  })
                }
              >
                {Object.entries(sleepQualityLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            第一次训练有什么顾虑
            <input
              maxLength={500}
              value={draft.concerns ?? ""}
              onChange={(e) => change({ concerns: e.target.value })}
              placeholder="例如，怕不会调座椅"
            />
          </label>
          <label>
            有没有让你困扰的姿势、部位或动作
            <input
              maxLength={500}
              value={draft.movementDifficulty ?? ""}
              onChange={(e) => change({ movementDifficulty: e.target.value })}
            />
          </label>
        </div>
      </details>
    </>
  );
}

export function ProfileSummary({
  draft,
  edit,
}: {
  draft: OnboardingDraft;
  edit?: () => void;
}) {
  const rows: [string, string][] = [];
  if (draft.name.trim()) rows.push(["称呼", draft.name.trim()]);
  for (const [field, [label]] of Object.entries(measures)) {
    const value = draft[field as keyof typeof measures];
    if (value != null) rows.push([label, String(value)]);
  }
  if (draft.age == null)
    rows.push([
      "是否成年",
      draft.adult == null
        ? "待确认"
        : draft.adult
          ? "已满 18 岁"
          : "未满 18 岁",
    ]);
  if (draft.sex && draft.sex !== "unspecified")
    rows.push(["性别", sexLabels[draft.sex]]);
  if (draft.bodyStatus && draft.bodyStatus !== "unspecified")
    rows.push(["体型自评", bodyStatusLabels[draft.bodyStatus]]);
  if (draft.postureConcerns?.length)
    rows.push([
      "体态关注点",
      draft.postureConcerns.map((key) => postureConcernLabels[key]).join("、"),
    ]);
  if (draft.sleepQuality && draft.sleepQuality !== "unspecified")
    rows.push(["近期睡眠质量", sleepQualityLabels[draft.sleepQuality]]);
  rows.push(
    ["日常活动", dailyActivity[draft.experience]],
    ["器械经验", machineExperience[draft.machineExperience ?? "unspecified"]],
    ["身体状态", draft.health ? health[draft.health] : "待确认"],
    [
      "活动限制或专业建议",
      draft.limitations?.trim() ||
        (draft.limitationsStatus ? limits[draft.limitationsStatus] : "待确认"),
    ],
  );
  if (draft.concerns?.trim()) rows.push(["训练顾虑", draft.concerns.trim()]);
  if (draft.movementDifficulty?.trim())
    rows.push(["姿势或动作困扰", draft.movementDifficulty.trim()]);
  if (draft.walkFirstVisit) rows.push(["首访意愿", "第一次先走一走，熟悉场地"]);
  const siteLabels = {
    ready: "本人确认可用",
    found: "已找到，操作待确认",
    "needs-help": "需现场演示",
    unavailable: "暂不可用",
    unknown: "留待现场核对",
  };
  const conditions = Object.entries(draft.siteReadiness ?? {}).map(
    ([id, status]) =>
      equipmentCatalog[id as EquipmentId].name + " · " + siteLabels[status],
  );
  if (draft.wizardVersion === 4) {
    const lastAnswers = new Map<EquipmentId, string>();
    for (const [day, answer] of Object.entries(
      draft.sessionReadiness ?? {},
    ).sort(([a], [b]) => a.localeCompare(b))) {
      const equipment = equipmentCatalog[answer.equipmentId];
      if (equipment)
        lastAnswers.set(
          answer.equipmentId,
          day + " · " + equipment.name + " · " + siteLabels[answer.status],
        );
    }
    if (lastAnswers.size)
      rows.push([
        "各器材最近一次现场核对",
        [...lastAnswers.values()].join("\n"),
      ]);
  } else if (conditions.length)
    rows.push(["已核对的现场条件", conditions.join("\n")]);
  const priorEquipment = (draft.equipment ?? [])
    .filter((id) => id === "walk" || id === "chest-press")
    .filter((id) => !draft.siteReadiness?.[id])
    .map((id) => equipmentCatalog[id].name);
  const archived = [
    ...priorEquipment,
    ...(draft.customEquipment ?? []).map((s) => s.trim()).filter(Boolean),
  ];
  if (archived.length) rows.push(["曾归档的器材或场地", archived.join("、")]);
  return (
    <details className="intake-profile">
      <summary>已建立的个人画像</summary>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {edit && (
        <button type="button" className="textbtn" onClick={edit}>
          修改个人画像
        </button>
      )}
    </details>
  );
}

export const intakeGoals = {
  familiarize: "熟悉健身房",
  habit: "养成运动习惯",
  "fat-loss": "减脂与体重管理",
  muscle: "增加肌肉",
  strength: "提高力量",
  endurance: "改善耐力",
};
export function ScheduleFields({ draft, change }: IntakeFieldsProps) {
  const single = draft.planMode === "single";
  const renewal = draft.renewal;
  const showMeasures =
    draft.goalFocus === "fat-loss" ||
    draft.goalFocus === "muscle" ||
    draft.waistCm != null ||
    draft.bodyFatPct != null;
  const ownGoal =
    draft.goalStatement ||
    (draft.goalFocus === "custom" && draft.goalStatus === "stated"
      ? draft.goal
      : "");
  return (
    <>
      {renewal && (
        <section className="cycle-goal" aria-label="上一周期回顾">
          <h3>上一周期留下的反馈</h3>
          <p>
            之前每周安排 {renewal.previousFrequency} 次。
            {renewal.review?.progress &&
              "你觉得自己" + goalProgress[renewal.review.progress] + "。"}
            {renewal.review?.frequency &&
              "你对频次的反馈是「" +
                frequencyFit[renewal.review.frequency] +
                "」。"}
          </p>
          {renewal.review?.adjustment && (
            <p>你想调整的是「{renewal.review.adjustment}」。</p>
          )}
          {renewal.suggestedFrequency != null &&
            !single &&
            draft.frequency !== renewal.suggestedFrequency && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  change({ frequency: renewal.suggestedFrequency!, days: [] })
                }
              >
                采用每周 {renewal.suggestedFrequency} 次
              </button>
            )}
        </section>
      )}
      <fieldset className="cycle-goal-field">
        <legend>这个阶段，你最想做到什么？</legend>
        <div className="chips">
          {Object.entries(intakeGoals).map(([key, label]) => {
            const focus = key as keyof typeof intakeGoals;
            const active =
              draft.goalStatus === "stated" && draft.goalFocus === focus;
            return (
              <button
                type="button"
                key={focus}
                className={active ? "selected" : ""}
                aria-pressed={active}
                onClick={() =>
                  change({
                    goalFocus: focus,
                    goalStatus: "stated",
                    goal: ownGoal.trim() || label,
                    goalStatement: ownGoal,
                  })
                }
              >
                {label}
              </button>
            );
          })}
          <button
            type="button"
            className={draft.goalStatus !== "stated" ? "selected" : ""}
            aria-pressed={draft.goalStatus !== "stated"}
            onClick={() =>
              change({ goalFocus: "habit", goalStatus: "undecided", goal: "" })
            }
          >
            暂时说不清
          </button>
        </div>
      </fieldset>
      {draft.goalStatus !== "stated" && (
        <label className="checkrow intake-temporary">
          <input
            type="checkbox"
            checked={draft.goalStatus === "temporary-confirmed"}
            onChange={(e) =>
              change({
                goalStatus: e.target.checked
                  ? "temporary-confirmed"
                  : "undecided",
                goal: e.target.checked ? "熟悉健身房，建立规律运动习惯" : "",
                goalFocus: "habit",
              })
            }
          />
          先把「熟悉健身房，建立运动习惯」作为临时目标
        </label>
      )}
      <label>
        用自己的话写下目标（选填）
        <input
          aria-label="我的训练目标"
          maxLength={240}
          value={ownGoal}
          placeholder="例如，下次能自己来健身房"
          onChange={(e) => {
            const text = e.target.value;
            const focus =
              draft.goalStatus === "stated" ? draft.goalFocus : "custom";
            const preset = focus === "custom" ? "" : intakeGoals[focus];
            change({
              goalStatement: text,
              goal: text.trim() || preset,
              goalFocus: focus,
              goalStatus: text.trim() || preset ? "stated" : "undecided",
            });
          }}
        />
      </label>
      {showMeasures && (
        <details className="intake-disclosure">
          <summary>记录腰围或体脂，方便以后比较（选填）</summary>
          <div className="intake-grid">
            <Measure field="waistCm" draft={draft} change={change} />
            <Measure field="bodyFatPct" draft={draft} change={change} />
          </div>
        </details>
      )}
      <label className="checkrow">
        <input
          type="checkbox"
          checked={draft.walkFirstVisit ?? false}
          onChange={(e) => change({ walkFirstVisit: e.target.checked })}
        />
        第一堂只想在平地走走，熟悉场地
      </label>
      <div className="intake-grid">
        <label>
          先安排多久
          <select
            value={single ? "single" : "cycle"}
            onChange={(e) =>
              change({
                planMode: e.target.value as OnboardingDraft["planMode"],
              })
            }
          >
            <option value="single">先试一次</option>
            <option value="cycle">安排一个训练周期</option>
          </select>
        </label>
        <label>
          这次最多有多少时间（分钟）
          <input
            type="number"
            min="1"
            max="240"
            step="1"
            inputMode="numeric"
            value={draft.minutes ?? ""}
            placeholder="时长待定"
            onChange={(e) =>
              change({
                minutes: e.target.value === "" ? null : e.target.valueAsNumber,
              })
            }
          />
        </label>
        <label>
          {single ? "哪天练" : "开始日期"}
          <input
            type="date"
            value={draft.startDate}
            onChange={(e) => change({ startDate: e.target.value })}
          />
        </label>
        <label>
          通常方便的时段
          <select
            value={draft.timeSlot}
            onChange={(e) =>
              change({
                timeSlot: e.target.value as OnboardingDraft["timeSlot"],
              })
            }
          >
            <option value="flexible">时间灵活</option>
            <option value="morning">上午</option>
            <option value="afternoon">下午</option>
            <option value="evening">晚上</option>
          </select>
        </label>
      </div>
      {!single && (
        <>
          <div className="intake-grid">
            <label>
              周期长度（周）
              <input
                type="number"
                min="1"
                max="52"
                step="1"
                inputMode="numeric"
                value={draft.weeks || ""}
                onChange={(e) => change({ weeks: Number(e.target.value) })}
              />
            </label>
            <label>
              每周训练几天
              <select
                value={draft.frequency}
                onChange={(e) => change({ frequency: Number(e.target.value) })}
              >
                {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                  <option key={day} value={day}>
                    {day} 天
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset>
            <legend>
              通常哪几天有空（已选 {draft.days.length} / {draft.frequency} 天）
            </legend>
            <div className="chips weekchoices">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                const active = draft.days.includes(day);
                return (
                  <button
                    type="button"
                    key={day}
                    aria-pressed={active}
                    className={active ? "selected" : ""}
                    onClick={() =>
                      change({
                        days: active
                          ? draft.days.filter((d) => d !== day)
                          : [...draft.days, day],
                      })
                    }
                  >
                    周{weekdays[day]}
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={!draft.days.length}
                className={!draft.days.length ? "selected" : ""}
                onClick={() => change({ days: [] })}
              >
                星期待定
              </button>
            </div>
          </fieldset>
        </>
      )}
      <fieldset>
        <legend>偏好的训练形式</legend>
        <p className="intake-copy">
          走路、骑车属于有氧，推拉器械属于力量练习。下面是偏好的参考占比，下一步可以看到按你可用时间排出的实际课次。
        </p>
        <div className="intake-preference-choices">
          {(
            Object.keys(
              trainingPreferenceLabels,
            ) as OnboardingDraft["trainingPreference"][]
          ).map((key) => {
            const selected =
              (draft.trainingPreference ?? "unspecified") === key;
            return (
              <label
                key={key}
                className={selected ? "radiochoice chosen" : "radiochoice"}
              >
                <input
                  type="radio"
                  name="training-preference"
                  value={key}
                  checked={selected}
                  onChange={() => change({ trainingPreference: key })}
                />
                {trainingPreferenceLabels[key]}
              </label>
            );
          })}
        </div>
      </fieldset>
      <details className="intake-disclosure">
        <summary>训练强度和目标日期（选填）</summary>
        <div className="intake-optional-fields">
          <label>
            希望练到什么程度
            <select
              value={draft.intensityPreference ?? "gentle"}
              onChange={(e) =>
                change({
                  intensityPreference: e.target
                    .value as OnboardingDraft["intensityPreference"],
                })
              }
            >
              <option value="gentle">轻松起步</option>
              <option value="moderate">适中、能稳定完成</option>
              <option value="challenging">希望有一些挑战</option>
            </select>
          </label>
          <label>
            希望何时达成目标
            <input
              type="date"
              value={draft.goalDate ?? ""}
              onChange={(e) => change({ goalDate: e.target.value })}
            />
          </label>
        </div>
      </details>
    </>
  );
}
