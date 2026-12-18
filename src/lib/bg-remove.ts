import { personMaskForBitmap } from './photo-tools';

export type BgMode = 'white' | 'transparent' | 'color';
export type BgQuality = 'ultra' | 'high' | 'standard';
export type BgFormat = 'png' | 'jpg' | 'webp';
export type BgMethod = 'ai-person' | 'ai-object' | 'smart-color';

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
  method: BgMethod;
}

export interface BgAnalysis {
  imageData: ImageData;
  /** Subject alpha: 1 = keep original pixel, 0 = remove (background). */
  alpha: Float32Array;
  width: number;
  height: number;
  method: BgMethod;
}

export type BgStage = 'decode' | 'model' | 'composite';

const MAX_SIDE = 6000;
const DEEPLAB_URL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/deeplab_v3/float32/latest/deeplab_v3.tflite';
const VISION_WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';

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

/* ------------------------------------------------------------------ *
 * On-device model helpers
 * ------------------------------------------------------------------ */

type TasksSegmenter = import('@mediapipe/tasks-vision').ImageSegmenter;
const deeplabPromise: { current?: Promise<TasksSegmenter> } = {};

async function getDeeplabSegmenter(): Promise<TasksSegmenter> {
  if (!deeplabPromise.current) {
    deeplabPromise.current = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision');
      const vision = await FilesetResolver.forVisionTasks(VISION_WASM_URL);
      return ImageSegmenter.createFromOptions(vision, {
        baseOptions: { modelAssetPath: DEEPLAB_URL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: true,
        outputConfidenceMasks: false,
      });
    })().catch(error => { deeplabPromise.current = undefined; throw error; });
  }
  return deeplabPromise.current;
}

/**
 * General-object foreground mask from DeepLab v3 (person, animals, common
 * objects). The background category is discovered from the image border, so
 * label ordering can never flip the result. Returns null when the model is
 * unavailable — callers continue with the person mask alone.
 */
