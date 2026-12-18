import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, Check, ChevronDown, CircleHelp, Download,
  FileImage, ImagePlus, Info, LoaderCircle, Maximize2, Minus, Moon,
  Plus, RefreshCw, ShieldCheck, Sparkles, Sun, Upload, WandSparkles, X,
} from 'lucide-react';
import { tools, type ToolId } from '../data/tools';
import {
  removeImageBackground, type BgFormat, type BgMode, type BgQuality, type BgStage,
} from '../lib/bg-remove';
import {
  downloadAll, downloadFile, formatSize, type OutputFile,
} from '../lib/pdf-tools';
import type { DialogName } from './Dialog';

interface BackgroundStudioProps {
  onToolSelect: (id: ToolId, scroll?: boolean) => void;
  onDialog: (name: DialogName) => void;
  notify: (message: string, error?: boolean) => void;
  onProcessing: (processing: boolean) => void;
}

interface StudioFile {
  id: string;
  file: File;
  width: number;
  height: number;
  status: 'ready' | 'processing' | 'done' | 'error';
  error?: string;
  resultUrl?: string;
  resultBlob?: Blob;
  resultName?: string;
  method?: 'person-ai' | 'smart-color';
}

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_FILES = 20;
const supportedImage = (file: File) =>
  /\.(jpe?g|png|webp)$/i.test(file.name) || ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);

const stageLabel: Record<BgStage, string> = {
  decode: 'Reading your image…',
  model: 'Detecting the subject…',
  composite: 'Applying your background…',
};

const modeCards: { id: BgMode; label: string; hint: string; swatch: string }[] = [
  { id: 'white', label: 'Pure white', hint: '#FFFFFF · studio look', swatch: 'bs-swatch-white' },
  { id: 'transparent', label: 'Transparent', hint: 'PNG or WebP alpha', swatch: 'bs-swatch-transparent' },
  { id: 'color', label: 'Custom color', hint: 'Pick any color', swatch: 'bs-swatch-custom' },
];

const colorPresets = ['#ffffff', '#f8fafc', '#000000', '#1d4ed8', '#16a34a', '#fef3c7'];

