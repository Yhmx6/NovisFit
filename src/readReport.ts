export interface ReportPage {
  text: string;
  pages: number;
  method: string;
  confidence?: number;
}
async function recognize(
  image: File | HTMLCanvasElement,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const { createWorker, OEM } = await import("tesseract.js");
  signal.throwIfAborted();
  const worker = await createWorker("chi_sim", OEM.LSTM_ONLY, {
    langPath: "/report-engine",
    workerPath: "/report-engine/worker.min.js",
    corePath: "/report-engine/core-lstm.wasm.js",
    workerBlobURL: false,
    cacheMethod: "none",
    logger: (m) => {
      if (!signal.aborted)
        progress(
          m.status === "recognizing text"
            ? "正在识别 " + Math.round(m.progress * 100) + "%"
            : "正在本机准备文字识别…",
        );
    },
  });
  const abort = () => {
    void worker.terminate();
  };
  let stop: () => void = () => {};
  const aborted = new Promise<never>((_, reject) => {
    stop = () => {
      abort();
      reject(new DOMException("已取消", "AbortError"));
    };
    signal.addEventListener("abort", stop, { once: true });
  });
  try {
    signal.throwIfAborted();
    const { data } = await Promise.race([worker.recognize(image), aborted]);
    return {
      text: data.text,
      confidence: Math.round(data.confidence),
      method: "本机图像识别",
    };
  } finally {
    signal.removeEventListener("abort", stop);
    await worker.terminate();
  }
}

export async function readReport(
  file: File,
  page: number,
  signal: AbortSignal,
  progress: (message: string) => void,
): Promise<ReportPage> {
  if (file.size > 15 * 1024 * 1024)
    throw new Error("请选择 15 MB 以内的报告。");
  if (/\.(?:txt|csv)$/i.test(file.name))
    return { text: await file.text(), pages: 1, method: "文本文件" };
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    const [pdf, { default: workerSrc }] = await Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]);
    pdf.GlobalWorkerOptions.workerSrc = workerSrc;
    const task = pdf.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      isEvalSupported: false,
      useSystemFonts: true,
      useWorkerFetch: false,
      disableFontFace: true,
      enableXfa: false,
      stopAtErrors: true,
    });
    const cancel = () => {
      void task.destroy();
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      signal.throwIfAborted();
      const doc = await task.promise,
        p = await doc.getPage(page);
      const content = await p.getTextContent();
      let text = "",
        y: number | undefined;
      for (const item of content.items) {
        if (!("str" in item)) continue;
        const next = item.transform[5];
        text +=
          (y == null || Math.abs(y - next) > 2 ? "\n" : " ") +
          item.str +
          (item.hasEOL ? "\n" : "");
        y = next;
      }
      if (text.trim().length > 5)
        return { text, pages: doc.numPages, method: "PDF 文本" };
      const unit = p.getViewport({ scale: 1 });
      const viewport = p.getViewport({
        scale: Math.min(2, 2000 / Math.max(unit.width, unit.height)),
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await p.render({ canvas, viewport }).promise;
      return {
        ...(await recognize(canvas, signal, progress)),
        pages: doc.numPages,
      };
    } finally {
      signal.removeEventListener("abort", cancel);
      await task.destroy();
    }
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("请选择 JPG、PNG、WebP、PDF、TXT 或 CSV。");
  return { ...(await recognize(file, signal, progress)), pages: 1 };
}