async function deeplabForeground(bitmap: ImageBitmap): Promise<{ values: Float32Array; width: number; height: number } | null> {
  try {
    const segmenter = await getDeeplabSegmenter();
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

    const categories = await new Promise<Uint8Array | null>(resolve => {
      try {
        segmenter.segment(canvas, result => {
          const mask = result.categoryMask;
          if (!mask) { resolve(null); return; }
          try { resolve(new Uint8Array(mask.getAsUint8Array())); } catch { resolve(null); }
        });
      } catch { resolve(null); }
    });
    canvas.width = 0;
    canvas.height = 0;
    if (!categories || categories.length !== width * height) return null;

    // The border is background for every practical photo — take the modal
    // category along all four edges as the background id.
    const counts = new Map<number, number>();
    const note = (index: number) => counts.set(categories[index], (counts.get(categories[index]) ?? 0) + 1);
    for (let x = 0; x < width; x += 2) { note(x); note((height - 1) * width + x); }
    for (let y = 0; y < height; y += 2) { note(y * width); note(y * width + width - 1); }
    let backgroundId = 0;
    let best = -1;
    for (const [id, count] of counts) if (count > best) { best = count; backgroundId = id; }

    const foreground = new Float32Array(categories.length);
    let hits = 0;
    for (let i = 0; i < categories.length; i++) {
      if (categories[i] !== backgroundId) { foreground[i] = 1; hits++; }
    }
    if (hits < categories.length * 0.004) return null; // essentially nothing detected
    return { values: foreground, width, height };
  } catch {
    return null;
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

/** Separable box blur — used for edge antialiasing and the soft shadow. */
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

/* ------------------------------------------------------------------ *
 * Mask construction — REMOVE THE BACKGROUND, NEVER THE SUBJECT
 * ------------------------------------------------------------------ */

/**
 * Conservative confidence → alpha mapping. Uncertain pixels (0.045 … 0.26 at
 * Ultra) keep a partial claim on the foreground and everything at or above
 * 0.26 becomes solid subject. This is the opposite of the old aggressive
 * (0.18 → 0.74) curve that erased white shirts, hands and arms.
 */
function conservativeCurve(confidence: Float32Array, quality: BgQuality): Float32Array {
  const [solid, zero] = quality === 'ultra' ? [0.26, 0.045] : quality === 'high' ? [0.32, 0.06] : [0.4, 0.1];
  const output = new Float32Array(confidence.length);
  for (let i = 0; i < confidence.length; i++) {
    const value = confidence[i];
    output[i] = value >= solid ? 1 : value <= zero ? 0 : smoothstep(zero, solid, value);
  }
  return output;
}

/**
 * Detect enclosed background regions (transparent holes inside clothing,
 * missing chunks of the subject) and promote them back to foreground.
 * Only background that cannot reach the image border is a hole.
 */
function fillEnclosedHoles(alpha: Float32Array, width: number, height: number) {
  const pixels = width * height;
  const reachable = new Uint8Array(pixels);
  const queue = new Int32Array(pixels);
  let head = 0, tail = 0;
  const seed = (index: number) => {
    if (reachable[index] || alpha[index] >= 0.5) return;
    reachable[index] = 1; queue[tail++] = index;
  };
  for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { seed(y * width); seed(y * width + width - 1); }
  while (head < tail) {
    const current = queue[head++];
    const x = current % width;
    const y = (current / width) | 0;
    if (x > 0) seed(current - 1);
    if (x < width - 1) seed(current + 1);
    if (y > 0) seed(current - width);
    if (y < height - 1) seed(current + width);
  }
  for (let i = 0; i < pixels; i++) {
    if (!reachable[i] && alpha[i] < 0.5) alpha[i] = 1; // enclosed hole → foreground
  }
}

/**
 * Absorb attached foreground the person model cannot know about — blankets,
 * held objects, fabric the subject sits on. Growth follows strict local
 * colour continuity and refuses pixels that match the border (background)
 * colour, so it can only ever ADD subject, never eat it. Conservative by
 * design: when in doubt, the region is kept.
 */
function expandAttached(alpha: Float32Array, rgba: Uint8ClampedArray, width: number, height: number, quality: BgQuality, tolerance: number) {
  if (quality === 'standard') return;
  const iterations = clamp(Math.round(Math.min(width, height) / 110), 4, 16);
  const localTolerance = 14;
  const gate = tolerance * 1.15;

  let refRed = 0, refGreen = 0, refBlue = 0, samples = 0;
  const sampleBorder = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    if (rgba[index + 3] < 16) return;
    refRed += rgba[index]; refGreen += rgba[index + 1]; refBlue += rgba[index + 2]; samples++;
  };
  for (let x = 0; x < width; x++) { sampleBorder(x, 0); sampleBorder(x, height - 1); }
  for (let y = 0; y < height; y++) { sampleBorder(0, y); sampleBorder(width - 1, y); }
  if (!samples) return;
  refRed /= samples; refGreen /= samples; refBlue /= samples;

  const globalDistance = (index: number) => {
    const offset = index * 4;
    if (rgba[offset + 3] < 16) return 255;
    return (Math.abs(rgba[offset] - refRed) + Math.abs(rgba[offset + 1] - refGreen) + Math.abs(rgba[offset + 2] - refBlue)) / 3;
  };
  const localDistance = (a: number, b: number) => {
    const oa = a * 4, ob = b * 4;
    if (rgba[oa + 3] < 16 || rgba[ob + 3] < 16) return 255;
    return (Math.abs(rgba[oa] - rgba[ob]) + Math.abs(rgba[oa + 1] - rgba[ob + 1]) + Math.abs(rgba[oa + 2] - rgba[ob + 2])) / 3;
  };

  const grown = new Uint8Array(width * height);
  for (let pass = 0; pass < iterations; pass++) {
    let added = 0;
    for (let index = 0; index < alpha.length; index++) {
      if (alpha[index] < 0.5 || grown[index]) continue;
      const x = index % width;
      const y = (index / width) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (alpha[next] >= 0.5) continue;
          if (globalDistance(next) <= gate) continue; // background-coloured → never touch
          if (localDistance(index, next) > localTolerance) continue; // hard edge → stop
          alpha[next] = 1;
          grown[next] = 1;
          added++;
        }
      }
    }
    if (!added) break;
  }
}

/**
 * Smart colour flood-fill with CORRECT subject semantics:
 *   subject alpha = 1 for kept pixels, 0 for detected background.
 * The flood grows inward from the borders but STOPS at any local colour
 * step larger than a tight tolerance — so a light subject that merely
 * resembles the background tone (white shirt on white wall) keeps its
 * boundary and is never eaten, while smooth background gradients are
 * removed. Edge-separated pixels are always kept: when in doubt, preserve
 * the foreground. `feather` widens the global gate slightly for soft
 * gradients.
 */
