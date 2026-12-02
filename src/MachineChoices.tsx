import { useEffect, useId, useRef, useState } from "react";
import { Check } from "lucide-react";
import { shortDate } from "./common";
import { activities, equipmentCatalog, type ActivityId } from "./knowledge";
import { EquipmentVisual } from "./EquipmentVisual";
import { PrescriptionPreview, type PreviewProps } from "./PrescriptionPreview";
import { SiteVerification } from "./SiteVerification";
import type { IntakeFieldsProps } from "./IntakeFields";
import type { CourseCandidate } from "./equipmentPlan";

function CompareRow({
  candidate,
  selected,
  preferred,
  select,
}: {
  candidate: CourseCandidate;
  selected: boolean;
  preferred: boolean;
  select: () => void;
}) {
  const activity = activities[candidate.id];
  const id = activity.equipmentId;
  const equipment = equipmentCatalog[id];
  const description = useId();
  return (
    <article
      className={"machine-compare-row" + (selected ? " selected" : "")}
      aria-label={equipment.name}
    >
      <div className="machine-illustration">
        <EquipmentVisual id={id} compact />
        <div className="machine-difficulty" id={description + "-difficulty"}>
          <b>{equipment.difficultyLabel}</b>
          <span>{equipment.difficultyNote}</span>
        </div>
      </div>
      <button
        type="button"
        className="machine-pick"
        aria-pressed={selected}
        disabled={!candidate.timeFits}
        aria-label={"本堂选择" + equipment.name}
        aria-describedby={[
          preferred ? description + "-rank" : "",
          description + "-target",
          description + "-difficulty",
          description + "-clue",
          description + "-why",
        ]
          .filter(Boolean)
          .join(" ")}
        onClick={select}
      >
        {preferred && (
          <span id={description + "-rank"} className="machine-recommendation">
            建议先看
          </span>
        )}
        <strong>
          {equipment.name}
          <span className="machine-choice-mark" aria-hidden="true">
            {selected ? <Check size={13} /> : candidate.timeFits ? "选择" : ""}
          </span>
        </strong>
        <span className="machine-target" id={description + "-target"}>
          {equipment.muscles}
        </span>
        <span className="machine-compare-clue" id={description + "-clue"}>
          {equipment.recognitionCue} · {equipment.setupHint}
        </span>
        <span className="machine-purpose" id={description + "-why"}>
          {candidate.timeFits
            ? (candidate.personalReason ?? candidate.reason)
            : "本堂时间不足以完成操作核对和试做。"}
        </span>
      </button>
    </article>
  );
}

