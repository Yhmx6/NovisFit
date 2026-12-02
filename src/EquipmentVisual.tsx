import { useState } from "react";
import { ZoomIn } from "lucide-react";
import { equipmentCatalog, type EquipmentId } from "./knowledge";
import { Modal } from "./Modal";
import "./equipment-fields.css";

type Props = { id: EquipmentId; compact?: boolean };
type ImageKind = "diagram" | "photo";

function Visual({ id, compact = false }: Props) {
  const card = equipmentCatalog[id];
  const [preferred, setPreferred] = useState<ImageKind>("diagram");
  const [failed, setFailed] = useState<Partial<Record<ImageKind, boolean>>>({});
  const [enlarged, setEnlarged] = useState(false);
  const sources = { diagram: card.diagram, photo: card.image };
  const available = (kind: ImageKind) =>
    Boolean(sources[kind] && !failed[kind]);
  const other = (kind: ImageKind): ImageKind =>
    kind === "diagram" ? "photo" : "diagram";
  const current = available(preferred) ? preferred : other(preferred);
  if (!available(current))
    return (
      <a
        className="equipment-visual-fallback"
        href={card.sourceUrl}
        target="_blank"
        rel="noreferrer"
      >
        查看参考说明
      </a>
    );

  const alternate = other(current);
  const switchText = alternate === "diagram" ? "示意图" : "实拍";
  const alt = current === "diagram" ? card.diagramAlt : card.imageAlt;
  const image = (
    <img
      src={sources[current]}
      alt={alt ?? card.name}
      data-visual-kind={current}
      decoding="async"
      onError={() =>
        setFailed((previous) => ({ ...previous, [current]: true }))
      }
    />
  );
  const switchButton = available(alternate) && (
    <button
      type="button"
      className="equipment-visual-switch"
      aria-label={"看" + card.name + switchText}
      onClick={() => setPreferred(alternate)}
    >
      看{switchText}
    </button>
  );
  return (
    <div className={"equipment-visual" + (compact ? " compact" : "")}>
      <button
        type="button"
        className={compact ? "machine-thumbnail" : "equipment-photo"}
        aria-label={"放大" + card.name + "图片"}
        aria-haspopup="dialog"
        onClick={() => setEnlarged(true)}
      >
        {image}
        <span className="equipment-zoom" aria-hidden="true">
          <ZoomIn size={compact ? 14 : 17} />
        </span>
      </button>
      <div className="equipment-visual-legend">
        <span>{current === "diagram" ? "示意图" : "实拍"}</span>
        {switchButton}
      </div>
      {enlarged && (
        <Modal title={card.name} close={() => setEnlarged(false)}>
          <figure className="equipment-enlarged">
            {image}
            <div className="equipment-visual-legend">
              <span>{current === "diagram" ? "线描示意图" : "现场实拍"}</span>
              {switchButton}
            </div>
            <figcaption>{card.clues.join(" ")}</figcaption>
          </figure>
        </Modal>
      )}
    </div>
  );
}

export function EquipmentVisual(props: Props) {
  return <Visual key={props.id} {...props} />;
}
