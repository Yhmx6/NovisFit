import { useId } from "react";
import type { CoachState } from "./coach";
import { assessProfile, type AssessmentItem } from "./profileAssessment";
import "./AssessmentPanel.css";

interface AssessmentPanelProps {
  state: CoachState;
  day: string;
}

type Section = ReturnType<typeof assessProfile>["sections"][number];
const statusLabel = {
  recorded: "已记录",
  pending: "待核实",
  missing: "未提供",
};
const bodyOrder = [
  "weightKg",
  "bmi",
  "waistCm",
  "bodyFatPct",
  "sleepHours",
  "heightCm",
  "age",
  "sex",
];
const trainingOrder = [
  "goal",
  "health",
  "limitations",
  "recovery",
  "progression",
  "equipment",
];

function prioritize(items: AssessmentItem[], keys: string[]) {
  const rank = (id: string) => {
    const i = keys.indexOf(id);
    return i === -1 ? keys.length : i;
  };
  return [...items].sort((first, second) => rank(first.id) - rank(second.id));
}

function Metric({ item }: { item: AssessmentItem }) {
  const valuesDiffer =
    item.confirmedValue !== undefined &&
    item.draftValue !== undefined &&
    item.confirmedValue !== item.draftValue;
  return (
    <li className="assessment-metric" data-metric={item.id}>
      <div className="assessment-metric-title">
        <h4>{item.label}</h4>
        {item.status !== "recorded" && (
          <span className="assessment-state">{statusLabel[item.status]}</span>
        )}
      </div>
      {(!valuesDiffer ||
        (item.value !== item.confirmedValue &&
          item.value !== item.draftValue)) && (
        <strong className="assessment-value">{item.value}</strong>
      )}
      {valuesDiffer && (
        <dl className="assessment-versions">
          <div>
            <dt>已确认</dt>
            <dd>{item.confirmedValue}</dd>
          </div>
          <div>
            <dt>草稿</dt>
            <dd>{item.draftValue}</dd>
          </div>
        </dl>
      )}
      {item.change && <p className="assessment-change">{item.change}</p>}
      <p className="assessment-meaning">{item.meaning}</p>
      <p className="assessment-source">
        来源 · {item.source}
        {item.reference && (
          <>
            {" "}
            ·{" "}
            <a href={item.reference.url} target="_blank" rel="noreferrer">
              {item.reference.label}
            </a>
          </>
        )}
      </p>
    </li>
  );
}

function AssessmentGroup({ section }: { section: Section }) {
  const isBody = section.id === "body";
  const items = isBody
    ? prioritize(section.items, bodyOrder)
    : section.id === "training"
      ? prioritize(section.items, trainingOrder)
      : section.items;
  const recorded = items.filter((item) => item.status === "recorded");
  const pending = items.filter((item) => item.status === "pending");
  const visible = isBody
    ? [...recorded, ...pending]
    : [...recorded, ...pending].slice(0, 2);
  const remaining = items.filter((item) => !visible.includes(item));
  return (
    <section
      className={"assessment-group" + (isBody ? " assessment-body" : "")}
    >
      <h3>{section.title}</h3>
      {visible.length ? (
        <ul className="assessment-items">
          {visible.map((item) => (
            <Metric key={item.id} item={item} />
          ))}
        </ul>
      ) : (
        <p className="assessment-unfilled">
          {isBody
            ? "还没有可评估的身体指标。可以在建档时选填，也可以在身体测量中补录。"
            : section.id === "training"
              ? "目前还没有可用于评估的训练资料。"
              : "已有资料还不足以描述这部分画像。"}
        </p>
      )}
      {remaining.length > 0 && (
        <details className="assessment-extra">
          <summary>
            {remaining.every((item) => item.status === "missing")
              ? "查看未提供的项目"
              : "查看其余项目"}
            （{remaining.length}）
          </summary>
          <ul className="assessment-items">
            {remaining.map((item) => (
              <Metric key={item.id} item={item} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function PersonalOverview({
  sections,
  basis,
}: {
  sections: Section[];
  basis: string;
}) {
  const fields = sections.flatMap((section) => section.items);
  const find = (id: string) =>
    fields.find((item) => item.id === id && item.status === "recorded");
  const shown = [
    find("name"),
    find("goal"),
    find("experience") ?? find("machineExperience"),
  ].filter((item): item is AssessmentItem => item !== undefined);
  if (!shown.length) return null;
  return (
    <div className="assessment-overview">
      <p>本人概览 · {basis}</p>
      <dl>
        {shown.map((item) => (
          <div key={item.id} data-overview={item.id}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function AssessmentPanel({ state, day }: AssessmentPanelProps) {
  const titleId = useId();
  const hasInput = Boolean(
    state.onboarding ||
    state.plan ||
    state.profile ||
    state.measurements?.some((measurement) => measurement.day <= day) ||
    state.sessions?.some((session) => session.day <= day),
  );
  const assessment = assessProfile(state, day);
  const order: Section["id"][] = ["body", "training", "profile"];
  return (
    <section className="paper assessment-panel" aria-labelledby={titleId}>
      <header className="assessment-header">
        <h2 id={titleId}>画像与指标评估</h2>
        {hasInput && (
          <PersonalOverview
            sections={assessment.sections}
            basis={
              state.plan
                ? "已确认档案"
                : state.onboarding
                  ? "建档草稿"
                  : "原有档案"
            }
          />
        )}
        <p>
          {hasInput
            ? assessment.context
            : "这里还没有你的个人档案、身体测量或训练记录。完成建档或记下第一次测量后，就能查看自己的数值和评估依据。"}
        </p>
      </header>
      {hasInput &&
        order.map((id) => {
          const section = assessment.sections.find((group) => group.id === id);
          return section && <AssessmentGroup key={id} section={section} />;
        })}
    </section>
  );
}
