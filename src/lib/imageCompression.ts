'use client';

import type { AttachmentCategory, PhotoAttachment } from '@/types';

/**
 * Maximum target payload size (3.2 MB) so compressed photos remain comfortably
 * under Vercel's ~4.5 MB serverless request body limit including multipart overhead.
 */
export const MAX_UPLOAD_PHOTO_BYTES = 3_200_000;

/**
 * Maximum raw PDF size (4.0 MB) for floor plans / schematics so multipart
 * uploads to ClickUp stay safely under Vercel's ~4.5 MB request body limit.
 */
export const MAX_PDF_UPLOAD_BYTES = 4_000_000;

const ONSITE_MAX_DIMENSION = 1600;
const DIAGRAM_MAX_DIMENSION = 2000;
const SMALL_TRANSPARENT_PNG_MAX_BYTES = 1_500_000;

export function isPdfFile(file: { type?: string; name?: string }): boolean {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return type === 'application/pdf' || name.endsWith('.pdf');
}

export function isPdfAttachment(
  attachment: Pick<PhotoAttachment, 'mimeType' | 'fileName' | 'dataUrl'>
): boolean {
  const mime = (attachment.mimeType || '').toLowerCase();
  const name = (attachment.fileName || '').toLowerCase();
  const dataUrl = (attachment.dataUrl || '').toLowerCase();
  return (
    mime === 'application/pdf' ||
    name.endsWith('.pdf') ||
    dataUrl.startsWith('data:application/pdf')
  );
}

export interface CompressedImageResult {
  blob: Blob;
  dataUrl: string;
  mimeType: string;
  sizeBytes: number;
  originalSizeBytes: number;
  width?: number;
  height?: number;
  wasCompressed: boolean;
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read file data.'));
    reader.readAsDataURL(blob);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image.'));
    img.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Canvas encoding returned empty blob.'));
        }
      },
      mimeType,
      quality
    );
  });
}

/**
 * Samples pixels on a small downscaled copy to detect whether a PNG actually
 * uses transparency (alpha < 250). Avoids keeping bloated opaque PNGs.
 */
