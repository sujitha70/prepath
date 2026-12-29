// Photos from a phone are far too big to send as-is (the platform rejects bodies
// over a few MB), so image files are downscaled in the browser before upload.
// HEIC cannot be decoded by most browsers; it is sent untouched and converted
// server-side.
const IMAGE_RE = /\.(jpe?g|png|webp|heic|heif)$/i;
const HEIC_RE = /\.(heic|heif)$/i;
export const ACCEPT = ".pdf,.docx,.jpg,.jpeg,.png,.webp,.heic,.heif";
export const MAX_BYTES = 5 * 1024 * 1024;

export function isImage(file: File): boolean {
  return IMAGE_RE.test(file.name);
}

export async function prepareFile(file: File): Promise<File> {
  if (!isImage(file) || HEIC_RE.test(file.name)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const max = 1800;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 1.5 * 1024 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) return file;
    if (blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch {
    return file;
  }
}
