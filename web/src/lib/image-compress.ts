/**
 * Client-side image compression for incident photo uploads.
 *
 * Keeps photos under 1.2 MB each so up to 3 photos in a single multipart request stay
 * comfortably below Vercel's 4.5 MB proxy payload limit. Small images (<= 1.2 MB) are
 * returned untouched to preserve original EXIF GPS metadata.
 */

const MAX_BYTES_PER_PHOTO = 1_200_000;
const MAX_DIMENSION_PX = 1600;
const FALLBACK_DIMENSION_PX = 1024;

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

function drawScaled(img: HTMLImageElement, maxDim: number): HTMLCanvasElement {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH, 1));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable");
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas;
}

function toJpegFilename(name: string): string {
  const base = name.replace(/\.[^/.]+$/, "");
  return `${base || "photo"}.jpg`;
}

export async function compressImageForUpload(
  file: File,
  maxBytes: number = MAX_BYTES_PER_PHOTO,
): Promise<{ file: File; compressed: boolean }> {
  if (typeof window === "undefined" || file.size <= maxBytes) {
    return { file, compressed: false };
  }
  if (!file.type.startsWith("image/")) {
    return { file, compressed: false };
  }

  try {
    const img = await loadImageFromFile(file);
    let canvas = drawScaled(img, MAX_DIMENSION_PX);
    let bestBlob: Blob | null = null;

    for (const quality of [0.82, 0.7, 0.56]) {
      const blob = await canvasToBlob(canvas, quality);
      if (!blob) continue;
      bestBlob = blob;
      if (blob.size <= maxBytes) {
        break;
      }
    }

    if (bestBlob && bestBlob.size > maxBytes) {
      canvas = drawScaled(img, FALLBACK_DIMENSION_PX);
      const smaller = await canvasToBlob(canvas, 0.6);
      if (smaller && smaller.size < bestBlob.size) {
        bestBlob = smaller;
      }
    }

    if (!bestBlob || bestBlob.size >= file.size) {
      return { file, compressed: false };
    }

    const compressedFile = new File([bestBlob], toJpegFilename(file.name), {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
    return { file: compressedFile, compressed: true };
  } catch {
    // Fall back to the original file so server-side image validation handles unreadable files.
    return { file, compressed: false };
  }
}
