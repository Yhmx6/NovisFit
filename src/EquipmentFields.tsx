import { useState } from "react";
import { shortDate } from "./common";
import { activities, equipmentCatalog, type ActivityId } from "./knowledge";
import { EquipmentVisual } from "./EquipmentVisual";
import { compareEquipmentDifficulty } from "./equipmentCatalog";
import { PrescriptionPreview, type PreviewProps } from "./PrescriptionPreview";
import type { IntakeFieldsProps } from "./IntakeFields";
import { SiteVerification } from "./SiteVerification";
import { MachineChoices } from "./MachineChoices";
import "./equipment-fields.css";

function ConfirmResource({
  draft,
  change,
  slot,
  confirmedLesson,
}: IntakeFieldsProps & PreviewProps) {
  const [alternative, setAlternative] = useState<ActivityId | "">("");
  const chosenAlternative = draft.sessionAlternatives?.[slot.date];
  const selected =
    chosenAlternative && slot.alternatives.includes(chosenAlternative)
      ? chosenAlternative
      : slot.primary;
  const activity = activities[selected];
  const id = activity.equipmentId;
  const card = equipmentCatalog[id];
  const picture = id !== "walk" && (card.diagram || card.image);
  const status = draft.siteReadiness?.[id];
  const alternatives = slot.alternatives
    .filter(
      (value) =>
        value !== selected &&
        (slot.timeFits || activities[value].kind === "time"),
    )
    .sort((a, b) =>
      compareEquipmentDifficulty(
        activities[a].equipmentId,
        activities[b].equipmentId,
      ),
    );
  function choose(value: ActivityId | null) {
    const sessionAlternatives = { ...draft.sessionAlternatives };
    if (value) sessionAlternatives[slot.date] = value;
    else delete sessionAlternatives[slot.date];
    setAlternative("");
    change({ sessionAlternatives });
  }
  return (
    <div className="equipment-fields">
      <div className="equipment-course">
        <span>
          {shortDate(slot.date)} · {slot.title}
        </span>
        <h3>
          {selected === "walk" &&
          (slot.focus === "familiarity" ||
            activities[slot.primary].kind === "reps")
            ? "轻松走 " + Math.min(15, draft.minutes ?? 15) + " 分钟热身"
            : activity.name}
        </h3>
        {selected !== slot.primary && (
          <p>
            本堂已同意改练{activity.name}。原安排是
            {activities[slot.primary].name}。
            <button
              type="button"
              className="textbtn"
              onClick={() => choose(null)}
            >
              恢复本堂原动作
            </button>
          </p>
        )}
      </div>
      {slot.timeFits && (
        <>
          <section
            className={"equipment-reference" + (picture ? " with-photo" : "")}
            aria-label={"辨认" + card.name}
          >
            {picture && <EquipmentVisual id={id} />}
            <div className="equipment-clues">
              <h4>{card.name}</h4>
              {card.clues.map((clue) => (
                <p key={clue}>{clue}</p>
              ))}
              {id !== "walk" && (
                <a href={card.sourceUrl} target="_blank" rel="noreferrer">
                  查看参考说明（新窗口）
                </a>
              )}
            </div>
          </section>
          <PrescriptionPreview
            draft={draft}
            slot={slot}
            confirmedLesson={confirmedLesson}
          />
          <SiteVerification draft={draft} change={change} id={id} />
        </>
      )}
      {!slot.timeFits && <p className="equipment-notice">{slot.reason}</p>}
      {alternatives.length > 0 &&
        (status === "needs-help" ||
          status === "unavailable" ||
          !slot.timeFits) && (
          <details className="equipment-substitute">
            <summary>只为这堂课选一个替代练习</summary>
            <p>
              当前方案的其它课次照原安排。选定后，还需要核对替代动作的场地或器械。
            </p>
            <label>
              替代练习
              <select
                value={alternative}
                onChange={(e) =>
                  setAlternative(e.target.value as ActivityId | "")
                }
              >
                <option value="">请选择</option>
                {alternatives.map((item) => (
                  <option key={item} value={item}>
                    {activities[item].name} ·{" "}
                    {
                      equipmentCatalog[activities[item].equipmentId]
                        .difficultyLabel
                    }
                  </option>
                ))}
              </select>
            </label>
            {alternative && (
              <p>
                {
                  equipmentCatalog[activities[alternative].equipmentId]
                    .difficultyNote
                }
              </p>
            )}
            {alternative === "dumbbell-curl" && slot.focus === "pull" && (
              <p>这一次会改练手臂屈肘，原定的划船练习留到以后再做。</p>
            )}
            {alternative === "walk" &&
              activities[slot.primary].kind === "reps" && (
                <p>这一次只记录步行活动。原定的力量练习仍保留在方案里。</p>
              )}
            <button
              type="button"
              className="secondary"
              disabled={!alternative}
              onClick={() => {
                if (alternative) choose(alternative);
              }}
            >
              {alternative
                ? "同意仅本次改为" + activities[alternative].name
                : "同意仅本次替代"}
            </button>
          </details>
        )}
    </div>
  );
}

export function EquipmentFields(props: IntakeFieldsProps & PreviewProps) {
  const Fields =
    props.draft.wizardVersion === 4 ? MachineChoices : ConfirmResource;
  return <Fields key={props.slot.date} {...props} />;
}