export default function BackgroundStudio({ onToolSelect, onDialog, notify, onProcessing }: BackgroundStudioProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const splitDragging = useRef(false);
  const panDragging = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);

  const [files, setFiles] = useState<StudioFile[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [mode, setMode] = useState<BgMode>('white');
  const [color, setColor] = useState('#ffffff');
  const [quality, setQuality] = useState<BgQuality>('ultra');
  const [shadow, setShadow] = useState(true);
  const [format, setFormat] = useState<BgFormat>('png');
  const [tolerance, setTolerance] = useState(45);
  const [feather, setFeather] = useState(25);
  const [fineTune, setFineTune] = useState(false);
  const [permission, setPermission] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<BgStage>('decode');
  const [dragging, setDragging] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [split, setSplit] = useState(50);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dark, setDark] = useState(() => localStorage.getItem('unfold-bg-dark') === '1');

  const tool = tools.find(item => item.id === 'whitebg')!;
  const selected = files.find(item => item.id === selectedId) ?? files[0];
  const hasResults = files.some(item => item.status === 'done');

  const resultFiles: OutputFile[] = files
    .filter(item => item.status === 'done' && item.resultBlob && item.resultName)
    .map(item => ({ id: item.id, name: item.resultName!, blob: item.resultBlob! }));

  const completed = files.filter(item => item.status === 'done' || item.status === 'error').length;
  const progress = files.length ? Math.round(completed / files.length * 100) : 0;

  // One stable object URL per selected file — avoids preview reloads on every render.
  const selectedFile = selected?.file;
  const beforeUrl = useMemo(() => (selectedFile ? URL.createObjectURL(selectedFile) : ''), [selectedFile]);
  const afterUrl = selected?.resultUrl ?? '';

  useEffect(() => () => { if (beforeUrl) URL.revokeObjectURL(beforeUrl); }, [beforeUrl]);
  const filesRef = useRef(files);
  filesRef.current = files;
  useEffect(() => () => {
    filesRef.current.forEach(item => { if (item.resultUrl) URL.revokeObjectURL(item.resultUrl); });
  }, []);
  useEffect(() => { setSplit(50); setZoom(1); setPan({ x: 0, y: 0 }); }, [selectedId, afterUrl]);
  useEffect(() => { localStorage.setItem('unfold-bg-dark', dark ? '1' : '0'); }, [dark]);

  // Wheel zoom (non-passive so the page does not scroll while zooming the preview).
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!afterUrl) return;
      event.preventDefault();
      setZoom(current => Math.min(4, Math.max(1, current * (event.deltaY < 0 ? 1.12 : 1 / 1.12))));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [afterUrl]);

  const invalidate = () => {
    setFiles(current => current.map(item => {
      if (item.resultUrl) URL.revokeObjectURL(item.resultUrl);
      return { ...item, status: 'ready' as const, error: undefined, resultUrl: undefined, resultBlob: undefined, resultName: undefined, method: undefined };
    }));
  };

  const changeSetting = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    if (files.some(item => item.status === 'done')) invalidate();
  };

  const addFiles = async (incoming: File[]) => {
    if (busy) return;
    const accepted: StudioFile[] = [];
    let rejection = '';
    for (const file of incoming) {
      if (accepted.length + files.length + accepted.length >= MAX_FILES) { rejection = `You can work with up to ${MAX_FILES} images at once.`; break; }
      if (!supportedImage(file)) { rejection = 'Choose a JPG, PNG, or WebP image.'; continue; }
      if (file.size > MAX_FILE_SIZE) { rejection = `${file.name} is over the 25 MB limit.`; continue; }
      if (!file.size) { rejection = `${file.name} is empty. Please choose another file.`; continue; }
      if (files.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)) continue;
      try {
        const bitmap = await createImageBitmap(file);
        const { width, height } = bitmap;
        bitmap.close();
        if (!width || !height) throw new Error();
        accepted.push({ id: crypto.randomUUID(), file, width, height, status: 'ready' });
      } catch {
        rejection = `${file.name} could not be opened as an image.`;
      }
    }
    if (accepted.length) {
      invalidate();
      setFiles(current => [...current, ...accepted]);
      setSelectedId(current => current || accepted[0].id);
      setError('');
    }
    if (rejection) { setError(rejection); notify(rejection, true); }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault(); event.stopPropagation(); setDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  };

  const chooseSample = async () => {
    if (sampleLoading || busy) return;
    setSampleLoading(true);
    setError('');
    try {
      const response = await fetch('/images/sample-portrait.jpg');
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      await addFiles([new File([blob], 'sample-portrait.jpg', { type: 'image/jpeg' })]);
    } catch {
      const message = 'The sample image could not be loaded. Drop in one of your own photos instead.';
      setError(message); notify(message, true);
    } finally { setSampleLoading(false); }
  };

  const removeFile = (id: string) => {
    setFiles(current => {
      const target = current.find(item => item.id === id);
      if (target?.resultUrl) URL.revokeObjectURL(target.resultUrl);
      return current.filter(item => item.id !== id);
    });
    setSelectedId(current => current === id ? '' : current);
    setError('');
  };

  const clearAll = () => {
    files.forEach(item => { if (item.resultUrl) URL.revokeObjectURL(item.resultUrl); });
    setFiles([]); setSelectedId(''); setError(''); setPermission(false);
  };

  const run = async () => {
    if (busy || !files.length) return;
    setError('');
    if (!permission) {
      setError('Please confirm that you own these images or have permission to edit them.');
      return;
    }
    invalidate();
    setBusy(true);
    onProcessing(true);
    const effectiveFormat: BgFormat = mode === 'transparent' && format === 'jpg' ? 'png' : format;
    const settings = { mode, color, quality, shadow: mode === 'white' ? shadow : false, format: effectiveFormat, tolerance, feather };
    let failures = 0;
    let finished = 0;
    try {
      for (const item of files) {
        setFiles(current => current.map(entry => entry.id === item.id ? { ...entry, status: 'processing' as const, error: undefined } : entry));
        try {
          const result = await removeImageBackground(item.file, settings, setStage);
          const extension = effectiveFormat;
          const suffix = mode === 'white' ? 'white-bg' : mode === 'transparent' ? 'transparent' : 'custom-bg';
          const stem = item.file.name.replace(/\.[^.]+$/, '');
          const resultUrl = URL.createObjectURL(result.blob);
          setFiles(current => current.map(entry => entry.id === item.id
            ? { ...entry, status: 'done' as const, resultUrl, resultBlob: result.blob, resultName: `${stem}-${suffix}.${extension}`, method: result.method, width: result.width, height: result.height }
            : entry));
          finished++;
        } catch (problem) {
          const message = problem instanceof Error && problem.message ? problem.message : 'This image could not be processed. Your original is untouched.';
          setFiles(current => current.map(entry => entry.id === item.id ? { ...entry, status: 'error' as const, error: message } : entry));
          failures++;
        }
      }
      if (finished) {
        setSelectedId(current => current || files[0]?.id || '');
        notify(`${finished} ${finished === 1 ? 'image is' : 'images are'} ready — all done, all on your device.`);
      }
      if (failures) setError(`${failures} ${failures === 1 ? 'image' : 'images'} couldn’t be processed. Check the message next to the file and try again.`);
    } finally {
      setBusy(false);
      onProcessing(false);
    }
  };

  const handleDownloadAll = async () => {
    if (!resultFiles.length || downloading) return;
    setDownloading(true);
    try {
      await downloadAll(resultFiles);
      notify(resultFiles.length > 1 ? 'Your ZIP download is ready. A little less admin, done.' : 'Download started. Go make something happen.');
    } catch {
      notify('We couldn’t create your download. Try downloading files individually.', true);
    } finally { setDownloading(false); }
  };

  const onFramePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!afterUrl) return;
    if (zoom > 1) {
      panDragging.current = { x: event.clientX, y: event.clientY, tx: pan.x, ty: pan.y };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    splitDragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateSplit(event);
  };

  const updateSplit = (event: ReactPointerEvent<HTMLDivElement> | { clientX: number; clientY: number }) => {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    setSplit(Math.min(98, Math.max(2, ((event.clientX - rect.left) / rect.width) * 100)));
  };

  const onFramePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (panDragging.current) {
      setPan({ x: panDragging.current.tx + (event.clientX - panDragging.current.x), y: panDragging.current.ty + (event.clientY - panDragging.current.y) });
    } else if (splitDragging.current) {
      updateSplit(event);
    }
  };

  const onFramePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    splitDragging.current = false;
    panDragging.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const actionLabel = busy
    ? stageLabel[stage]
    : hasResults
      ? (resultFiles.length > 1 ? `Download all (${resultFiles.length})` : 'Download file')
      : mode === 'white' ? 'Make background white' : mode === 'transparent' ? 'Remove background' : 'Apply background';

  const permissionRow = (
    <div className={`permission-row bs-permission${error && !permission && files.length ? ' permission-error' : ''}`}>
      <label><input type="checkbox" checked={permission} onChange={event => { setPermission(event.target.checked); if (event.target.checked) setError(''); }} disabled={busy} /><span>I own these images or have permission to edit them.</span></label>
      <button className="icon-button" aria-label="Why do we ask for permission?" onClick={() => onDialog('permission')}><CircleHelp size={14} /></button>
    </div>
  );

  const alert = error && (
    <div className="bs-alert" role="alert"><Info size={15} /><span>{error}</span><button className="icon-button" aria-label="Dismiss message" onClick={() => setError('')}><X size={13} /></button></div>
  );

  return (
    <section className={`workspace bg-studio${dark ? ' bs-dark' : ''}`} id="workspace" aria-label="Background remover studio">
      <aside className="tool-sidebar">
        <div className="sidebar-heading">YOUR FILE TOOLKIT <span>{String(tools.length).padStart(2, '0')}</span></div>
        <div className="sidebar-group-label">THE EVERYDAY ESSENTIALS</div>
        <nav className="tool-nav" aria-label="File tools">
          {tools.map((item, index) => <div key={item.id}>
            {index === 3 && <div className="sidebar-group-label second-group">A FEW MORE POSSIBILITIES</div>}
            <button className={`tool-nav-item${item.id === 'whitebg' ? ' active' : ''}`} onClick={() => onToolSelect(item.id, true)} aria-current={item.id === 'whitebg' ? 'page' : undefined} disabled={busy}>
              <item.icon size={18} strokeWidth={1.7} /><span>{item.title}</span>{item.id === 'whitebg' && <span className="active-tool-dot" />}
            </button>
          </div>)}
        </nav>
        <button className="sidebar-promise" onClick={() => onDialog('privacy')}>
          <span className="sidebar-shield"><ShieldCheck size={20} strokeWidth={1.7} /></span>
          <strong>Only on your device.</strong>
          <span>Your photos never leave<br />this browser. Ever.</span>
          <span className="sidebar-promise-link">That’s our promise <ArrowRight size={12} /></span>
        </button>
      </aside>

      <div className="workspace-main bs-main">
        <div className="workspace-titlebar">
          <div className="workspace-title-group">
            <span className={`tool-title-icon tool-icon ${tool.color}`}><tool.icon size={25} strokeWidth={1.6} /></span>
            <div><h2>{tool.title}</h2><p>{tool.description}</p></div>
          </div>
          <div className="workspace-title-actions">
            <span className="batch-badge"><WandSparkles size={13} /> AI + smart detection</span>
            <button className="icon-button bs-theme-toggle" onClick={() => setDark(value => !value)} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button className="icon-button help-button" onClick={() => onDialog('help')} aria-label="Help with background removal"><CircleHelp size={18} strokeWidth={1.6} /></button>
          </div>
        </div>

        <input ref={inputRef} className="visually-hidden" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" multiple onChange={event => { addFiles(Array.from(event.target.files || [])); event.target.value = ''; }} aria-label="Choose JPG, PNG, or WebP images" tabIndex={-1} />

        {files.length === 0 ? (
          <div className="bs-landing">
            <div className={`bs-drop-card${dragging ? ' bs-dragging' : ''}`} onDragEnter={event => { event.preventDefault(); setDragging(true); }} onDragLeave={event => { event.preventDefault(); setDragging(false); }} onDragOver={event => event.preventDefault()} onDrop={onDrop}>
              <div className="bs-orbit"><span className="bs-orbit-halo" /><span className="bs-upload-icon"><ImagePlus size={30} strokeWidth={1.5} /></span><span className="bs-orbit-star">✳</span></div>
              <span className="eyebrow">STUDIO-GRADE CUT-OUTS, RIGHT IN YOUR BROWSER</span>
              <h3>{dragging ? 'Drop it right here.' : 'Remove any background in one click.'}</h3>
              <p>Person-aware AI keeps faces, hair and clothing natural — then paints a pure white background behind them. Everything else uses smart color detection.</p>
              <button className="button bs-glow-button" onClick={() => inputRef.current?.click()}><Upload size={16} />Choose images</button>
              <button className="text-button bs-sample-button" onClick={chooseSample} disabled={sampleLoading}>{sampleLoading ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}Try a sample image</button>
              <div className="bs-chip-row">
                <span><Check size={12} />JPG · PNG · WebP</span>
                <span><Check size={12} />Batch up to 20</span>
                <span><Check size={12} />Before / after slider</span>
                <span><Check size={12} />Original resolution</span>
                <span><Check size={12} />100% on-device</span>
              </div>
              <span className="bs-upload-hint">Up to 25 MB each · drag & drop welcome · nothing is ever uploaded</span>
            </div>
          </div>
        ) : (
          <div className="bs-workspace-body">
            <div className="bs-topline">
              <div><span className="eyebrow">{hasResults ? 'YOUR RESULTS, READY TO SAVE' : 'YOUR LITTLE STACK'}</span><h3>{hasResults ? 'Looking sharp. Download when ready.' : 'Set the look, then remove the background.'}</h3></div>
              <div className="bs-topline-actions">
                <button className="text-button" onClick={() => inputRef.current?.click()} disabled={busy}><Plus size={13} />Add images</button>
                <button className="text-button" onClick={clearAll} disabled={busy}><X size={13} />Clear all</button>
              </div>
            </div>
            {busy && <div className="bs-progress"><div className="bs-progress-track"><span style={{ width: `${Math.max(6, progress)}%` }} /></div><small>{completed} of {files.length} · {stageLabel[stage]}</small></div>}

            <div className="bs-grid">
              <div className="bs-column">
                <div className={`bs-card bs-queue${dragging ? ' bs-dragging' : ''}`} onDragEnter={event => { event.preventDefault(); setDragging(true); }} onDragLeave={event => { event.preventDefault(); setDragging(false); }} onDragOver={event => event.preventDefault()} onDrop={onDrop}>
                  <div className="bs-card-heading"><span><FileImage size={15} />Your images</span><small>{files.length} / {MAX_FILES}</small></div>
                  <div className="bs-file-list">
                    {files.map(item => (
                      <button key={item.id} className={`bs-file-row status-${item.status}${selected?.id === item.id ? ' bs-selected' : ''}`} onClick={() => setSelectedId(item.id)} type="button">
                        <span className="bs-file-thumb">{item.status === 'processing' ? <LoaderCircle size={16} className="spin" /> : <ImagePlus size={16} />}</span>
                        <span className="bs-file-meta">
                          <strong title={item.file.name}>{item.file.name}</strong>
                          <small>{item.width} × {item.height} px<span>·</span>{formatSize(item.file.size)}{item.method && <><span>·</span>{item.method === 'person-ai' ? 'AI cut-out' : 'Smart color'}</>}</small>
                          {item.status === 'error' && <em className="bs-file-error">{item.error}</em>}
                        </span>
                        {item.status === 'done' && <Check size={15} className="bs-file-done" />}
                        {!busy && <span className="bs-file-remove" role="button" tabIndex={0} aria-label={`Remove ${item.file.name}`} onClick={event => { event.stopPropagation(); removeFile(item.id); }} onKeyDown={event => { if (event.key === 'Enter') { event.stopPropagation(); removeFile(item.id); } }}><X size={13} /></span>}
                      </button>
                    ))}
                  </div>
                  <span className="bs-queue-hint"><ShieldCheck size={12} />Drop more images here, too.</span>
                </div>

                <div className="bs-card bs-settings">
                  <div className="bs-card-heading"><span><WandSparkles size={15} />Background</span><small>One-click modes</small></div>
                  <div className="bs-mode-grid" role="group" aria-label="Background mode">
                    {modeCards.map(card => (
                      <button key={card.id} type="button" className={`bs-mode-card bs-mode-${card.id}${mode === card.id ? ' bs-mode-active' : ''}`} onClick={() => changeSetting(setMode)(card.id)} aria-pressed={mode === card.id} disabled={busy}>
                        <span className={`bs-mode-swatch ${card.swatch}`} />
                        <span><strong>{card.label}</strong><small>{card.hint}</small></span>
                        {mode === card.id && <Check size={13} />}
                      </button>
                    ))}
                  </div>

                  {mode === 'color' && (
                    <div className="bs-color-row">
                      {colorPresets.map(preset => <button key={preset} type="button" className={`bs-color-preset${color.toLowerCase() === preset ? ' bs-color-active' : ''}`} style={{ background: preset }} onClick={() => changeSetting(setColor)(preset)} aria-label={`Background color ${preset}`} disabled={busy} />)}
                      <label className="bs-color-picker" title="Pick a custom color">
                        <input type="color" value={color} onChange={event => changeSetting(setColor)(event.target.value)} disabled={busy} aria-label="Custom background color" />
                        <span>{color.toUpperCase()}</span>
                      </label>
                    </div>
                  )}

                  <div className="bs-field-row">
                    <label className="bs-field" htmlFor="bs-quality">
                      <span>Processing quality</span>
                      <span className="bs-select-wrap">
                        <select id="bs-quality" className="bs-quality" value={quality} onChange={event => changeSetting(setQuality)(event.target.value as BgQuality)} disabled={busy}>
                          <option value="ultra">Ultra High · finest edges</option>
                          <option value="high">High · balanced</option>
                          <option value="standard">Standard · fastest</option>
                        </select>
                        <ChevronDown size={14} />
                      </span>
                    </label>
                    <label className="bs-field" htmlFor="bs-format">
                      <span>Download as</span>
                      <span className="bs-select-wrap">
                        <select id="bs-format" className="bs-format" value={mode === 'transparent' && format === 'jpg' ? 'png' : format} onChange={event => changeSetting(setFormat)(event.target.value as BgFormat)} disabled={busy}>
                          <option value="png">PNG · lossless</option>
                          <option value="jpg" disabled={mode === 'transparent'}>JPG · smaller</option>
                          <option value="webp">WebP · modern</option>
                        </select>
                        <ChevronDown size={14} />
                      </span>
                    </label>
                  </div>

                  {mode !== 'transparent' && (
                    <button type="button" className={`bs-shadow-toggle${shadow ? ' bs-on' : ''}`} onClick={() => changeSetting(setShadow)(!shadow)} aria-pressed={shadow} disabled={busy}>
                      <span className="bs-switch"><span /></span>
                      Soft natural shadow <small>enabled by default</small>
                    </button>
                  )}

                  <button type="button" className="bs-fine-tune-toggle" onClick={() => setFineTune(value => !value)} aria-expanded={fineTune}>
                    Fine-tune detection <ChevronDown size={13} className={fineTune ? 'rotate' : ''} />
                  </button>
                  {fineTune && (
                    <div className="bs-fine-tune">
                      <p>Applies to smart color detection — portraits are handled by the AI mask.</p>
                      <label className="range-field" htmlFor="bs-tolerance"><span>Background match <em>{tolerance}</em></span><input id="bs-tolerance" type="range" min={10} max={120} value={tolerance} onChange={event => changeSetting(setTolerance)(Number(event.target.value))} disabled={busy} /></label>
                      <label className="range-field" htmlFor="bs-feather"><span>Edge softness <em>{feather}</em></span><input id="bs-feather" type="range" min={0} max={80} value={feather} onChange={event => changeSetting(setFeather)(Number(event.target.value))} disabled={busy} /></label>
                    </div>
                  )}
                </div>
              </div>

              <div className="bs-column">
                <div className="bs-card bs-preview-card">
                  <div className="bs-card-heading">
                    <span><Maximize2 size={15} />Preview</span>
                    <small>{selected ? `${selected.width} × ${selected.height} px · ${formatSize(selected.file.size)}` : 'No image selected'}</small>
                  </div>
                  <div className="bs-stage" ref={stageRef}>
                    <div className="bs-zoom-layer" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
                      {!beforeUrl ? (
                        <div className="bs-empty-preview"><ImagePlus size={26} /><span>Add an image to preview it here.</span></div>
                      ) : (
                        <div
                          className={`ba-frame${afterUrl ? ' ba-ready' : ''}`}
                          ref={frameRef}
                          style={{ aspectRatio: selected ? `${selected.width} / ${selected.height}` : '4 / 3' }}
                          onPointerDown={onFramePointerDown}
                          onPointerMove={onFramePointerMove}
                          onPointerUp={onFramePointerUp}
                          onPointerCancel={onFramePointerUp}
                        >
                          {afterUrl
                            ? <>
                              <img className="ba-img" src={afterUrl} alt="Background removed result" draggable={false} />
                              <div className="ba-before" style={{ width: `${split}%` }}>
                                <img src={beforeUrl} alt="Original image" draggable={false} />
                              </div>
                              <div className="ba-handle" style={{ left: `${split}%` }} role="slider" tabIndex={0} aria-label="Before and after comparison" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split)} onKeyDown={event => { if (event.key === 'ArrowLeft') setSplit(value => Math.max(2, value - 4)); if (event.key === 'ArrowRight') setSplit(value => Math.min(98, value + 4)); }}>
                                <span>‹</span><span>›</span>
                              </div>
                              <span className="ba-tag ba-tag-before">Before</span>
                              <span className="ba-tag ba-tag-after">After</span>
                            </>
                            : <img className="ba-img" src={beforeUrl} alt="Selected image preview" draggable={false} />}
                          {!afterUrl && <span className="bs-original-tag"><Sparkles size={12} /> Original · ready to process</span>}
                        </div>
                      )}
                    </div>
                    {busy && <div className="bs-busy-veil"><LoaderCircle size={26} className="spin" /><span>{stageLabel[stage]}</span></div>}
                  </div>
                  <div className="bs-zoom-bar">
                    <span className="bs-method-badge">{selected?.method === 'person-ai' ? <><WandSparkles size={12} />AI person cut-out</> : selected?.method === 'smart-color' ? <><Sparkles size={12} />Smart color detection</> : <><ShieldCheck size={12} />Nothing leaves your device</>}</span>
                    <span className="bs-zoom-controls">
                      <button className="icon-button" onClick={() => setZoom(value => Math.max(1, value - 0.25))} aria-label="Zoom out" disabled={!afterUrl || zoom <= 1}><Minus size={14} /></button>
                      <small>{Math.round(zoom * 100)}%</small>
                      <button className="icon-button" onClick={() => setZoom(value => Math.min(4, value + 0.25))} aria-label="Zoom in" disabled={!afterUrl || zoom >= 4}><Plus size={14} /></button>
                      <button className="icon-button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} aria-label="Reset zoom" disabled={zoom === 1 && pan.x === 0 && pan.y === 0}><RefreshCw size={13} /></button>
                    </span>
                  </div>
                  <div className="bs-preview-caption">
                    <span><ShieldCheck size={13} />Subject pixels stay original — no filters, ever.</span>
                    <span>{afterUrl ? 'Drag the handle to compare · scroll to zoom' : 'Process to unlock before / after'}</span>
                  </div>
                </div>

                {hasResults && (
                  <div className="bs-card bs-results">
                    <div className="bs-card-heading"><span><ArrowDownToLine size={15} />Results</span><small>{resultFiles.length} ready</small></div>
                    <div className="output-list">
                      {files.filter(item => item.status === 'done' && item.resultUrl).map(item => (
                        <div className="output-row" key={item.id}>
                          <span className="output-file-icon"><FileImage size={23} strokeWidth={1.5} /><span>{item.resultName?.split('.').pop()?.toUpperCase()}</span></span>
                          <div className="output-file-info"><strong title={item.resultName}>{item.resultName}</strong><small>{item.resultBlob ? formatSize(item.resultBlob.size) : ''}<span>·</span>{item.width} × {item.height} px<span>·</span>{item.method === 'person-ai' ? 'AI cut-out' : 'Smart color'}</small></div>
                          <button className="download-one icon-button" aria-label={`Download ${item.resultName}`} title="Download file" onClick={() => downloadFile({ id: item.id, name: item.resultName!, blob: item.resultBlob! })}><Download size={18} /></button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {permissionRow}
            {alert}
          </div>
        )}

        <div className="workspace-footer bs-footer">
          <span className="footer-safety"><ShieldCheck size={16} strokeWidth={1.7} /><span>{hasResults ? 'All done. All yours.' : 'Your photos stay yours. Always.'}<small>{hasResults ? 'Download your files before closing this tab.' : 'No uploads. No sign-ups. No worries.'}</small></span></span>
          <div className="result-actions">
            {hasResults && !busy && <button className="text-button start-over" onClick={clearAll}><RefreshCw size={14} />Start fresh</button>}
            {busy && <span className="bs-working-label"><LoaderCircle size={15} className="spin" />{stageLabel[stage]}</span>}
            {hasResults && !busy ? (
              <button className="button bs-glow-button workspace-action" onClick={handleDownloadAll} disabled={downloading}>
                {downloading ? <LoaderCircle size={16} className="spin" /> : <Download size={16} />}{downloading ? 'Preparing download…' : actionLabel}{!downloading && <ArrowDownToLine size={15} />}
              </button>
            ) : (
              <button className="button bs-glow-button workspace-action" onClick={run} disabled={busy || !files.length}>
                {busy ? <LoaderCircle size={16} className="spin" /> : <WandSparkles size={16} />}{actionLabel}{!busy && <ArrowRight size={16} />}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
