import { useEffect, useState } from "react";
import { Camera, Lock } from "lucide-react";
import {
  changePhoto,
  listPhotos,
  subscribeCoach,
  type PrivatePhoto,
} from "./storage";
import { openPhoto, sealPhoto, stripPhotoMetadata } from "./privatePhotos";

export function PhotoJournal({
  day,
  generation,
}: {
  day: string;
  generation: number;
}) {
  const [rows, setRows] = useState<PrivatePhoto[]>([]),
    [pass, setPass] = useState(""),
    [view, setView] = useState<PrivatePhoto["view"]>("front");
  const [date, setDate] = useState(day),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null),
    [deleting, setDeleting] = useState(""),
    [picture, setPicture] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    let live = true;
    let latest = 0;
    const refresh = async () => {
      const n = ++latest;
      try {
        const value = await listPhotos();
        if (live && n === latest) setRows(value);
      } catch {
        if (live) setMessage("无法读取本机照片。");
      }
    };
    void refresh();
    const unsub = subscribeCoach(() => void refresh());
    return () => {
      live = false;
      unsub();
    };
  }, [generation]);
  useEffect(
    () => () => {
      if (picture) URL.revokeObjectURL(picture.url);
    },
    [picture],
  );
  async function perform(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await fn();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "操作失败，可以重试。");
    } finally {
      setBusy(false);
    }
  }
  if (!globalThis.crypto?.subtle)
    return (
      <section className="paper">
        <h2>照片日记</h2>
        <p>请在本机地址或 HTTPS 页面打开，加密可用后即可保存照片。</p>
      </section>
    );
  const visible = rows.find((r) => r.id === picture?.id);
  return (
    <details
      className="paper photo-journal"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          setPicture(null);
          setPass("");
          setFile(null);
        }
      }}
    >
      <summary>
        <Camera size={19} /> 照片日记 <small>选填 · {rows.length} 张</small>
      </summary>
      <p>
        可用同一光线和角度记录外观变化。建议先裁去脸部。图片在此设备移除元数据、用口令加密后保存，仅供本人回看。
      </p>
      <label>
        照片口令
        <input
          type="password"
          autoComplete="off"
          minLength={8}
          maxLength={200}
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          placeholder="至少 8 个字符，请自行保存"
        />
      </label>
      <form
        className="photo-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!file) return;
          void perform(async () => {
            const photo = await sealPhoto(
              await stripPhotoMetadata(file),
              pass,
              date,
              view,
            );
            await changePhoto(generation, photo.id, photo);
            setFile(null);
            setMessage("加密照片已保存。");
          });
        }}
      >
        <div className="estimate-fields">
          <label>
            拍摄日期
            <input
              type="date"
              value={date}
              max={day}
              required
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            视角
            <select
              value={view}
              onChange={(e) => setView(e.target.value as typeof view)}
            >
              <option value="front">正面</option>
              <option value="side">侧面</option>
            </select>
          </label>
        </div>
        <input
          key={file ? "selected" : "idle"}
          aria-label="选择进度照"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {file && <small>{file.name}</small>}
        <button
          className="secondary"
          disabled={busy || !file || pass.length < 8}
        >
          <Lock size={15} /> 加密保存
        </button>
      </form>
      {rows.length > 0 && (
        <ul className="photo-list">
          {[...rows]
            .sort((a, b) => b.day.localeCompare(a.day))
            .map((row) => (
              <li key={row.id}>
                <b>
                  {row.day} · {row.view === "front" ? "正面" : "侧面"}
                </b>
                <button
                  className="linkbtn"
                  disabled={busy}
                  onClick={() =>
                    void perform(async () => {
                      const bytes = await openPhoto(row, pass);
                      setPicture({
                        id: row.id,
                        url: URL.createObjectURL(
                          new Blob([bytes], { type: "image/jpeg" }),
                        ),
                      });
                    })
                  }
                >
                  查看
                </button>
                {deleting === row.id ? (
                  <>
                    <button
                      className="textbtn"
                      onClick={() =>
                        void perform(async () => {
                          await changePhoto(generation, row.id, null);
                          setDeleting("");
                          if (row.id === picture?.id) setPicture(null);
                          setMessage("已删除这张照片。");
                        })
                      }
                    >
                      确认删除
                    </button>
                    <button className="textbtn" onClick={() => setDeleting("")}>
                      保留
                    </button>
                  </>
                ) : (
                  <button
                    className="textbtn"
                    onClick={() => setDeleting(row.id)}
                  >
                    删除
                  </button>
                )}
              </li>
            ))}
        </ul>
      )}
      {visible && picture && (
        <figure>
          <img src={picture.url} alt={visible.day + " 的个人进度照"} />
          <figcaption>
            <a href={picture.url} download={"NovisFit-" + visible.day + ".jpg"}>
              导出这张解密照片
            </a>{" "}
            ·{" "}
            <button
              className="textbtn"
              onClick={() => {
                setPicture(null);
                setPass("");
              }}
            >
              锁定
            </button>
          </figcaption>
        </figure>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  );
}
