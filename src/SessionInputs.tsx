import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { feedback } from "./common";

export function RestClock({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (Date.now() >= until) return;
    const id = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= until) clearInterval(id);
    }, 500);
    return () => clearInterval(id);
  }, [until]);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <div className="rest">
      <Timer size={17} />
      <span>
        {left
          ? "休息倒计时 " +
            Math.floor(left / 60) +
            ":" +
            String(left % 60).padStart(2, "0")
          : "休息结束，按自己的感受决定下一步。"}
      </span>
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
