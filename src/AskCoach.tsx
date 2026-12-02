import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Send } from "lucide-react";
import type { CoachState } from "./coach";
import {
  coachAnswer,
  routeQuestion,
  isTopic,
  type Answer,
  type CoachDestination,
} from "./coachAnswers";
const prompts = [
  "我今天该从哪开始？",
  "我该选什么重量？",
  "这周练得怎么样？",
  "现场两台器械怎么选？",
  "我目前处于哪个阶段，什么时候能升级？",
  "下周先补哪个薄弱维度？",
  "按我的体态关注点，动作怎么自检？",
  "熬夜、疲劳或临时有事怎么调？",
];
export function AskCoach({
  state,
  day,
  model,
  go,
}: {
  state: CoachState;
  day: string;
  model: string;
  go: (to: CoachDestination) => void;
}) {
  const [input, setInput] = useState(""),
    [thread, setThread] = useState<
      { question: string; answer: Answer; via: string }[]
    >([]);
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null),
    last = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (thread.length) last.current?.scrollIntoView({ block: "nearest" });
  }, [thread.length]);
  async function ask(q: string) {
    q = q.trim().slice(0, 350);
    if (!q || busy) return;
    setBusy(true);
    setInput("");
    let intent = routeQuestion(q),
      via = "离线知识与训练规则";
    const c = new AbortController();
    controller.current = c;
    const timeout = setTimeout(() => c.abort(), 22000);
    try {
      if (
        model &&
        intent !== "urgent" &&
        intent !== "injury" &&
        intent !== "change"
      ) {
        try {
          const r = await fetch("/api/coach/intent", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: c.signal,
            body: JSON.stringify({ question: q, model }),
          });
          if (r.ok) {
            const d = await r.json();
            if (typeof d.intent === "string" && isTopic(d.intent)) {
              intent = d.intent;
              via = "本机模型理解问题 · 本地训练规则作答";
            }
          }
        } catch {
          via = "本机模型未返回 · 离线知识与训练规则";
        }
      }
      setThread((v) => [
        ...v.slice(-11),
        { question: q, answer: coachAnswer(state, day, intent, q), via },
      ]);
    } finally {
      clearTimeout(timeout);
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void ask(input);
  }
  return (
    <div className="ask-coach">
      <p>
        可以问训练计划、现场器械和自己的实际记录。这里的回答会说明依据，改动计划由你确认。
      </p>
      {!thread.length && (
        <div className="coach-prompts">
          {prompts.map((q) => (
            <button
              key={q}
              className="secondary"
              disabled={busy}
              onClick={() => void ask(q)}
            >
              {q}
            </button>
          ))}
        </div>
      )}
      <div className="coach-messages" aria-live="polite">
        {thread.map((row, i) => (
          <section key={i}>
            <p className="asked">{row.question}</p>
            <div className="answered">
              <small>{row.via}</small>
              <h3>{row.answer.title}</h3>
              <p>{row.answer.body}</p>
              {row.answer.source && (
                <p>
                  <a
                    href={row.answer.source.url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {row.answer.source.name}
                  </a>
                </p>
              )}
              {row.answer.to && (
                <button className="linkbtn" onClick={() => go(row.answer.to!)}>
                  {row.answer.action}
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </section>
        ))}
        <div ref={last} />
      </div>
      <form className="ask-form" onSubmit={submit}>
        <label htmlFor="coach-question">想问教练什么？</label>
        <div>
          <input
            id="coach-question"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={350}
            placeholder="例如：为什么还不能加重？"
          />
          <button
            className="primary"
            aria-label="发送问题"
            disabled={busy || !input.trim()}
          >
            <Send size={16} />
          </button>
        </div>
        {busy && <small role="status">正在理解你的问题…</small>}
      </form>
    </div>
  );
}
