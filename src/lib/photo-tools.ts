import type { ImageSegmenter } from '@mediapipe/tasks-vision';

export type PhotoSizeId = 'india' | 'square' | 'custom';
export type PhotoBackgroundId = 'white' | 'blue' | 'gray' | 'transparent';
export type PhotoSheetId = 'single' | '4x6' | 'a4';

export interface PhotoSize {
  id: PhotoSizeId;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const photoSizes: Record<Exclude<PhotoSizeId, 'custom'>, PhotoSize> = {
  india: { id: 'india', label: 'Passport / ID · 35 × 45 mm', widthMm: 35, heightMm: 45 },
  square: { id: 'square', label: 'Square visa · 51 × 51 mm', widthMm: 51, heightMm: 51 },
};

export const photoBackgrounds: Record<PhotoBackgroundId, { label: string; color: string }> = {
  white: { label: 'White', color: '#ffffff' },
  blue: { label: 'Pale blue', color: '#eaf3ff' },
  gray: { label: 'Soft gray', color: '#eef0f3' },
  transparent: { label: 'Transparent', color: 'transparent' },
};

const DPI = 300;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const VISION_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
let segmenterPromise: Promise<ImageSegmenter> | undefined;

export interface PhotoDimensions {
  widthMm: number;
  heightMm: number;
  widthPx: number;
  heightPx: number;
}

export interface PhotoComposition {
  background: PhotoBackgroundId;
  zoom: number;
  focusX: number;
  focusY: number;
}

export function getPhotoDimensions(size: PhotoSizeId, customWidth: number, customHeight: number): PhotoDimensions {
  const preset = size === 'custom' ? undefined : photoSizes[size];
  const widthMm = preset?.widthMm ?? Math.min(100, Math.max(15, customWidth || 35));
  const heightMm = preset?.heightMm ?? Math.min(100, Math.max(15, customHeight || 45));
  return {
    widthMm,
    heightMm,
    widthPx: Math.round(widthMm / 25.4 * DPI),
    heightPx: Math.round(heightMm / 25.4 * DPI),
  };
}

async function getSegmenter(): Promise<ImageSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
      const vision = await FilesetResolver.forVisionTasks(VISION_WASM_URL);
      return ImageSegmenter.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })();
  }

  try {
    return await segmenterPromise;
  } catch (error) {
    segmenterPromise = undefined;
    throw error;
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Your browser could not create this image. Try a smaller photo.')), type, quality));
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Runs MediaPipe's person segmentation locally; only its model/WASM assets load from public CDNs. */
export async function removePersonBackground(file: File, onStage: (stage: 'model' | 'segment') => void): Promise<string> {
  onStage('model');
  const segmenter = await getSegmenter();
  onStage('segment');

  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const maxSide = 1800;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) { bitmap.close(); throw new Error('This browser could not open the photo. Try another image.'); }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const pixelData = context.getImageData(0, 0, width, height);
  const maskData = await new Promise<{ values: Float32Array; width: number; height: number }>((resolve, reject) => {
    try {
      segmenter.segment(canvas, result => {
        const masks = result.confidenceMasks;
        const personMask = masks?.[1] ?? masks?.[0];
        if (!personMask || !personMask.hasFloat32Array()) {
          reject(new Error('The person mask was unavailable. Try a clear, front-facing portrait.'));
          return;
        }
        resolve({ values: new Float32Array(personMask.getAsFloat32Array()), width: personMask.width, height: personMask.height });
      });
    } catch (error) { reject(error); }
  });

  let foregroundPixels = 0;
  let confidentBackgroundPixels = 0;
  const total = width * height;
  for (let y = 0; y < height; y++) {
    const my = Math.min(maskData.height - 1, Math.floor((y + 0.5) * maskData.height / height));
    for (let x = 0; x < width; x++) {
      const mx = Math.min(maskData.width - 1, Math.floor((x + 0.5) * maskData.width / width));
      const confidence = maskData.values[my * maskData.width + mx] ?? 0;
      if (confidence > 0.56) foregroundPixels++;
      if (confidence < 0.1) confidentBackgroundPixels++;
    }
  }
  const foregroundRatio = foregroundPixels / total;
  if (foregroundRatio < 0.025 || foregroundRatio > 0.98 || confidentBackgroundPixels / total < 0.005) {
    throw new Error('We could not find a clear person in this photo. Try a well-lit, single-person portrait with the face and shoulders visible.');
  }

  const rgba = pixelData.data;
  for (let y = 0; y < height; y++) {
    const my = Math.min(maskData.height - 1, Math.floor((y + 0.5) * maskData.height / height));
    for (let x = 0; x < width; x++) {
      const mx = Math.min(maskData.width - 1, Math.floor((x + 0.5) * maskData.width / width));
      const confidence = maskData.values[my * maskData.width + mx] ?? 0;
      const alpha = smoothstep(0.24, 0.74, confidence);
      const index = (y * width + x) * 4;
      rgba[index + 3] = Math.round(rgba[index + 3] * alpha);
    }
  }
  context.putImageData(pixelData, 0, 0);
  const cutoutBlob = await toBlob(canvas, 'image/png');
  canvas.width = 0;
  canvas.height = 0;
  return URL.createObjectURL(cutoutBlob);
}