function colorSubjectAlpha(rgba: Uint8ClampedArray, width: number, height: number, tolerance: number, feather: number): Float32Array {
  const pixels = width * height;
  const alpha = new Float32Array(pixels); // 1 = keep until proven background
  const state = new Uint8Array(pixels);   // 0 unknown · 1 background · 2 decided kept
  alpha.fill(1);

  let refRed = 0, refGreen = 0, refBlue = 0, samples = 0;
  const sampleBorder = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    if (rgba[index + 3] < 16) return;
    refRed += rgba[index]; refGreen += rgba[index + 1]; refBlue += rgba[index + 2]; samples++;
  };
  for (let x = 0; x < width; x++) { sampleBorder(x, 0); sampleBorder(x, height - 1); }
  for (let y = 0; y < height; y++) { sampleBorder(0, y); sampleBorder(width - 1, y); }
  if (!samples) { refRed = 255; refGreen = 255; refBlue = 255; }
  else { refRed /= samples; refGreen /= samples; refBlue /= samples; }

  // Tight local tolerance = the flood stops at subject edges. Anti-aliased
  // canvas/photo edges spread a ~12-step colour drop over 2-3 pixels as a
  // chain of 4-6 step increments, so the threshold must sit below that
  // (~3.75 at the default tolerance) while smooth background grain (1-3
  // steps per pixel) still passes.
  const localTolerance = clamp(tolerance / 12, 3, 15);
  // Spread gate: the flood may only continue through colours that stay near
  // the border reference (tolerance/4). A white shirt (Δ≈13 at the default
  // tolerance) sits outside the gate, so even anti-aliased edge chains
  // cannot walk into the subject; smooth background gradients (Δ < 11) pass.
  const spreadGate = tolerance / 6 + feather / 40;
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

  const markBackground = (index: number) => { state[index] = 1; alpha[index] = 0; queue[tail++] = index; };
  const seed = (index: number) => {
    if (state[index]) return;
    if (rgba[index * 4 + 3] < 16 || globalDistance(index) <= tolerance) markBackground(index);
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
        if (local <= localTolerance && global <= spreadGate) {
          markBackground(next); // smooth, border-coloured background continues
        } else {
          state[next] = 2;       // colour step or unreachable → foreground, kept
        }
      }
    }
  }
  return alpha;
}

/**
 * Edge antialiasing that can only ADD to the mask: the blurred field is
 * unioned with the curve, so thin structures (fingers, hair strands, glasses
 * frames) never lose width — a pure blur would erode them to transparency.
 */
function edgeAntialias(alpha: Float32Array, width: number, height: number, quality: BgQuality): Float32Array {
  if (quality === 'standard') return alpha;
  const radius = quality === 'ultra' ? clamp(Math.round(Math.min(width, height) / 2200), 1, 2) : 1;
  const blurred = boxBlur(alpha, width, height, radius);
  const output = new Float32Array(alpha.length);
  for (let i = 0; i < alpha.length; i++) output[i] = Math.max(blurred[i], alpha[i]);
  return output;
}

/* ------------------------------------------------------------------ *
 * Public API — split analyze/composite so the manual refine brush can
 * repaint the mask and recomposite without re-running segmentation.
 * ------------------------------------------------------------------ */

