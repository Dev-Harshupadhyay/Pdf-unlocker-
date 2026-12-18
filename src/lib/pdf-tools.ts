import type { ToolId } from '../data/tools';
import type { PDF as PdfDocument } from '@libpdf/core';

export interface QueuedFile {
  id: string;
  file: File;
  password: string;
  status: 'ready' | 'processing' | 'done' | 'error';
  error?: string;
}

export interface OutputFile {
  id: string;
  name: string;
  blob: Blob;
  note?: string;
}

export interface ProcessSettings {
  password: string;
  individualPasswords: boolean;
  format: 'docx' | 'txt';
  imageQuality: 'standard' | 'high';
  pages: string;
  bgTolerance: number;
  bgFeather: number;
  outSize: 'original' | '1024' | '2048' | '4096';
  outFormat: 'png' | 'jpg';
}

const pause = () => new Promise<void>(resolve => setTimeout(resolve, 35));
const stem = (name: string) => name.replace(/\.[^.]+$/, '');
const asBlob = (bytes: Uint8Array, type = 'application/pdf') => new Blob([new Uint8Array(bytes)], { type });
const output = (name: string, blob: Blob, note?: string): OutputFile => ({ id: crypto.randomUUID(), name, blob, note });

export const formatSize = (bytes: number) => bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function readableError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/password|authentication|credentials|decrypt|encrypted/i.test(message)) return 'This PDF needs the correct password. Check it and try again.';
  if (/permission|owner access/i.test(message)) return 'The owner password is needed to change this PDF’s security.';
  if (/catalog|invalid pdf|xref|header|parse/i.test(message)) return 'We couldn’t read this PDF. It may be damaged or use an unsupported format.';
  return message.length > 180 ? 'This file couldn’t be processed. Try another PDF; your original is unchanged.' : message;
}

async function loadPdf(item: QueuedFile, settings: ProcessSettings, protecting = false): Promise<PdfDocument> {
  const { PDF } = await import('@libpdf/core');
  const password = settings.individualPasswords || protecting ? item.password : settings.password;
  const pdf = await PDF.load(new Uint8Array(await item.file.arrayBuffer()), { credentials: password });
  if (pdf.isEncrypted && !pdf.isAuthenticated) throw new Error('The correct password is required to open this document.');
  return pdf;
}

function parsePages(value: string, count: number): number[] {
  if (!value.trim()) return Array.from({ length: count }, (_, i) => i);
  const selected = new Set<number>();
  for (const part of value.split(',')) {
    const match = part.trim().replace(/[–—]/g, '-').match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw new Error('Use page numbers or ranges, for example: 1-3, 5, 8.');
    const from = Number(match[1]);
    const to = Number(match[2] || match[1]);
    if (from < 1 || to > count || from > to) throw new Error(`Choose page numbers between 1 and ${count}.`);
    for (let page = from; page <= to; page++) selected.add(page - 1);
  }
  return [...selected];
}

