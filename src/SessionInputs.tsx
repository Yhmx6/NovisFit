import { useEffect, useState, useSyncExternalStore } from "react";
import { Timer } from "lucide-react";
import { feedback } from "./common";
import type { LoggedSet, Session } from "./coach";
import {
  companionStyles,
  restCompanion,
  type CompanionStyle,
} from "./restCompanion";
import {
  readCompanionStyle,
  setCompanionStyle,
  subscribeRestPreferences,
} from "./restPreferences";
import "./rest-companion.css";

function useCompanionStyle() {
  return useSyncExternalStore(
    subscribeRestPreferences,
    readCompanionStyle,
    () => "encouraging" as const,
  );
}

function StyleChoice({ style }: { style: CompanionStyle }) {
  return (
    <label className="companion-style">
      休息陪伴风格
      <select
        value={style}
        onChange={(event) =>
          setCompanionStyle(event.target.value as CompanionStyle)
        }
      >
        {Object.entries(companionStyles).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CompanionStyleSetting() {
  return <StyleChoice style={useCompanionStyle()} />;
}

interface RestDetails {
  session: Session;
  set: LoggedSet;
  nextTarget: string;
  durationSeconds: number;
  skipped: boolean;
  onExtend: () => void;
  onReady: () => void;
  pending: boolean;
}

export function RestClock({
  until,
  companion,
}: {
  until: number;
  companion?: RestDetails;
}) {
  const [now, setNow] = useState(Date.now);
  const skipped = companion?.skipped ?? false;
  const [folded, setFolded] = useState(skipped);
  const style = useCompanionStyle();
  useEffect(() => {
    if (skipped) return;
    let timer: ReturnType<typeof setInterval>;
    const update = () => {
      const time = Date.now();
      setNow(time);
      if (time >= until) clearInterval(timer);
    };
    if (Date.now() < until) timer = setInterval(update, 500);
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("pageshow", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pageshow", update);
    };
  }, [until, skipped]);
  useEffect(() => {
    if (!skipped) {
      setFolded(false);
      return;
    }
    const timer = setTimeout(() => setFolded(true), 180);
    return () => clearTimeout(timer);
  }, [skipped]);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  const time = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
  const ended = "休息结束，按自己的感受决定下一步。";
  if (!companion)
    return (
      <div className="rest">
        <Timer size={17} />
        <span>{left ? "休息倒计时 " + time : ended}</span>
      </div>
    );
  const {
    session,
    set,
    nextTarget,
    durationSeconds,
    onExtend,
    onReady,
    pending,
  } = companion;
  if (
    (skipped && folded) ||
    session.status !== "active" ||
    session.stoppedFor ||
    set.pain !== "none"
  )
    return null;
  const copy = restCompanion(style, session, set.id);
  const duration = Math.max(durationSeconds, 1);
  return (
    <div
      className="rest-fold"
      data-skipped={skipped}
      aria-hidden={skipped || undefined}
      inert={skipped}
    >
      <div className="rest-fold-content">
        <section className="rest-companion" aria-label="组间休息">
          <div className="rest-heading">
            <div role="timer" aria-live="off" className="rest-time">
              {left ? (
                <>
                  <span>
                    <Timer size={16} /> 休息倒计时
                  </span>{" "}
                  <strong>{time}</strong>
                </>
              ) : (
                ended
              )}
            </div>
            <StyleChoice style={style} />
          </div>
          <progress
            className="rest-meter"
            value={Math.max(0, duration - left)}
            max={duration}
            aria-label="休息进度"
          />
          {copy && (
            <div className="rest-companion-copy">
              <p>{copy.message}</p>
              {copy.tip && <p>{copy.tip}</p>}
            </div>
          )}
          <p className="rest-next">
            <strong>下一组</strong> · {nextTarget}
          </p>
          <div className="rest-actions">
            <button
              type="button"
              className="secondary"
              disabled={pending}
              onClick={onExtend}
            >
              +30 秒
            </button>
            <button
              type="button"
              className="primary"
              disabled={pending}
              onClick={onReady}
            >
              准备好了
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

type Feel = keyof typeof feedback;
export function FeelInput({
  title,
  value,
  onChange,
}: {
  title: string;
  value: Feel | null;
  onChange: (feel: Feel) => void;
}) {
  return (
    <fieldset>
      <legend>{title}</legend>
      <div className="chips">
        {(Object.keys(feedback) as Feel[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={value === key}
            className={value === key ? "selected" : ""}
            onClick={() => onChange(key)}
          >
            {feedback[key]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