export async function analyzeImage(
  file: File,
  settings: BgRemoveSettings,
  onStage?: (stage: BgStage) => void,
): Promise<BgAnalysis> {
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
    const imageData = context.getImageData(0, 0, width, height);
    canvas.width = 0;
    canvas.height = 0;
    const rgba = imageData.data;
    const pixels = width * height;

    onStage?.('model');
    const personMask = await personMaskForBitmap(bitmap);
    const objectMask = await deeplabForeground(bitmap);

    // Ensemble confidence: union of person mask and general-object foreground.
    const base = new Float32Array(pixels);
    if (personMask) {
      const person = resampleMask(personMask.values, personMask.width, personMask.height, width, height);
      for (let i = 0; i < pixels; i++) if (person[i] > base[i]) base[i] = person[i];
    }
    if (objectMask) {
      const object = resampleMask(objectMask.values, objectMask.width, objectMask.height, width, height);
      for (let i = 0; i < pixels; i++) if (object[i] > base[i]) base[i] = object[i];
    }
    let personHits = 0;
    let solidHits = 0;
    if (personMask) {
      const person = resampleMask(personMask.values, personMask.width, personMask.height, width, height);
      for (let i = 0; i < pixels; i++) if (person[i] >= 0.5) personHits++;
    }
    for (let i = 0; i < pixels; i++) if (base[i] >= 0.26) solidHits++;
    const personSolid = personMask ? personHits / pixels : 0;
    const solidCoverage = solidHits / pixels;
    // The model path is only trustworthy when the models actually found the
    // subject: a real person (≥1.2% solid) or a decent object blob (≥3%).
    // Tiny scattered hits mean the models are guessing — do NOT let a
    // guess zero out the mask.
    const modelUsable = personSolid >= 0.012 || solidCoverage >= 0.03;

    let alpha: Float32Array;
    let method: BgMethod;

    if ((personMask || objectMask) && modelUsable) {
      alpha = conservativeCurve(base, settings.quality);
      fillEnclosedHoles(alpha, width, height);
      expandAttached(alpha, rgba, width, height, settings.quality, settings.tolerance);
      alpha = edgeAntialias(alpha, width, height, settings.quality);
      method = personSolid >= 0.012 ? 'ai-person' : 'ai-object';
    } else {
      // Models absent or unreliable → conservative smart colour flood.
      // Edge-separated pixels are always kept; only smoothly-connected
      // border-coloured regions are removed. Weak model hits, if any, are
      // unioned in as extra keep-signal — never as a reason to delete.
      alpha = colorSubjectAlpha(rgba, width, height, settings.tolerance, settings.feather);
      if (personMask || objectMask) {
        // Union only the models' SOLID claims (conf ≥ 0.26 → keep). Partial
        // junk confidences must not be blended in — a half-transparent pixel
        // over the background tints the composite grey.
        for (let i = 0; i < pixels; i++) if (base[i] >= 0.26) alpha[i] = 1;
        fillEnclosedHoles(alpha, width, height);
      }
      // No edge blur here: the colour mask is binary and blurring it would
      // bleed original background colour into the composite (white halo).
      method = 'smart-color';
    }

    return { imageData, alpha, width, height, method };
  } finally {
    bitmap.close();
  }
}

/** Composite the preserved subject over the chosen background. Subject pixels stay original. */
export async function compositeFromAlpha(imageData: ImageData, alpha: Float32Array, settings: BgRemoveSettings): Promise<Blob> {
  const { width, height, data: source } = imageData;
  const pixels = width * height;
  const opaque = settings.mode !== 'transparent';
  const [bgRed, bgGreen, bgBlue] = settings.mode === 'color' ? parseHex(settings.color) : [255, 255, 255];
  const shadow = opaque && settings.mode === 'white' && settings.shadow ? buildShadow(alpha, width, height) : null;

  // Work on a copy so the analysis can be recomposited (brush refine) safely.
  const output = new Uint8ClampedArray(source);
  for (let i = 0; i < pixels; i++) {
    const offset = i * 4;
    const subject = alpha[i] * (output[offset + 3] / 255);
    if (!opaque) {
      output[offset + 3] = Math.round(clamp(output[offset + 3] * alpha[i], 0, 255));
      continue;
    }
    let baseRed = bgRed, baseGreen = bgGreen, baseBlue = bgBlue;
    if (shadow) {
      const shade = clamp(shadow[i] * 0.16, 0, 0.16);
      baseRed *= 1 - shade; baseGreen *= 1 - shade; baseBlue *= 1 - shade;
    }
    output[offset] = Math.round(subject * output[offset] + (1 - subject) * baseRed);
    output[offset + 1] = Math.round(subject * output[offset + 1] + (1 - subject) * baseGreen);
    output[offset + 2] = Math.round(subject * output[offset + 2] + (1 - subject) * baseBlue);
    output[offset + 3] = 255;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser does not support background removal.');
  context.putImageData(new ImageData(output, width, height), 0, 0);

  const isJpg = settings.format === 'jpg';
  const mime = isJpg ? 'image/jpeg' : settings.format === 'webp' ? 'image/webp' : 'image/png';
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not create the image. Try a smaller file or another format.')), mime, isJpg ? 0.94 : settings.format === 'webp' ? 0.95 : undefined));
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('Could not create the image. Try a smaller file or another format.');
  return blob;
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
 * Full pipeline: analyse → composite. The subject's pixels are preserved
 * byte-for-byte; only detected background becomes white / transparent /
 * the chosen colour.
 */
export async function removeImageBackground(
  file: File,
  settings: BgRemoveSettings,
  onStage?: (stage: BgStage) => void,
): Promise<BgRemoveResult> {
  const analysis = await analyzeImage(file, settings, onStage);
  onStage?.('composite');
  const blob = await compositeFromAlpha(analysis.imageData, analysis.alpha, settings);
  return { blob, width: analysis.width, height: analysis.height, method: analysis.method };
}