export async function processOne(tool: ToolId, item: QueuedFile, settings: ProcessSettings): Promise<OutputFile[]> {
  await pause();
  const base = stem(item.file.name);

  if (tool === 'jpg') {
    const pdfjs = await import('pdfjs-dist');
    const worker = await import('pdfjs-dist/build/pdf.worker.mjs');
    // PDF.js runs in-process: no web worker or file upload is needed.
    (globalThis as typeof globalThis & { pdfjsWorker: unknown }).pdfjsWorker = worker;
    const data = new Uint8Array(await item.file.arrayBuffer());
    const task = pdfjs.getDocument({ data, password: settings.individualPasswords ? item.password : settings.password, isEvalSupported: false, useWorkerFetch: false });
    const pdf = await task.promise;
    if (pdf.numPages > 100) { await pdf.destroy(); throw new Error('For image conversion, please use a PDF with 100 pages or fewer.'); }
    const result: OutputFile[] = [];
    try {
      for (let index = 1; index <= pdf.numPages; index++) {
        const page = await pdf.getPage(index);
        const viewport = page.getViewport({ scale: settings.imageQuality === 'high' ? 2.5 : 1.5 });
        const maxSide = Math.max(viewport.width, viewport.height);
        const safeViewport = maxSide > 6000 ? page.getViewport({ scale: (settings.imageQuality === 'high' ? 2.5 : 1.5) * 6000 / maxSide }) : viewport;
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(safeViewport.width);
        canvas.height = Math.ceil(safeViewport.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Your browser does not support image conversion.');
        await page.render({ canvasContext: context, viewport: safeViewport }).promise;
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not create the image.')), 'image/jpeg', settings.imageQuality === 'high' ? 0.95 : 0.85));
        result.push(output(`${base}-page-${index}.jpg`, blob));
        canvas.width = 0;
        canvas.height = 0;
        await pause();
      }
    } finally { await pdf.destroy(); }
    return result;
  }

  if (tool === 'whitebg') {
    return [await whitenBackground(item, settings)];
  }

  let pdf = await loadPdf(item, settings, tool === 'protect');

  if (tool === 'unlock') {
    const wasProtected = pdf.isEncrypted;
    if (wasProtected) pdf.removeProtection({ ignorePermissions: true });
    return [output(`${base}-unlocked.pdf`, asBlob(await pdf.save()), wasProtected ? 'Password protection removed · original quality' : 'No password protection found · ready to use')];
  }

  if (tool === 'protect') {
    if (!settings.password.trim()) throw new Error('Enter a new password to protect your PDF.');
    if (pdf.isEncrypted) {
      pdf.removeProtection({ ignorePermissions: true });
      const { PDF } = await import('@libpdf/core');
      pdf = await PDF.load(await pdf.save());
    }
    pdf.setProtection({ userPassword: settings.password, ownerPassword: settings.password, algorithm: 'AES-256' });
    return [output(`${base}-protected.pdf`, asBlob(await pdf.save()), 'AES-256 encryption · keep your password somewhere safe')];
  }

  if (tool === 'word') {
    const pages = pdf.extractText();
    if (!pages.some(page => page.text.trim())) throw new Error('This PDF has no selectable text. Scanned documents need OCR, which isn’t available in this toolkit.');
    if (settings.format === 'txt') return [output(`${base}.txt`, new Blob([pages.map(page => page.text).join('\n\n')], { type: 'text/plain;charset=utf-8' }), 'Editable plain text · UTF-8')];
    const { Document, Packer, Paragraph, TextRun } = await import('docx');
    const document = new Document({
      creator: 'Unfold',
      title: base,
      sections: pages.map(page => ({
        properties: { page: { size: { width: Math.round(page.width * 20), height: Math.round(page.height * 20) }, margin: { top: 860, bottom: 860, left: 860, right: 860 } } },
        children: page.lines.length ? page.lines.map(line => new Paragraph({
          children: line.spans.map(span => new TextRun({ text: span.text, size: Math.round(Math.max(8, Math.min(span.fontSize, 48)) * 2), bold: /bold/i.test(span.fontName), italics: /italic|oblique/i.test(span.fontName), font: 'Calibri' })),
          spacing: { after: 100 },
        })) : [new Paragraph('')],
      })),
    });
    return [output(`${base}.docx`, await Packer.toBlob(document), 'Editable text · complex page layouts may differ')];
  }

  if (tool === 'split') {
    const indices = parsePages(settings.pages, pdf.getPageCount());
    if (indices.length > 200) throw new Error('Please select 200 pages or fewer for a single split.');
    const results: OutputFile[] = [];
    for (const index of indices) {
      const extracted = await pdf.extractPages([index]);
      results.push(output(`${base}-page-${index + 1}.pdf`, asBlob(await extracted.save()), `Page ${index + 1} of ${pdf.getPageCount()}`));
      await pause();
    }
    return results;
  }

  if (tool === 'compress') {
    const wasEncrypted = pdf.isEncrypted;
    if (wasEncrypted) pdf.removeProtection({ ignorePermissions: true });
    const bytes = await pdf.save({ compressStreams: true, compressionThreshold: 0, useXRefStream: true, subsetFonts: true });
    const savings = Math.max(0, Math.round((1 - bytes.length / item.file.size) * 100));
    if (bytes.length >= item.file.size && !wasEncrypted) {
      return [output(`${base}-optimized.pdf`, item.file.slice(0, item.file.size, 'application/pdf'), 'Already optimized · original quality preserved')];
    }
    return [output(`${base}-optimized.pdf`, asBlob(bytes), `${savings}% smaller · lossless stream optimization`)];
  }

  throw new Error('Please choose a tool to get started.');
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('We couldn’t read this image. Try another JPG or PNG.'));
    image.src = url;
  });
}

