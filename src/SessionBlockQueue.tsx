import type { Session } from "./coach";
import { blockProgressSummary, nextPendingBlockIndex } from "./multiExercise";

function blockStatus(session: Session, id: string) {
  const status = session.blockStatuses?.[id] ?? "pending";
  if (status === "completed") return "已完成";
  if (status === "skipped") return "已跳过";
  if (session.status !== "active") return "未完成";
  return session.blocks?.[session.activeBlockIndex ?? 0]?.id === id
    ? "进行中"
    : "待练";
}

export function SessionBlockQueue({
  session,
  pending,
  canSwitch,
  onSelect,
}: {
  session: Session;
  pending: boolean;
  canSwitch: boolean;
  onSelect: (id: string, reason: "occupied" | "manual") => void;
}) {
  const blocks = session.blocks!;
  const current = session.activeBlockIndex ?? 0;
  const next = nextPendingBlockIndex(
    blocks,
    session.blockStatuses ?? {},
    current,
  );
  const { completed, skipped } = blockProgressSummary(session);
  return (
    <section className="session-queue" aria-label="本课动作队列">
      <header>
        <h3 tabIndex={-1}>本课动作队列</h3>
        <span>
          已完成 {completed} / {blocks.length} 项
          {skipped > 0 && " · 已跳过 " + skipped + " 项"}
        </span>
      </header>
      <progress
        aria-label="本课已处理动作"
        value={completed + skipped}
        max={blocks.length}
      />
      <ol>
        {blocks.map((block, index) => {
          const status = blockStatus(session, block.id);
          const label = (
            <>
              <span className="queue-position">第 {index + 1} 项</span>
              <strong>{block.title}</strong>
              <span className="queue-status">{status}</span>
            </>
          );
          return (
            <li
              key={block.id}
              aria-current={status === "进行中" ? "step" : undefined}
            >
              {status === "待练" && canSwitch ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onSelect(block.id, "manual")}
                >
                  {label}
                </button>
              ) : (
                <div>{label}</div>
              )}
            </li>
          );
        })}
      </ol>
      {canSwitch && next >= 0 && next !== current && (
        <button
          className="secondary"
          disabled={pending}
          onClick={() => onSelect(blocks[next].id, "occupied")}
        >
          这台机器在排队 · 先练下一项
        </button>
      )}
    </section>
  );
}

/** 按已记事实汇总；提前收尾或中途跳过也保留做过的部分。 */
export function SessionBlockSummary({ session }: { session: Session }) {
  if (!session.blocks || session.blocks.length < 2) return null;
  const actual = session.sets.filter((set) => set.reps > 0 || (set.minutes ?? 0) > 0);
  const strengthSets = actual.filter((set) => set.reps > 0);
  const minutes = actual.reduce(
    (sum, set) => sum + (set.minutes ?? 0),
    0,
  );
  return (
    <section className="session-block-summary" aria-label="整课实绩">
      <h3 tabIndex={-1}>整课实绩</h3>
      <p>
        力量共 {strengthSets.length} 组，其中正式组{" "}
        {strengthSets.filter((set) => set.phase === "work").length} 组
        {minutes > 0 && <> · 有氧 {Number(minutes.toFixed(1))} 分钟</>}
      </p>
      <ul>
        {session.blocks.map((block) => {
          const rows = actual.filter((set) => set.blockId === block.id);
          const dose =
            block.kind === "cardio"
              ? Number(
                  rows
                    .reduce((sum, set) => sum + (set.minutes ?? 0), 0)
                    .toFixed(1),
                ) + " 分钟"
              : rows.length + " 组";
          return (
            <li key={block.id}>
              <strong>{block.title}</strong>
              <span>
                {blockStatus(session, block.id)} · {dose}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
