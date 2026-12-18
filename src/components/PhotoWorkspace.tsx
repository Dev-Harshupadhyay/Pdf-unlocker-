import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, BadgeCheck, Check, ChevronDown, CircleHelp,
  Crop, FileImage, ImagePlus, Info, LoaderCircle, RefreshCw,
  ScanFace, ShieldCheck, Sparkles, Upload, UserRound, WandSparkles, X,
} from 'lucide-react';
import { tools, type ToolId } from '../data/tools';
import {
  exportCanvas, getPhotoDimensions, photoBackgrounds,
  removePersonBackground, renderPassportPhoto, renderPrintSheet,
  type PhotoBackgroundId, type PhotoSheetId, type PhotoSizeId,
} from '../lib/photo-tools';
import type { DialogName } from './Dialog';

interface PhotoWorkspaceProps {
  onToolSelect: (id: ToolId, scroll?: boolean) => void;
  onDialog: (name: DialogName) => void;
  notify: (message: string, error?: boolean) => void;
  onProcessing: (processing: boolean) => void;
}

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const supportedPhoto = (file: File) => /\.(jpe?g|png|webp)$/i.test(file.name) || ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);

export default function PhotoWorkspace({ onToolSelect, onDialog, notify, onProcessing }: PhotoWorkspaceProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const foregroundImageRef = useRef<HTMLImageElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState('');
  const [cutoutUrl, setCutoutUrl] = useState('');
  const [imageReady, setImageReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [permission, setPermission] = useState(false);
  const [stage, setStage] = useState<'model' | 'segment'>('model');
  const [error, setError] = useState('');
  const [size, setSize] = useState<PhotoSizeId>('india');
  const [customWidth, setCustomWidth] = useState(35);
  const [customHeight, setCustomHeight] = useState(45);
  const [background, setBackground] = useState<PhotoBackgroundId>('white');
  const [zoom, setZoom] = useState(14);
  const [focusX, setFocusX] = useState(50);
  const [focusY, setFocusY] = useState(50);
  const [sheet, setSheet] = useState<PhotoSheetId>('single');
  const [format, setFormat] = useState<'jpg' | 'png'>('jpg');
  const [sampleLoading, setSampleLoading] = useState(false);
  const dimensions = useMemo(() => getPhotoDimensions(size, customWidth, customHeight), [size, customWidth, customHeight]);
  const busyLabel = stage === 'model' ? 'Loading the on-device model…' : 'Making the background clean and white…';

  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
      if (cutoutUrl) URL.revokeObjectURL(cutoutUrl);
    };
  }, [sourceUrl, cutoutUrl]);

  useEffect(() => {
    if (!cutoutUrl) {
      foregroundImageRef.current = null;
      setImageReady(false);
      return;
    }
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      foregroundImageRef.current = image;
      setImageReady(true);
    };
    image.onerror = () => { if (!cancelled) setError('We could not prepare that preview. Try the photo again.'); };
    image.src = cutoutUrl;
    return () => { cancelled = true; image.onload = null; image.onerror = null; };
  }, [cutoutUrl]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    const foreground = foregroundImageRef.current;
    if (!canvas || !foreground || !imageReady) return;
    renderPassportPhoto(canvas, foreground, dimensions, { background, zoom, focusX, focusY });
  }, [imageReady, dimensions.widthPx, dimensions.heightPx, background, zoom, focusX, focusY]);

  const setPhoto = (nextFile: File) => {
    setError('');
    if (!supportedPhoto(nextFile)) { setError('Choose a JPG, PNG, or WebP photo.'); return; }
    if (nextFile.size > MAX_FILE_SIZE) { setError('This photo is over 20 MB. Choose a smaller image.'); return; }
    if (!nextFile.size) { setError('This photo is empty. Choose another image.'); return; }
    setFile(nextFile);
    setSourceUrl(URL.createObjectURL(nextFile));
    setCutoutUrl('');
    setImageReady(false);
    foregroundImageRef.current = null;
    setPermission(false);
    setSize('india');
    setBackground('white');
    setZoom(14);
    setFocusX(50);
    setFocusY(50);
    setSheet('single');
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    const photo = Array.from(event.dataTransfer.files)[0];
    if (photo) setPhoto(photo);
  };

  const chooseSample = async () => {
    if (sampleLoading || busy) return;
    setSampleLoading(true);
    setError('');
    try {
      const response = await fetch('/images/sample-portrait.jpg');
      if (!response.ok) throw new Error('The sample photo could not be loaded.');
      const blob = await response.blob();
      setPhoto(new File([blob], 'sample-portrait.jpg', { type: 'image/jpeg' }));
    } catch { setError('The sample image could not be loaded. Check the page and try again.'); }
    finally { setSampleLoading(false); }
  };

  const clearPhoto = () => {
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    if (cutoutUrl) URL.revokeObjectURL(cutoutUrl);
    setFile(null);
    setSourceUrl('');
    setCutoutUrl('');
    setImageReady(false);
    setPermission(false);
    setError('');
  };

  const removeBackground = async () => {
    if (!file || busy) return;
    setError('');
    if (!permission) {
      setError('Please confirm you own this photo or have permission to edit it.');
      return;
    }
    setBusy(true);
    setStage('model');
    onProcessing(true);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    try {
      const resultUrl = await removePersonBackground(file, setStage);
      setCutoutUrl(resultUrl);
      notify('Background cleaned up. Choose a size and save your passport photo.');
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : '';
      setError(message.includes('clear person') || message.includes('person mask')
        ? message
        : 'The on-device photo model could not start. Check your internet connection and try again. Your image stays on this device.');
      notify('We could not remove the background. The original image is untouched.', true);
    } finally {
      setBusy(false);
      onProcessing(false);
    }
  };

  const downloadPhoto = async () => {
    const foreground = foregroundImageRef.current;
    if (!foreground || downloading) return;
    setDownloading(true);
    try {
      let canvas: HTMLCanvasElement;
      let copies = 1;
      if (sheet === 'single') {
        if (!previewCanvasRef.current) throw new Error('The photo preview is not ready yet.');
        canvas = previewCanvasRef.current;
      } else {
        const printSheet = renderPrintSheet(foreground, dimensions, { background, zoom, focusX, focusY }, sheet);
        canvas = printSheet.canvas;
        copies = printSheet.copies;
      }
      const base = (file?.name || 'passport-photo').replace(/\.[^.]+$/, '').replace(/[^a-z0-9-_]+/gi, '-');
      const backgroundTag = background === 'white' ? 'white-bg' : background === 'transparent' ? 'transparent-bg' : `${background}-bg`;
      const sizeTag = `${dimensions.widthMm}x${dimensions.heightMm}mm`;
      const sheetTag = sheet === 'single' ? '' : sheet === '4x6' ? '-4x6-print-sheet' : '-a4-print-sheet';
      const effectiveFormat = background === 'transparent' && sheet === 'single' ? 'png' : sheet === 'single' ? format : 'jpg';
      await exportCanvas(canvas, `${base}-${sizeTag}-${backgroundTag}${sheetTag}.${effectiveFormat}`, effectiveFormat);
      notify(sheet === 'single' ? 'Your photo is ready to download.' : `${copies} passport-size copies are ready on the print sheet.`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not create the download. Try again.');
    } finally { setDownloading(false); }
  };

  const tool = tools.find(item => item.id === 'photo')!;

  return (
    <section className="workspace photo-workspace" id="workspace" aria-label="Passport photo background tool">
      <aside className="tool-sidebar">
        <div className="sidebar-heading">YOUR FILE TOOLKIT <span>{String(tools.length).padStart(2, '0')}</span></div>
        <div className="sidebar-group-label">THE EVERYDAY ESSENTIALS</div>
        <nav className="tool-nav" aria-label="File tools">
          {tools.map((item, index) => <div key={item.id}>
            {index === 3 && <div className="sidebar-group-label second-group">A FEW MORE POSSIBILITIES</div>}
            <button className={`tool-nav-item${item.id === 'photo' ? ' active' : ''}`} onClick={() => onToolSelect(item.id, true)} aria-current={item.id === 'photo' ? 'page' : undefined} disabled={busy}>
              <item.icon size={18} strokeWidth={1.7} /><span>{item.title}</span>{item.id === 'photo' && <span className="active-tool-dot" />}
            </button>
          </div>)}
        </nav>
        <button className="sidebar-promise" onClick={() => onDialog('privacy')}>
          <span className="sidebar-shield"><ShieldCheck size={20} strokeWidth={1.7} /></span>
          <strong>Only on your device.</strong>
          <span>Your photo stays right here.<br />No uploads. No accounts.</span>
          <span className="sidebar-promise-link">That’s our promise <ArrowRight size={12} /></span>
        </button>
      </aside>

      <div className="workspace-main photo-workspace-main">
        <div className="workspace-titlebar">
          <div className="workspace-title-group">
            <span className={`tool-title-icon tool-icon ${tool.color}`}><tool.icon size={25} strokeWidth={1.6} /></span>
            <div><h2>{tool.title}</h2><p>{tool.description}</p></div>
          </div>
          <div className="workspace-title-actions"><span className="batch-badge"><ShieldCheck size={13} />On-device AI</span><button className="icon-button help-button" onClick={() => onDialog('help')} aria-label="Help with passport photos"><CircleHelp size={18} strokeWidth={1.6} /></button></div>
        </div>

        <input ref={inputRef} className="visually-hidden" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" onChange={event => { const next = event.target.files?.[0]; if (next) setPhoto(next); event.target.value = ''; }} aria-label="Choose a portrait photo" tabIndex={-1} />

        {!file ? <div className="photo-landing photo-studio-body">
          <div className={`photo-drop-card${dragging ? ' photo-dragging' : ''}`} onDragEnter={event => { event.preventDefault(); setDragging(true); }} onDragLeave={event => { event.preventDefault(); setDragging(false); }} onDragOver={event => event.preventDefault()} onDrop={onDrop}>
            <div className="photo-upload-orbit"><span className="photo-orbit-halo" /><span className="photo-upload-icon"><ImagePlus size={28} strokeWidth={1.5} /></span><span className="photo-orbit-star">✳</span></div>
            <span className="eyebrow">A CLEANER BACKDROP, A BETTER PHOTO</span>
            <h3>{dragging ? 'Drop it right here.' : 'Make your photo passport-ready.'}</h3>
            <p>Remove a busy background, turn it clean white, and size it for your ID or passport.</p>
            <button className="button button-primary choose-files photo-upload-button" onClick={() => inputRef.current?.click()}><Upload size={16} />Choose a photo</button>
            <button className="text-button photo-sample-button" onClick={chooseSample} disabled={sampleLoading}>{sampleLoading ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}Try our sample portrait</button>
            <span className="photo-file-hint">JPG, PNG, or WebP · up to 20 MB · one portrait at a time</span>
          </div>
          <div className="photo-guide-card">
            <div className="photo-guide-top"><div><span className="eyebrow">MADE FOR THE LITTLE DETAILS</span><h3>Photo size, taken care of.</h3></div><BadgeCheck size={22} /></div>
            <div className="photo-example-frame"><img src="/images/sample-portrait.jpg" alt="Sample portrait before background cleanup" /><span className="photo-example-label"><span /> Background ready</span></div>
            <div className="photo-guide-facts"><div><span className="photo-fact-icon"><ScanFace size={16} /></span><span><strong>Person-aware cleanup</strong><small>Made for portraits and ID photos</small></span></div><div><span className="photo-fact-icon"><Crop size={16} /></span><span><strong>Print-ready dimensions</strong><small>Passport, visa, 4×6, or A4</small></span></div></div>
            <p className="photo-model-note"><ShieldCheck size={13} /> The photo stays on your device. A small AI model loads when you start.</p>
          </div>
        </div> : <div className="photo-studio-body">
          <div className="photo-editor-topline">
            <div><span className="eyebrow">{cutoutUrl ? 'YOUR PHOTO, A LITTLE MORE READY' : 'A GOOD PLACE TO START'}</span><h3>{cutoutUrl ? 'Fine-tune your passport photo.' : 'Check your photo, then clean it up.'}</h3><p>{file.name} <span>·</span> {(file.size / (1024 * 1024)).toFixed(1)} MB</p></div>
            <button className="text-button photo-change-button" onClick={() => inputRef.current?.click()} disabled={busy}><RefreshCw size={14} />Change photo</button>
          </div>
          <div className="photo-editor-grid">
            <div className="photo-preview-card">
              <div className="photo-card-heading"><span><FileImage size={15} />Photo preview</span><small>{cutoutUrl ? `${dimensions.widthPx} × ${dimensions.heightPx} px · 300 DPI` : 'Original photo'}</small></div>
              <div className={`photo-preview-stage${cutoutUrl ? ' photo-output-stage' : ''}`}>
                {cutoutUrl ? <div className="passport-canvas-frame" style={{ aspectRatio: `${dimensions.widthPx} / ${dimensions.heightPx}` }}>
                  <canvas ref={previewCanvasRef} aria-label="Passport photo with selected background" />
                </div> : <img className="photo-original-preview" src={sourceUrl} alt="Selected photo preview" />}
                {!cutoutUrl && <span className="original-image-tag"><UserRound size={13} /> Original image</span>}
              </div>
              <div className="photo-preview-caption"><span><ShieldCheck size={13} />Nothing is uploaded.</span><span>{cutoutUrl ? `${dimensions.widthMm} × ${dimensions.heightMm} mm` : 'Your original stays unchanged.'}</span></div>
            </div>

            <div className="photo-controls-card">
              {!cutoutUrl ? <div className="photo-before-controls">
                <div className="photo-control-title"><span className="photo-control-icon"><WandSparkles size={16} /></span><div><strong>Next, let the background go.</strong><p>The person and clothing stay; the background becomes white.</p></div></div>
                <div className="photo-feature-list"><span><Check size={14} />Passport size presets</span><span><Check size={14} />Edge-softened person cutout</span><span><Check size={14} />No camera or server upload</span></div>
                <div className="photo-sizing-note"><Info size={14} /><span>Best with one well-lit person, facing the camera, with head and shoulders visible.</span></div>
              </div> : <>
                <div className="photo-control-heading"><div><span className="eyebrow">MAKE IT FIT</span><h3>Photo settings</h3></div><button className="icon-button photo-retry-button" onClick={removeBackground} disabled={busy} aria-label="Re-run background removal" title="Re-run background removal"><WandSparkles size={16} /></button></div>
                <div className="photo-field-block">
                  <div className="photo-field-label"><label htmlFor="photo-size">Photo size</label><span>300 DPI</span></div>
                  <div className="photo-select-wrap"><select id="photo-size" value={size} onChange={event => setSize(event.target.value as PhotoSizeId)}><option value="india">Passport / ID · 35 × 45 mm</option><option value="square">Square visa · 51 × 51 mm</option><option value="custom">Custom dimensions…</option></select><ChevronDown size={15} /></div>
                </div>
                {size === 'custom' && <div className="photo-custom-size"><label>Width <span>mm</span><input aria-label="Custom photo width in millimeters" type="number" min="15" max="100" value={customWidth} onChange={event => setCustomWidth(Number(event.target.value))} /></label><X size={13} /><label>Height <span>mm</span><input aria-label="Custom photo height in millimeters" type="number" min="15" max="100" value={customHeight} onChange={event => setCustomHeight(Number(event.target.value))} /></label></div>}
                <div className="photo-field-block">
                  <div className="photo-field-label"><span>Background</span><span>Choose a finish</span></div>
                  <div className="photo-background-swatches" role="group" aria-label="Background color">
                    {(Object.keys(photoBackgrounds) as PhotoBackgroundId[]).map(id => <button key={id} type="button" className={`photo-swatch${background === id ? ' selected' : ''}`} onClick={() => setBackground(id)} aria-pressed={background === id} title={photoBackgrounds[id].label}>
                      <span className={`swatch-color swatch-${id}`}>{id === 'transparent' && <span className="checker-mark" />}</span><span>{photoBackgrounds[id].label}</span>{background === id && <Check size={12} />}
                    </button>)}
                  </div>
                </div>
                <div className="photo-range-block">
                  <div className="photo-field-label"><label htmlFor="photo-zoom">Zoom</label><span>{Math.round(100 + zoom * 0.7)}%</span></div>
                  <input id="photo-zoom" type="range" min="0" max="100" value={zoom} onChange={event => setZoom(Number(event.target.value))} />
                </div>
                <div className="photo-range-block">
                  <div className="photo-field-label"><label htmlFor="photo-vertical">Vertical position</label><span>{focusY < 45 ? 'Move up' : focusY > 55 ? 'Move down' : 'Centered'}</span></div>
                  <input id="photo-vertical" type="range" min="0" max="100" value={focusY} onChange={event => setFocusY(Number(event.target.value))} />
                </div>
                <div className="photo-field-block photo-sheet-field">
                  <div className="photo-field-label"><label htmlFor="photo-sheet">Print layout</label><span>{sheet === 'single' ? 'Single photo' : sheet === '4x6' ? '4 × 6 in' : 'A4 page'}</span></div>
                  <div className="photo-select-wrap"><select id="photo-sheet" value={sheet} onChange={event => setSheet(event.target.value as PhotoSheetId)}><option value="single">Single photo</option><option value="4x6">4 × 6 in print sheet</option><option value="a4">A4 print sheet</option></select><ChevronDown size={15} /></div>
                </div>
                <div className="photo-field-block photo-format-field">
                  <div className="photo-field-label"><label htmlFor="photo-format">File format</label><span>{background === 'transparent' ? 'PNG needed for transparency' : 'High quality'}</span></div>
                  <div className="photo-select-wrap"><select id="photo-format" value={background === 'transparent' && sheet === 'single' ? 'png' : format} onChange={event => setFormat(event.target.value as 'jpg' | 'png')} disabled={background === 'transparent' && sheet === 'single'}><option value="jpg">JPG · smaller file</option><option value="png">PNG · crisp edges</option></select><ChevronDown size={15} /></div>
                </div>
              </>}
            </div>
          </div>
          <div className="photo-permission-row"><label><input type="checkbox" checked={permission} onChange={event => { setPermission(event.target.checked); if (event.target.checked) setError(''); }} disabled={busy} /><span>I own this photo or have permission to edit it.</span></label><button className="icon-button" aria-label="Why do you ask for permission?" onClick={() => onDialog('permission')}><CircleHelp size={14} /></button></div>
          {error && <div className="photo-alert" role="alert"><Info size={15} /><span>{error}</span><button className="icon-button" aria-label="Dismiss message" onClick={() => setError('')}><X size={13} /></button></div>}
        </div>}

        <div className="workspace-footer photo-workspace-footer">
          <span className="footer-safety"><ShieldCheck size={16} strokeWidth={1.7} /><span>{cutoutUrl ? 'Your original is still safe.' : 'Your photo stays yours.'}<small>{cutoutUrl ? 'New file on download. Original untouched.' : 'Local processing. No image upload.'}</small></span></span>
          <div className="result-actions">
            {busy && <span className="photo-working-label"><LoaderCircle size={15} className="spin" />{busyLabel}</span>}
            {!busy && file && <button className="text-button photo-start-over" onClick={clearPhoto}><X size={14} />Start over</button>}
            {!file && <span className="photo-local-badge"><ShieldCheck size={13} />Private by design</span>}
            {file && !cutoutUrl && <button className="button button-primary workspace-action" onClick={removeBackground} disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}{busy ? 'Cleaning up…' : 'Make background white'}<ArrowRight size={16} /></button>}
            {cutoutUrl && !busy && <button className="button button-primary workspace-action" onClick={downloadPhoto} disabled={downloading || !imageReady}>{downloading ? <LoaderCircle size={16} className="spin" /> : <ArrowDownToLine size={16} />}{downloading ? 'Preparing download…' : sheet === 'single' ? 'Download photo' : `Download ${sheet === '4x6' ? '4×6' : 'A4'} sheet`}<ArrowDownToLine size={15} /></button>}
          </div>
        </div>
      </div>
    </section>
  );
}