/**
 * Turn the background of a photo white: flood-fills inward from the image
 * borders, turning every pixel close to the border colour into clean white.
 * A soft feather band blends the edge so the subject keeps a natural look.
 * Everything runs on a local canvas — the image never leaves the device.
 */
async function whitenBackground(item: QueuedFile, settings: ProcessSettings): Promise<OutputFile> {
  const url = URL.createObjectURL(item.file);
  try {
    const image = await loadImage(url);
    let width = image.naturalWidth;
    let height = image.naturalHeight;
    if (!width || !height) throw new Error('We couldn’t read this image. Try another JPG or PNG.');

    // Output size cap — also keeps very large photos within safe memory limits.
    const cap = settings.outSize === 'original' ? 6000 : Number(settings.outSize);
    if (Math.max(width, height) > cap) {
      const scale = cap / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Your browser does not support image editing.');
    context.drawImage(image, 0, 0, width, height);

    const frame = context.getImageData(0, 0, width, height);
    const data = frame.data;
    const pixels = width * height;
    const tol = Math.max(0, settings.bgTolerance);
    const feather = Math.max(0, settings.bgFeather);

    // Reference colour: the average of every pixel along the four borders.
    let red = 0, green = 0, blue = 0, samples = 0;
    const sample = (x: number, y: number) => {
      const offset = (y * width + x) * 4;
      red += data[offset]; green += data[offset + 1]; blue += data[offset + 2]; samples++;
    };
    for (let x = 0; x < width; x++) { sample(x, 0); sample(x, height - 1); }
    for (let y = 0; y < height; y++) { sample(0, y); sample(width - 1, y); }
    red /= samples; green /= samples; blue /= samples;

    const distance = (offset: number) =>
      (Math.abs(data[offset] - red) + Math.abs(data[offset + 1] - green) + Math.abs(data[offset + 2] - blue)) / 3;

    // 0 = untouched, 1 = whitened, 2 = feathered blend (never propagates further).
    const state = new Uint8Array(pixels);
    const queue = new Int32Array(pixels);
    let head = 0, tail = 0;

    const seed = (index: number) => {
      if (state[index]) return;
      const distanceFromBackground = distance(index * 4);
      if (distanceFromBackground <= tol) {
        state[index] = 1; queue[tail++] = index;
      } else if (feather > 0 && distanceFromBackground <= tol + feather) {
        state[index] = 2;
        const blend = 1 - (distanceFromBackground - tol) / feather;
        const offset = index * 4;
        data[offset] += (255 - data[offset]) * blend;
        data[offset + 1] += (255 - data[offset + 1]) * blend;
        data[offset + 2] += (255 - data[offset + 2]) * blend;
      }
    };
    for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x); }
    for (let y = 0; y < height; y++) { seed(y * width); seed(y * width + width - 1); }

    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = (index / width) | 0;
      if (x > 0) seed(index - 1);
      if (x < width - 1) seed(index + 1);
      if (y > 0) seed(index - width);
      if (y < height - 1) seed(index + width);
      const offset = index * 4;
      data[offset] = 255; data[offset + 1] = 255; data[offset + 2] = 255;
    }

    context.putImageData(frame, 0, 0);
    const isJpg = settings.outFormat === 'jpg';
    const mime = isJpg ? 'image/jpeg' : 'image/png';
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not create the image.')), mime, isJpg ? 0.92 : undefined));
    canvas.width = 0; canvas.height = 0;
    return output(`${stem(item.file.name)}-white-bg.${isJpg ? 'jpg' : 'png'}`, blob,
      `Background turned white · ${width}×${height}`);
  } finally { URL.revokeObjectURL(url); }
}