function canvasHasTransparency(canvas: HTMLCanvasElement): boolean {
  try {
    const sampleSize = 64;
    const probe = document.createElement('canvas');
    probe.width = Math.min(sampleSize, canvas.width);
    probe.height = Math.min(sampleSize, canvas.height);
    const pCtx = probe.getContext('2d', { willReadFrequently: true });
    if (!pCtx) return false;
    pCtx.drawImage(canvas, 0, 0, probe.width, probe.height);
    const { data } = pCtx.getImageData(0, 0, probe.width, probe.height);
    for (let i = 3; i < data.length; i += 4) {
      if ((data[i] ?? 255) < 250) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function computeFittedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  maxEdge: number
): { width: number; height: number } {
  if (naturalWidth <= maxEdge && naturalHeight <= maxEdge) {
    return { width: naturalWidth, height: naturalHeight };
  }
  if (naturalWidth >= naturalHeight) {
    return {
      width: maxEdge,
      height: Math.max(1, Math.round((naturalHeight * maxEdge) / naturalWidth)),
    };
  }
  return {
    width: Math.max(1, Math.round((naturalWidth * maxEdge) / naturalHeight)),
    height: maxEdge,
  };
}

/**
 * Compresses and resizes a photo or technical diagram client-side using HTML5
 * <canvas>, preserving natural aspect ratio and keeping every file safely under
 * Vercel's 4.5 MB request body limit. PDFs skip canvas compression and are
 * stored raw after validating against the 4 MB upload limit.
 */
export async function compressImageForUpload(
  file: File,
  category: AttachmentCategory
): Promise<CompressedImageResult> {
  const isDiagram =
    category === 'floor_plan' || category === 'system_schematic';
  const maxEdge = isDiagram ? DIAGRAM_MAX_DIMENSION : ONSITE_MAX_DIMENSION;

  // PDF floor plans & schematics skip canvas compression and store raw PDF bytes
  if (isPdfFile(file)) {
    if (file.size > MAX_PDF_UPLOAD_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      throw new Error(
        `"${file.name}" is ${sizeMb} MB, which exceeds the 4.0 MB PDF upload limit. Please compress or split the PDF before attaching.`
      );
    }
    const rawPdfBlob =
      file.type === 'application/pdf'
        ? file
        : new Blob([await file.arrayBuffer()], { type: 'application/pdf' });
    const dataUrl = await readBlobAsDataUrl(rawPdfBlob);
    return {
      blob: rawPdfBlob,
      dataUrl,
      mimeType: 'application/pdf',
      sizeBytes: rawPdfBlob.size,
      originalSizeBytes: file.size,
      wasCompressed: false,
    };
  }

  // Skip other non-raster formats (e.g. SVG)
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
    const dataUrl = await readBlobAsDataUrl(file);
    return {
      blob: file,
      dataUrl,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      originalSizeBytes: file.size,
      wasCompressed: false,
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadHtmlImage(objectUrl);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;

    if (!naturalWidth || !naturalHeight) {
      throw new Error('Image has zero dimensions.');
    }

    let { width, height } = computeFittedDimensions(
      naturalWidth,
      naturalHeight,
      maxEdge
    );

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable.');
    }

    // Preserve PNG only for small transparent diagrams/schematics
    if (isDiagram && file.type === 'image/png') {
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      if (canvasHasTransparency(canvas)) {
        const pngBlob = await canvasToBlob(canvas, 'image/png');
        if (pngBlob.size <= SMALL_TRANSPARENT_PNG_MAX_BYTES) {
          const dataUrl = await readBlobAsDataUrl(pngBlob);
          return {
            blob: pngBlob,
            dataUrl,
            mimeType: 'image/png',
            sizeBytes: pngBlob.size,
            originalSizeBytes: file.size,
            width,
            height,
            wasCompressed:
              pngBlob.size < file.size ||
              width !== naturalWidth ||
              height !== naturalHeight,
          };
        }
      }
    }

    // Standard JPEG encoding at ~0.80 quality (white background to flatten alpha)
    const drawOntoWhite = (targetW: number, targetH: number) => {
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
    };

    drawOntoWhite(width, height);

    const qualitySteps = isDiagram ? [0.82, 0.74, 0.64, 0.54] : [0.8, 0.72, 0.62, 0.52];
    let encodedBlob = await canvasToBlob(canvas, 'image/jpeg', qualitySteps[0]);

    // Step down quality if still above target max upload bytes
    for (let i = 1; i < qualitySteps.length; i += 1) {
      if (encodedBlob.size <= MAX_UPLOAD_PHOTO_BYTES) break;
      encodedBlob = await canvasToBlob(canvas, 'image/jpeg', qualitySteps[i]);
    }

    // If an ultra-detailed image still exceeds target, shrink dimensions proportionally
    let resizeAttempts = 0;
    while (encodedBlob.size > MAX_UPLOAD_PHOTO_BYTES && resizeAttempts < 3) {
      width = Math.max(480, Math.round(width * 0.8));
      height = Math.max(480, Math.round(height * 0.8));
      drawOntoWhite(width, height);
      encodedBlob = await canvasToBlob(canvas, 'image/jpeg', 0.68);
      resizeAttempts += 1;
    }

    const dataUrl = await readBlobAsDataUrl(encodedBlob);
    return {
      blob: encodedBlob,
      dataUrl,
      mimeType: 'image/jpeg',
      sizeBytes: encodedBlob.size,
      originalSizeBytes: file.size,
      width,
      height,
      wasCompressed: true,
    };
  } catch {
    // Graceful fallback to original file if browser canvas cannot decode format
    const fallbackDataUrl = await readBlobAsDataUrl(file);
    return {
      blob: file,
      dataUrl: fallbackDataUrl,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
      originalSizeBytes: file.size,
      wasCompressed: false,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Compresses a selected/captured file and wraps it into a PhotoAttachment ready
 * for IndexedDB draft storage and ClickUp upload.
 */
export async function createCompressedAttachment(
  file: File,
  category: AttachmentCategory
): Promise<PhotoAttachment> {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const compressed = await compressImageForUpload(file, category);

  const cleanBaseName = file.name.replace(/\.[^.]+$/, '') || 'attachment';
  const ext =
    compressed.mimeType === 'image/jpeg'
      ? 'jpg'
      : compressed.mimeType === 'image/png'
        ? 'png'
        : file.name.split('.').pop() || 'bin';

  return {
    id,
    category,
    fileName: compressed.wasCompressed ? `${cleanBaseName}.${ext}` : file.name,
    mimeType: compressed.mimeType,
    sizeBytes: compressed.sizeBytes,
    width: compressed.width,
    height: compressed.height,
    dataUrl: compressed.dataUrl,
    caption: '',
    label:
      category === 'floor_plan'
        ? 'Floor Plan'
        : category === 'system_schematic'
          ? 'System Schematic'
          : undefined,
    createdAt: new Date().toISOString(),
  };
}
