import { personMaskForBitmap } from './photo-tools';

export type BgMode = 'white' | 'transparent' | 'color';
export type BgQuality = 'ultra' | 'high' | 'standard';
export type BgFormat = 'png' | 'jpg' | 'webp';

export interface BgRemoveSettings {
  /** What fills the area behind the subject. */
  mode: BgMode;
  /** Hex colour used when mode is 'color'. */
  color: string;
  /** Mask quality / edge refinement tier. */
  quality: BgQuality;
  /** Soft natural contact shadow (white/opaque backgrounds only). */
  shadow: boolean;
  format: BgFormat;
  /** Fine-tune for the smart colour-detection path (non-portrait images). */
  tolerance: number;
  feather: number;
}

export interface BgRemoveResult {
  blob: Blob;
  width: number;
  height: number;
  /** Which pipeline produced the mask — surfaced in the UI so nothing is faked. */
  method: 'person-ai' | 'smart-color';
}

export type BgStage = 'decode' | 'model' | 'composite';

const MAX_SIDE = 6000;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function parseHex(color: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return [255, 255, 255];
  const value = parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

async function decode(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return await createImageBitmap(file);
  }
}

/** Bilinear upsample of a low-resolution mask to full image resolution. */
function resampleMask(mask: Float32Array, maskWidth: number, maskHeight: number, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  if (maskWidth <= 0 || maskHeight <= 0) return out;
  for (let y = 0; y < height; y++) {
    const sourceY = Math.min(maskHeight - 1, Math.max(0, (y + 0.5) * maskHeight / height - 0.5));
    const y0 = Math.floor(sourceY);
    const y1 = Math.min(maskHeight - 1, y0 + 1);
    const fy = sourceY - y0;
    for (let x = 0; x < width; x++) {
      const sourceX = Math.min(maskWidth - 1, Math.max(0, (x + 0.5) * maskWidth / width - 0.5));
      const x0 = Math.floor(sourceX);
      const x1 = Math.min(maskWidth - 1, x0 + 1);
      const fx = sourceX - x0;
      const top = mask[y0 * maskWidth + x0] * (1 - fx) + mask[y0 * maskWidth + x1] * fx;
      const bottom = mask[y1 * maskWidth + x0] * (1 - fx) + mask[y1 * maskWidth + x1] * fx;
      out[y * width + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return out;
}

/** Separable box blur — used for adaptive edge feathering and the soft shadow. */
function boxBlur(source: Float32Array, width: number, height: number, radius: number): Float32Array {
  if (radius < 1) return Float32Array.from(source);
  const horizontal = new Float32Array(source.length);
  const output = new Float32Array(source.length);
  const window = radius * 2 + 1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += source[row + clamp(x + k, 0, width - 1)];
      horizontal[row + x] = sum / window;
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += horizontal[clamp(y + k, 0, height - 1) * width + x];
      output[y * width + x] = sum / window;
    }
  }
  return output;
}

/**
 * Smart colour detection: grows inward from the image borders while the colour
 * changes only slightly from pixel to pixel. Local continuity (instead of a
 * single global colour target) is what keeps light skin, white shirts and
 * pale products from being eaten by the fill — the root cause of washed-out
 * subjects with plain colour matching.
 */
function colorFillAlpha(rgba: Uint8ClampedArray, width: number, height: number, tolerance: number, feather: number): Float32Array {
  const pixels = width * height;
  const alpha = new Float32Array(pixels);
  const state = new Uint8Array(pixels); // 0 untouched · 1 background · 2 soft edge

  let refRed = 0, refGreen = 0, refBlue = 0, samples = 0;
  const sampleBorder = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    if (rgba[index + 3] < 16) return; // fully transparent border pixels are background by definition
    refRed += rgba[index]; refGreen += rgba[index + 1]; refBlue += rgba[index + 2]; samples++;
  };
  for (let x = 0; x < width; x++) { sampleBorder(x, 0); sampleBorder(x, height - 1); }
  for (let y = 0; y < height; y++) { sampleBorder(0, y); sampleBorder(width - 1, y); }
  if (samples === 0) { refRed = 255; refGreen = 255; refBlue = 255; }
  else { refRed /= samples; refGreen /= samples; refBlue /= samples; }

  const localTolerance = clamp(tolerance / 3, 6, 45);
  const globalGate = clamp(tolerance * 3, 60, 255);
  const queue = new Int32Array(pixels);
  let head = 0, tail = 0;

  const globalDistance = (index: number) => {
    const offset = index * 4;
    if (rgba[offset + 3] < 16) return 0;
    return (Math.abs(rgba[offset] - refRed) + Math.abs(rgba[offset + 1] - refGreen) + Math.abs(rgba[offset + 2] - refBlue)) / 3;
  };
  const localDistance = (a: number, b: number) => {
    const oa = a * 4, ob = b * 4;
    if (rgba[oa + 3] < 16 || rgba[ob + 3] < 16) return 0;
    return (Math.abs(rgba[oa] - rgba[ob]) + Math.abs(rgba[oa + 1] - rgba[ob + 1]) + Math.abs(rgba[oa + 2] - rgba[ob + 2])) / 3;
  };

  const seed = (index: number) => {
    if (state[index]) return;
    if (rgba[index * 4 + 3] < 16 || globalDistance(index) <= tolerance) {
      state[index] = 1; alpha[index] = 1; queue[tail++] = index;
    }
  };
  for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { seed(y * width); seed(y * width + width - 1); }

  while (head < tail) {
    const current = queue[head++];
    const x = current % width;
    const y = (current / width) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (state[next]) continue;
        const local = localDistance(current, next);
        const global = globalDistance(next);
        if (local <= localTolerance && global <= globalGate) {
          state[next] = 1; alpha[next] = 1; queue[tail++] = next;
        } else if (feather > 0 && global <= tolerance + feather) {
          state[next] = 2; alpha[next] = 1 - (global - tolerance) / feather;
        } else if (local <= localTolerance * 2.2) {
          // Soft transition band on the background side only — never propagated further.
          state[next] = 2; alpha[next] = clamp(1 - local / (localTolerance * 2.2), 0, 1) * 0.85;
        }
      }
    }
  }
  return alpha;
}

