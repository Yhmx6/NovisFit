import { useId } from "react";
import { equipmentCatalog, type EquipmentId } from "./knowledge";
import type { OnboardingDraft } from "./planning";
import type { IntakeFieldsProps } from "./IntakeFields";
type SiteStatus = NonNullable<OnboardingDraft["siteReadiness"]>[EquipmentId];
const readyLabels: Record<EquipmentId, string> = {
  walk: "我在现场看过，走道平坦、通畅，可以安全往返",
  treadmill: "我会在这台跑步机上起步、停止，并会使用本机急停装置",
  "chest-press": "我会按本机铭牌调节、锁定和回位，可以轻档试做",
  "seated-row": "我会按本机铭牌调节座椅、配重和回位，可以轻档试做",
  "leg-press": "我会按本机铭牌调节起始位置、配重和回位，可以轻档试做",
  "recumbent-bike": "我会按本机提示调节座椅、踩好脚踏，并会安全停止",
  "pec-fly": "我会按本机图示调节座椅、握把起点和配重，并能控制回位",
  "lat-pulldown": "我会调节压腿垫和配重，能安全取回并放回拉杆",
  "leg-extension": "我会依本机说明调好座椅、滚垫和配重，并能控制回位",
  chair: "我核对过座椅稳固、无滚轮，脚下和周围有空间",
  wall: "我核对过墙面稳固，脚下干燥防滑",
  dumbbells: "我已核对两只哑铃等重且锁紧，可以控制这对重量",
};

export function SiteVerification({
  draft,
  change,
  id,
  date,
}: IntakeFieldsProps & { id: EquipmentId; date?: string }) {
  const group = useId();
  const card = equipmentCatalog[id];
  const current = date ? draft.sessionReadiness?.[date] : null;
  const status = date
    ? current?.equipmentId === id
      ? current.status
      : undefined
    : draft.siteReadiness?.[id];
  const found =
    status === "found" || status === "needs-help" || status === "ready";
  function mark(value: NonNullable<SiteStatus>) {
    const siteReadiness = { ...draft.siteReadiness, [id]: value };
    // 保留旧画像中已经归档的其它器械。只有本人明确核实的现场状态参与本课。
    let equipment = draft.equipment;
    if (id === "walk" || id === "chest-press") {
      equipment = equipment.filter((old) => old !== id);
      if (value === "found" || value === "ready" || value === "needs-help")
        equipment = [
          ...equipment.filter((old) => old !== "none" && old !== "unknown"),
          id,
        ];
    }
    change({
      ...(date
        ? {
            sessionReadiness: {
              ...draft.sessionReadiness,
              [date]: { equipmentId: id, status: value },
            },
          }
        : {}),
      siteReadiness,
      equipment,
      ...(id === "chest-press"
        ? {
            machineReadiness:
              value === "ready"
                ? "ready"
                : value === "needs-help"
                  ? "needs-help"
                  : "unknown",
          }
        : {}),
    });
  }

  function option(label: string, checked: boolean, action: () => void) {
    return (
      <label className={"equipment-option" + (checked ? " is-selected" : "")}>
        <input type="radio" name={group} checked={checked} onChange={action} />
        <span>{label}</span>
      </label>
    );
  }

  return (
    <>
      <fieldset className="equipment-recognition">
        <legend>你在现场确认了吗？</legend>
        {card.requiresSetup
          ? option("我找到了这台" + card.name, found, () => mark("found"))
          : option(readyLabels[id], status === "ready", () => mark("ready"))}
        {option("现场没有，或暂时无法使用", status === "unavailable", () =>
          mark("unavailable"),
        )}
        {option("还没到馆，稍后确认", status === "unknown", () =>
          mark("unknown"),
        )}
      </fieldset>
      {card.requiresSetup && found && (
        <fieldset className="equipment-operation">
          <legend>你会操作眼前这台机器吗？</legend>
          <label className="equipment-option">
            <input
              type="radio"
              name={group + "-use"}
              checked={status === "ready"}
              onChange={() => mark("ready")}
            />
            <span>{readyLabels[id]}</span>
          </label>
          <label className="equipment-option">
            <input
              type="radio"
              name={group + "-use"}
              checked={status === "needs-help"}
              onChange={() => mark("needs-help")}
            />
            <span>操作还需核对，先请现场人员演示</span>
          </label>
        </fieldset>
      )}
    </>
  );
}
