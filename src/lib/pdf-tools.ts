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