/** Edge refinement: adaptive feather (≈0.5–1px) plus a crisping curve. No colour changes. */
function refineAlpha(alpha: Float32Array, width: number, height: number, quality: BgQuality): Float32Array {
  let refined = alpha;
  if (quality !== 'standard') {
    const radius = quality === 'ultra' ? clamp(Math.round(Math.min(width, height) / 2200), 1, 2) : 1;
    refined = boxBlur(alpha, width, height, radius);
  }
  const output = new Float32Array(refined.length);
  for (let i = 0; i < refined.length; i++) {
    const value = refined[i];
    // Smoothstep keeps antialiased edges while removing long, muddy semi-transparent fringes.
    output[i] = quality === 'standard' ? clamp(value, 0, 1) : smoothstep(0.12, 0.9, value);
  }
  return output;
}

/** Soft natural contact shadow, derived from the subject mask itself. */
function buildShadow(alpha: Float32Array, width: number, height: number): Float32Array {
  const smallWidth = Math.max(8, width >> 3);
  const smallHeight = Math.max(8, height >> 3);
  const small = new Float32Array(smallWidth * smallHeight);
  for (let y = 0; y < smallHeight; y++) {
    for (let x = 0; x < smallWidth; x++) {
      const sourceX = Math.min(width - 1, Math.round((x + 0.5) * width / smallWidth - 0.5));
      const sourceY = Math.min(height - 1, Math.round((y + 0.5) * height / smallHeight - 0.5));
      small[y * smallWidth + x] = alpha[sourceY * width + sourceX];
    }
  }
  const blurred = boxBlur(small, smallWidth, smallHeight, Math.max(2, Math.round(smallWidth / 42)));
  const shadow = new Float32Array(width * height);
  const shiftY = Math.max(1, Math.round(height * 0.012));
  for (let y = 0; y < height; y++) {
    const sourceY = Math.min(smallHeight - 1, Math.max(0, Math.round((y - shiftY) * smallHeight / height)));
    for (let x = 0; x < width; x++) {
      const sourceX = Math.min(smallWidth - 1, Math.round(x * smallWidth / width));
      shadow[y * width + x] = blurred[sourceY * smallWidth + sourceX];
    }
  }
  return shadow;
}

