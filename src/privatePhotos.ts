import type { PrivatePhoto } from "./storage.ts";

async function keyFor(pass: string, salt: Uint8Array<ArrayBuffer>) {
  if (pass.length < 8) throw new Error("照片口令至少 8 个字符。");
  const raw = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pass),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
    raw,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function sealPhoto(
  bytes: ArrayBuffer,
  pass: string,
  day: string,
  view: PrivatePhoto["view"],
): Promise<PrivatePhoto> {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(pass, salt);
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    bytes,
  );
  return { id: crypto.randomUUID(), day, view, salt, iv, cipher };
}
export async function openPhoto(photo: PrivatePhoto, pass: string) {
  const key = await keyFor(pass, photo.salt);
  try {
    return await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: photo.iv },
      key,
      photo.cipher,
    );
  } catch {
    throw new Error("口令不匹配，或照片数据已损坏。");
  }
}
export async function stripPhotoMetadata(
  file: File,
  cropTopPercent = 0,
): Promise<ArrayBuffer> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 15 * 1024 * 1024
  )
    throw new Error("请选择 15 MB 以内的 JPG、PNG 或 WebP 图片。");
  if (
    !Number.isInteger(cropTopPercent) ||
    cropTopPercent < 0 ||
    cropTopPercent > 90
  )
    throw new Error("裁去顶部的比例须在 0% 到 90% 之间。");
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
    const top = Math.min(
      img.naturalHeight - 1,
      Math.round((img.naturalHeight * cropTopPercent) / 100),
    );
    const height = img.naturalHeight - top;
    const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("此浏览器无法处理照片。");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      img,
      0,
      top,
      img.naturalWidth,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("图片解码失败。"))),
        "image/jpeg",
        0.85,
      ),
    );
    return blob.arrayBuffer();
  } finally {
    URL.revokeObjectURL(url);
  }
}
