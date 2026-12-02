import { shortDate } from "./common";
import { previewEquipmentLesson, type EquipmentSlot } from "./equipmentPlan";
import { activities, equipmentCatalog } from "./knowledge";
import { postureCueForActivity } from "./intakePreferences";
import type { OnboardingDraft, PlannedDay } from "./planning";

export interface PreviewProps {
  draft: OnboardingDraft;
  slot: EquipmentSlot;
  confirmedLesson?: PlannedDay | null;
}

const startingInstructions = {
  selectorized:
    "按这台机器的标识选可控轻档，先试一组。动作平稳、有余力时再沿用这一档。最低档也吃力或动作不稳，就先收尾。",
  freeweight:
    "拿两只等重轻哑铃试一组，按单只重量记录。能稳稳举起、慢慢放下，再沿用这对哑铃。",
  bodyweight:
    "先用自身体重试一组，选能站稳、能控制回程的位置。动作吃力或不稳时就先停下。",
  time: "从能轻松交谈的节奏开始，按实际完成的分钟记录。",
};
const walkingChecks = [
  "先看好往返路线，选择地面干燥、转身有空间的平地。",
  "用自然步幅走，保持能轻松说话的节奏。",
];

export function PrescriptionPreview({
  draft,
  slot,
  confirmedLesson,
}: PreviewProps) {
  if (!slot.selected) return null;
  const confirmedMain =
    confirmedLesson?.items.find((item) => item.kind !== "warmup") ??
    confirmedLesson?.items[0];
  const lesson =
    confirmedLesson?.date === slot.date &&
    confirmedMain?.exerciseId === slot.selected
      ? confirmedLesson
      : previewEquipmentLesson(draft, slot);
  if (!lesson) return null;
  const activity = activities[slot.selected];
  const equipment = equipmentCatalog[activity.equipmentId];
  const checks = activity.steps.length ? activity.steps : walkingChecks;
  const postureCue = postureCueForActivity(
    draft.postureConcerns,
    slot.selected,
  );
  const timed = activity.kind === "time";
  const completion = timed
    ? "保持能交谈的体感，完成参考时长即达到本堂目标。提前停下也可以，保存实际分钟。"
    : lesson.items.some((item) => item.kind === "work")
      ? "试做顺畅后，按上面的正式组数，在每组参考次数内平稳做完并记录。只完成试做也能收尾，按实际次数和感受保存。"
      : "本次先熟悉动作，能平稳完成试做，记下实际次数和感受就可以收尾。";
  return (
    <section className="equipment-prescription" aria-label="本堂执行处方预览">
      <h4>{shortDate(lesson.date)} · 这堂课怎么练</h4>
      <p>
        {equipment.difficultyLabel} · {equipment.difficultyNote}
      </p>
      <p>
        预计约 {lesson.minutes} 分钟，可用时间上限 {lesson.budgetMinutes} 分钟。
      </p>
      <dl>
        <dt>{timed ? "起步体感" : "怎样选起始负荷"}</dt>
        <dd>{startingInstructions[activity.loading]}</dd>
        <dt>本堂参考目标</dt>
        <dd>
          <ul>
            {lesson.items.map((item) => (
              <li key={item.id}>
                {item.title} ·{" "}
                {item.reps
                  ? `${item.sets} 组 · 每组 ${item.reps.join("–")} 次`
                  : `${item.minutes} 分钟`}
              </li>
            ))}
          </ul>
        </dd>
        <dt>动作自检</dt>
        <dd>
          <ul>
            {checks.slice(0, 3).map((cue) => (
              <li key={cue}>{cue}</li>
            ))}
          </ul>
          {postureCue && (
            <p className="posture-cue">你关注的体态 · {postureCue}</p>
          )}
        </dd>
        <dt>怎样算达成</dt>
        <dd>{completion}</dd>
      </dl>
    </section>
  );
}