export function MachineChoices({
  draft,
  change,
  slot,
  confirmedLesson,
}: IntakeFieldsProps & PreviewProps) {
  const [compare, setCompare] = useState(false);
  const selectionHeading = useRef<HTMLHeadingElement>(null);
  const listHeading = useRef<HTMLHeadingElement>(null);
  const selected = slot.candidates.some((item) => item.id === slot.selected)
    ? slot.selected
    : null;
  const previous = useRef({ selected, compare });
  const activity = selected ? activities[selected] : null;
  const equipment = activity ? equipmentCatalog[activity.equipmentId] : null;
  const showChoices = slot.choiceRequired && (!selected || compare);
  const machines = slot.candidates.filter(
    (candidate) => candidate.group === "machine",
  );
  const fallback = slot.candidates.filter(
    (candidate) => candidate.group === "fallback" && candidate.timeFits,
  );
  const fallbackKinds = [
    ...new Set(
      fallback.map(({ id }) =>
        activities[id].loading === "freeweight"
          ? "哑铃"
          : activities[id].loading === "bodyweight"
            ? "徒手"
            : "步行",
      ),
    ),
  ].join("、");
  const currentCandidate = slot.candidates.find(
    (candidate) => candidate.id === selected,
  );
  useEffect(() => {
    if (
      previous.current.selected !== selected ||
      previous.current.compare !== compare
    ) {
      if (showChoices) listHeading.current?.focus();
      else selectionHeading.current?.focus();
      previous.current = { selected, compare };
    }
  }, [selected, compare, showChoices]);
  function choose(id: ActivityId | null) {
    setCompare(false);
    if (id === selected) return;
    const sessionChoices = { ...draft.sessionChoices };
    const sessionReadiness = { ...draft.sessionReadiness };
    if (id) sessionChoices[slot.date] = id;
    else delete sessionChoices[slot.date];
    delete sessionReadiness[slot.date];
    change({ sessionChoices, sessionReadiness });
  }
  return (
    <section
      className="equipment-fields date-machine-choices"
      aria-label="本堂器材选择"
    >
      <div className="equipment-course">
        <span>
          {shortDate(slot.date)} · {slot.title}
        </span>
        {showChoices ? (
          <h3 ref={listHeading} tabIndex={-1}>
            本堂选一台机器
          </h3>
        ) : (
          <h3 ref={selectionHeading} tabIndex={-1}>
            {selected === "walk" && slot.focus !== "aerobic"
              ? "轻松走 " + Math.min(15, draft.minutes ?? 15) + " 分钟热身"
              : activity?.name}
          </h3>
        )}
      </div>
      {showChoices && (
        <>
          <div className="machine-compare" aria-label="本课可选机器">
            {machines.map((candidate) => (
              <CompareRow
                key={candidate.id}
                candidate={candidate}
                selected={candidate.id === selected}
                preferred={
                  candidate.id ===
                  machines.find((option) => option.timeFits)?.id
                }
                select={() => choose(candidate.id)}
              />
            ))}
          </div>
          {selected && (
            <button
              type="button"
              className="textbtn intake-inline"
              onClick={() => setCompare(false)}
            >
              继续核对{equipment?.name}
            </button>
          )}
          {fallback.length > 0 && (
            <details
              className="machine-fallback"
              open={
                machines.every((candidate) => !candidate.timeFits) || undefined
              }
            >
              <summary>其他选择 · {fallbackKinds}</summary>
              <p>
                机器不合适时，可只改这堂课。先选练习，再核对它需要的现场条件。
              </p>
              {fallback.map((candidate) => {
                const card =
                  equipmentCatalog[activities[candidate.id].equipmentId];
                return (
                  <button
                    key={candidate.id}
                    type="button"
                    className="fallback-pick"
                    onClick={() => choose(candidate.id)}
                  >
                    <strong>仅本堂改为{activities[candidate.id].name}</strong>
                    <span className="fallback-difficulty">
                      {card.difficultyLabel} · {card.difficultyNote}
                    </span>
                    <span>{candidate.reason}</span>
                  </button>
                );
              })}
            </details>
          )}
        </>
      )}
      {!showChoices && selected && activity && equipment && (
        <>
          {slot.choiceRequired && (
            <div className="selected-machine">
              <p>
                <strong>本堂已选</strong> {equipment.name}
              </p>
              <div>
                <button
                  type="button"
                  className="textbtn"
                  onClick={() => setCompare(true)}
                >
                  重新比较器械
                </button>
                <button
                  type="button"
                  className="textbtn"
                  onClick={() => choose(null)}
                >
                  撤销本堂选择
                </button>
              </div>
            </div>
          )}
          {activity.equipmentId !== "walk" && (
            <section
              className={
                "equipment-reference" +
                (equipment.image || equipment.diagram ? " with-photo" : "")
              }
              aria-label={"辨认" + equipment.name}
            >
              <EquipmentVisual id={activity.equipmentId} />
              <div className="equipment-clues">
                <h4>{equipment.name}</h4>
                {equipment.clues.map((clue) => (
                  <p key={clue}>{clue}</p>
                ))}
                <a href={equipment.sourceUrl} target="_blank" rel="noreferrer">
                  查看参考说明（新窗口）
                </a>
              </div>
            </section>
          )}
          {currentCandidate && !currentCandidate.timeFits ? (
            <p>{slot.reason}</p>
          ) : (
            <>
              <PrescriptionPreview
                draft={draft}
                slot={slot}
                confirmedLesson={confirmedLesson}
              />
              <SiteVerification
                key={selected}
                draft={draft}
                change={change}
                id={activity.equipmentId}
                date={slot.date}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}
