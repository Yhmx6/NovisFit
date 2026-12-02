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
];
export function AskCoach({
  state,
  day,
  go,
}: {
  state: CoachState;
  day: string;
  go: (to: CoachDestination) => void;
}) {
  const [input, setInput] = useState(""),
    [thread, setThread] = useState<
      { question: string; answer: Answer; via: string }[]
    >([]);
  const [busy, setBusy] = useState(false),
    [server, setServer] = useState(""),
    [models, setModels] = useState<string[]>([]),
    [model, setModel] = useState("");
  const controller = useRef<AbortController | null>(null),
    last = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (thread.length) last.current?.scrollIntoView({ block: "nearest" });
  }, [thread.length]);
  async function discover() {
    setServer("正在检查本机服务…");
    try {
      const r = await fetch("/api/coach/models", {
        cache: "no-store",
        signal: AbortSignal.timeout(5500),
      });
      if (!r.ok || !r.headers.get("Content-Type")?.includes("application/json"))
        throw new Error();
      const data = await r.json();
      const list = Array.isArray(data.models)
        ? data.models.filter((m: unknown) => typeof m === "string")
        : [];
      setModels(list);
      setServer(
        list.length
          ? "选定后，本次打开的教练会用该模型理解你输入的问题。"
          : "本机还没有可用模型。当前可以直接使用离线教练。",
      );
    } catch {
      setServer(
        "当前使用离线教练。便携版或 npm start 可连接同一台电脑的 Ollama。",
      );
    }
  }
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
      <details className="model-options">
        <summary>选择本机语言模型（可选）</summary>
        <p>
          默认使用离线问答。连接后，仅把你输入的问题发给这台电脑上运行的
          Ollama，用于匹配教练主题。档案、照片和训练日志始终在浏览器内。
        </p>
        <button className="textbtn" onClick={() => void discover()}>
          检查本机模型
        </button>
        {server && <p role="status">{server}</p>}
        {models.length > 0 && (
          <label>
            问题理解方式
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="">离线教练</option>
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
        )}
      </details>
    </div>
  );
}