/**
 * Runs the on-device person segmenter and returns a raw confidence mask,
 * or null when the model cannot start or no clear person is found.
 * Callers fall back to smart colour detection when this returns null.
 */
export async function personMaskForBitmap(bitmap: ImageBitmap): Promise<{ values: Float32Array; width: number; height: number } | null> {
  try {
    const segmenter = await getSegmenter();
    const maxSide = 768;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, width, height);

    const mask = await new Promise<{ values: Float32Array; width: number; height: number } | null>(resolve => {
      try {
        segmenter.segment(canvas, result => {
          const personMask = result.confidenceMasks?.[1] ?? result.confidenceMasks?.[0];
          if (!personMask || !personMask.hasFloat32Array()) { resolve(null); return; }
          resolve({ values: new Float32Array(personMask.getAsFloat32Array()), width: personMask.width, height: personMask.height });
        });
      } catch { resolve(null); }
    });
    canvas.width = 0;
    canvas.height = 0;
    if (!mask) return null;

    // Sanity check: reject only clearly unusable masks (nothing detected, or
    // the whole frame). Weak-but-real person masks are kept so the caller can
    // protect those pixels — losing them would mean destroying the subject.
    let foreground = 0;
    let background = 0;
    for (let i = 0; i < mask.values.length; i++) {
      const confidence = mask.values[i] ?? 0;
      if (confidence > 0.56) foreground++;
      if (confidence < 0.1) background++;
    }
    const foregroundRatio = foreground / Math.max(1, mask.values.length);
    const backgroundRatio = background / Math.max(1, mask.values.length);
    if (foregroundRatio < 0.006 || foregroundRatio > 0.985 || backgroundRatio < 0.0015) return null;
    return mask;
  } catch {
    return null;
  }
}

export function renderPassportPhoto(canvas: HTMLCanvasElement, foreground: CanvasImageSource, dimensions: PhotoDimensions, composition: PhotoComposition) {
  canvas.width = dimensions.widthPx;
  canvas.height = dimensions.heightPx;
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  const color = photoBackgrounds[composition.background].color;
  if (color !== 'transparent') {
    context.fillStyle = color;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  const source = foreground as CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
  const sourceWidth = source.naturalWidth || source.width || 1;
  const sourceHeight = source.naturalHeight || source.height || 1;
  const coverScale = Math.max(canvas.width / sourceWidth, canvas.height / sourceHeight);
  const scale = coverScale * (1 + Math.max(0, composition.zoom) / 100 * 0.7);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  const x = (canvas.width - drawWidth) * Math.min(100, Math.max(0, composition.focusX)) / 100;
  const y = (canvas.height - drawHeight) * Math.min(100, Math.max(0, composition.focusY)) / 100;
  context.drawImage(foreground, Math.min(0, x), Math.min(0, y), drawWidth, drawHeight);
}

export function renderPrintSheet(foreground: CanvasImageSource, dimensions: PhotoDimensions, composition: PhotoComposition, sheet: Exclude<PhotoSheetId, 'single'>) {
  const canvas = document.createElement('canvas');
  canvas.width = sheet === '4x6' ? 1200 : 2480;
  canvas.height = sheet === '4x6' ? 1800 : 3508;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not create a print sheet.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);

  const margin = sheet === '4x6' ? 42 : 80;
  const gap = sheet === '4x6' ? 18 : 22;
  const columns = Math.max(1, Math.floor((canvas.width - margin * 2 + gap) / (dimensions.widthPx + gap)));
  const rows = Math.max(1, Math.floor((canvas.height - margin * 2 + gap) / (dimensions.heightPx + gap)));
  const usedWidth = columns * dimensions.widthPx + (columns - 1) * gap;
  const usedHeight = rows * dimensions.heightPx + (rows - 1) * gap;
  const startX = Math.round((canvas.width - usedWidth) / 2);
  const startY = Math.round((canvas.height - usedHeight) / 2);

  const source = foreground as CanvasImageSource & { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
  const sourceWidth = source.naturalWidth || source.width || 1;
  const sourceHeight = source.naturalHeight || source.height || 1;
  const coverScale = Math.max(dimensions.widthPx / sourceWidth, dimensions.heightPx / sourceHeight);
  const scale = coverScale * (1 + Math.max(0, composition.zoom) / 100 * 0.7);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  const x = (dimensions.widthPx - drawWidth) * Math.min(100, Math.max(0, composition.focusX)) / 100;
  const y = (dimensions.heightPx - drawHeight) * Math.min(100, Math.max(0, composition.focusY)) / 100;

  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const left = startX + column * (dimensions.widthPx + gap);
      const top = startY + row * (dimensions.heightPx + gap);
      const photoColor = photoBackgrounds[composition.background].color;
      if (photoColor !== 'transparent') {
        context.fillStyle = photoColor;
        context.fillRect(left, top, dimensions.widthPx, dimensions.heightPx);
      }
      context.save();
      context.beginPath();
      context.rect(left, top, dimensions.widthPx, dimensions.heightPx);
      context.clip();
      context.drawImage(foreground, left + Math.min(0, x), top + Math.min(0, y), drawWidth, drawHeight);
      context.restore();
    }
  }
  return { canvas, copies: rows * columns };
}

const pngCrcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit++) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = pngCrcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngResolutionChunk(dpi: number) {
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  const pixelsPerMetre = Math.round(dpi / 0.0254);
  view.setUint32(8, pixelsPerMetre, false);
  view.setUint32(12, pixelsPerMetre, false);
  chunk[16] = 1; // Metres
  view.setUint32(17, crc32(chunk.subarray(4, 17)), false);
  return chunk;
}

async function addPngResolution(blob: Blob, dpi: number) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!signature.every((value, index) => bytes[index] === value)) return blob;
  const chunks: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  let inserted = false;
  while (offset + 12 <= bytes.length) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0, false);
    const end = offset + length + 12;
    if (end > bytes.length) return blob;
    const kind = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (kind !== 'pHYs') chunks.push(bytes.subarray(offset, end));
    if (kind === 'IHDR') { chunks.push(pngResolutionChunk(dpi)); inserted = true; }
    offset = end;
    if (kind === 'IEND') break;
  }
  if (!inserted) return blob;
  const byteLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const combined = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) { combined.set(chunk, cursor); cursor += chunk.length; }
  return new Blob([combined.buffer as ArrayBuffer], { type: 'image/png' });
}

async function addJpegResolution(blob: Blob, dpi: number) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return blob;
  let offset = 2;
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset++; continue; }
    let markerOffset = offset;
    while (bytes[markerOffset] === 0xff) markerOffset++;
    const marker = bytes[markerOffset];
    if (marker === 0xda || marker === 0xd9) break;
    const length = (bytes[markerOffset + 1] << 8) | bytes[markerOffset + 2];
    if (length < 2 || markerOffset + 1 + length > bytes.length) break;
    const dataOffset = markerOffset + 3;
    if (marker === 0xe0 && String.fromCharCode(...bytes.subarray(dataOffset, dataOffset + 5)) === 'JFIF\0') {
      const unitOffset = dataOffset + 7;
      bytes[unitOffset] = 1; // Dots per inch
      bytes[unitOffset + 1] = (dpi >> 8) & 0xff;
      bytes[unitOffset + 2] = dpi & 0xff;
      bytes[unitOffset + 3] = (dpi >> 8) & 0xff;
      bytes[unitOffset + 4] = dpi & 0xff;
      return new Blob([bytes], { type: 'image/jpeg' });
    }
    offset = markerOffset + 1 + length;
  }
  const header = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, (dpi >> 8) & 0xff, dpi & 0xff, (dpi >> 8) & 0xff, dpi & 0xff, 0x00, 0x00]);
  return new Blob([header, bytes.subarray(2)], { type: 'image/jpeg' });
}

export async function exportCanvas(canvas: HTMLCanvasElement, fileName: string, format: 'jpg' | 'png'): Promise<void> {
  const type = format === 'png' ? 'image/png' : 'image/jpeg';
  let blob = await toBlob(canvas, type, type === 'image/jpeg' ? 0.94 : undefined);
  blob = format === 'png' ? await addPngResolution(blob, DPI) : await addJpegResolution(blob, DPI);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${fileName.replace(/\.[^.]+$/, '')}.${format}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