export async function processCombined(tool: 'merge' | 'image', files: QueuedFile[], settings: ProcessSettings, onProgress: (id: string, status: QueuedFile['status']) => void): Promise<OutputFile[]> {
  const { PDF } = await import('@libpdf/core');
  const combined = PDF.create();
  for (const item of files) {
    onProgress(item.id, 'processing');
    await pause();
    if (tool === 'merge') {
      const pdf = await loadPdf(item, settings);
      await combined.copyPagesFrom(pdf, Array.from({ length: pdf.getPageCount() }, (_, i) => i));
    } else {
      const bytes = new Uint8Array(await item.file.arrayBuffer());
      const image = combined.embedImage(bytes);
      const page = combined.addPage({ size: 'a4', orientation: image.width > image.height ? 'landscape' : 'portrait' });
      const scale = Math.min((page.width - 48) / image.width, (page.height - 48) / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      page.drawImage(image, { x: (page.width - width) / 2, y: (page.height - height) / 2, width, height });
    }
    onProgress(item.id, 'done');
  }
  return [output(tool === 'merge' ? 'unfold-merged.pdf' : 'unfold-images.pdf', asBlob(await combined.save()), `${combined.getPageCount()} pages · arranged in your chosen order`)];
}

export async function createSample(tool: ToolId): Promise<File> {
  if (tool === 'whitebg') {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 700;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createLinearGradient(0, 0, 1000, 700);
    gradient.addColorStop(0, '#8a6fd8');
    gradient.addColorStop(1, '#6a4fc0');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1000, 700);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.roundRect(260, 130, 480, 440, 26); ctx.fill();
    ctx.fillStyle = '#7855d9';
    ctx.beginPath(); ctx.arc(500, 300, 95, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#28213c';
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Background?', 500, 470);
    ctx.font = '28px sans-serif';
    ctx.fillStyle = '#9a86a7';
    ctx.fillText('Consider it white.', 500, 520);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), 'image/jpeg', 0.92));
    return new File([blob], 'sample-on-purple.jpg', { type: 'image/jpeg' });
  }
  if (tool === 'image') {
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 700;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#f1ecff';
    ctx.fillRect(0, 0, 1000, 700);
    ctx.fillStyle = '#7960df';
    ctx.beginPath(); ctx.arc(740, 245, 250, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d2c5ff';
    ctx.beginPath(); ctx.arc(225, 625, 300, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#28213c'; ctx.font = 'bold 64px sans-serif'; ctx.fillText('A little more possibility.', 65, 360);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), 'image/jpeg', 0.9));
    return new File([blob], 'a-little-possibility.jpg', { type: 'image/jpeg' });
  }
  const { PDF, rgb } = await import('@libpdf/core');
  const pdf = PDF.create();
  for (let i = 0; i < 2; i++) {
    const page = pdf.addPage({ size: 'a4' });
    page.drawRectangle({ x: 0, y: 740, width: page.width, height: 102, color: rgb(0.94, 0.92, 1) });
    page.drawText('unfold', { x: 48, y: 780, size: 30, color: rgb(0.45, 0.33, 0.83) });
    page.drawText(i === 0 ? 'Big ideas. Zero PDF hassles.' : 'Made for your everyday.', { x: 48, y: 672, size: 25, color: rgb(0.14, 0.12, 0.21) });
    const lines = i === 0 ? [
      'Welcome to your sample PDF.',
      'This is a safe little place to try something new.',
      'Unlock, convert, split, or merge it - the possibilities are yours.',
      '',
      'Your files never leave your browser.',
      'No uploads. No accounts. Just a little more flow.',
    ] : [
      'One toolkit. A whole lot of possibility.',
      'Your original files are never changed.',
      'You stay in control, from the first click to the final download.',
      '',
      'Thanks for giving Unfold a try.',
      'Now go make room for the work that matters.',
    ];
    lines.forEach((line, index) => page.drawText(line, { x: 48, y: 618 - index * 28, size: 12, color: rgb(0.38, 0.36, 0.44) }));
    page.drawText(`SAMPLE DOCUMENT  /  ${i + 1} OF 2`, { x: 48, y: 45, size: 9, color: rgb(0.55, 0.52, 0.61) });
  }
  if (tool === 'unlock') pdf.setProtection({ userPassword: 'unfold', ownerPassword: 'unfold', algorithm: 'AES-256' });
  return new File([new Uint8Array(await pdf.save())], tool === 'unlock' ? 'a-little-possibility-locked.pdf' : 'a-little-possibility.pdf', { type: 'application/pdf' });
}

export function downloadFile(file: OutputFile) {
  const url = URL.createObjectURL(file.blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function downloadAll(files: OutputFile[]) {
  if (files.length === 1) { downloadFile(files[0]); return; }
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const names = new Set<string>();
  for (const file of files) {
    let name = file.name;
    let copy = 2;
    while (names.has(name)) {
      name = file.name.replace(/(\.[^.]+)$/, `-${copy++}$1`);
    }
    names.add(name);
    zip.file(name, file.blob);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  downloadFile(output('unfold-your-files.zip', blob));
}
