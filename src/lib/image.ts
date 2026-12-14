/**
 * Fetches a remote (or local) image and returns it as a data URL so jsPDF,
 * canvas, and the XLSX packer can use it without a second request.
 */
export async function loadImageDataUrl(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Gambar gagal dibaca."));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export type RasterImage = {
  dataUrl: string;
  width: number;
  height: number;
};

/**
 * Normalises a logo to PNG, caps its size, and reports the pixel dimensions.
 * XLSX and PDF both accept PNG, while uploaded logos may be WebP; drawing
 * through a canvas keeps every export path on the same format.
 */
export async function loadPngImage(url: string, maxSize = 512): Promise<RasterImage | null> {
  const raw = await loadImageDataUrl(url);
  if (!raw) return null;
  try {
    const image = new Image();
    image.src = raw;
    await image.decode();
    const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return { dataUrl: raw, width, height };
    context.drawImage(image, 0, 0, width, height);
    return { dataUrl: canvas.toDataURL("image/png"), width, height };
  } catch {
    return { dataUrl: raw, width: maxSize, height: maxSize };
  }
}

export async function loadImagePngDataUrl(url: string, maxSize = 512): Promise<string | null> {
  return (await loadPngImage(url, maxSize))?.dataUrl ?? null;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) return null;
  const [, , base64, payload = ""] = match;
  if (base64) {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
  return new TextEncoder().encode(decodeURIComponent(payload));
}