/**
 * Premium background removal with proper alpha-mask compositing:
 *   · subject pixels stay byte-for-byte original — no brightness, contrast or
 *     beauty adjustments, ever (this fixes washed-out / overexposed output);
 *   · background pixels become pure white, pure transparency, or your colour;
 *   · mask edges are refined per quality tier (adaptive 0.5–1px feathering).
 * Person images use the on-device segmenter (hair/face/clothing preserved);
 * everything else uses smart local-continuity colour detection.
 */
export async function removeImageBackground(
  file: File,
  settings: BgRemoveSettings,
  onStage?: (stage: BgStage) => void,
): Promise<BgRemoveResult> {
  onStage?.('decode');
  const bitmap = await decode(file);
  try {
    let width = bitmap.width;
    let height = bitmap.height;
    if (!width || !height) throw new Error('We could not read this image. Try another JPG, PNG, or WebP.');
    if (Math.max(width, height) > MAX_SIDE) {
      const scale = MAX_SIDE / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Your browser does not support background removal.');
    context.drawImage(bitmap, 0, 0, width, height);
    const frame = context.getImageData(0, 0, width, height);
    const source = frame.data;
    const pixels = width * height;

    // 1) Mask: person-aware AI when a clear subject exists, smart colour fill otherwise.
    onStage?.('model');
    const personMask = await personMaskForBitmap(bitmap);
    let alpha: Float32Array;
    let method: BgRemoveResult['method'];
    if (personMask) {
      const confidence = resampleMask(personMask.values, personMask.width, personMask.height, width, height);
      const soft = settings.quality === 'ultra' ? [0.18, 0.74] : settings.quality === 'high' ? [0.22, 0.74] : [0.3, 0.7];
      alpha = new Float32Array(pixels);
      for (let i = 0; i < pixels; i++) alpha[i] = smoothstep(soft[0], soft[1], confidence[i]);
      method = 'person-ai';
    } else {
      alpha = colorFillAlpha(source, width, height, settings.tolerance, settings.feather);
      method = 'smart-color';
    }

    // 2) Edge refinement — mask only, never colour.
    alpha = refineAlpha(alpha, width, height, settings.quality);

    // 3) Composite: subject = original pixels, background = chosen fill.
    onStage?.('composite');
    const opaque = settings.mode !== 'transparent';
    const [bgRed, bgGreen, bgBlue] = settings.mode === 'color' ? parseHex(settings.color) : [255, 255, 255];
    const shadow = opaque && settings.mode === 'white' && settings.shadow ? buildShadow(alpha, width, height) : null;

    for (let i = 0; i < pixels; i++) {
      const offset = i * 4;
      const subject = alpha[i] * (source[offset + 3] / 255);
      if (!opaque) {
        // Transparent output: original RGB, mask-carved alpha.
        source[offset + 3] = Math.round(clamp(source[offset + 3] * alpha[i], 0, 255));
        continue;
      }
      let baseRed = bgRed, baseGreen = bgGreen, baseBlue = bgBlue;
      if (shadow) {
        const shade = clamp(shadow[i] * 0.16, 0, 0.16);
        baseRed *= 1 - shade; baseGreen *= 1 - shade; baseBlue *= 1 - shade;
      }
      source[offset] = Math.round(subject * source[offset] + (1 - subject) * baseRed);
      source[offset + 1] = Math.round(subject * source[offset + 1] + (1 - subject) * baseGreen);
      source[offset + 2] = Math.round(subject * source[offset + 2] + (1 - subject) * baseBlue);
      source[offset + 3] = 255;
    }
    context.putImageData(frame, 0, 0);

    // 4) Encode at full resolution with the requested format.
    const isJpg = settings.format === 'jpg';
    const mime = isJpg ? 'image/jpeg' : settings.format === 'webp' ? 'image/webp' : 'image/png';
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not create the image. Try a smaller file or another format.')), mime, isJpg ? 0.94 : settings.format === 'webp' ? 0.95 : undefined));
    canvas.width = 0;
    canvas.height = 0;
    if (!blob) throw new Error('Could not create the image. Try a smaller file or another format.');
    return { blob, width, height, method };
  } finally {
    bitmap.close();
  }
}
