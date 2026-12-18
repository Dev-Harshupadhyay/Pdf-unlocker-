import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, Check, ChevronDown,
  CircleCheck, CircleHelp, Download, Eye, EyeOff, File, FileCheck2, FileText,
  FileUp, Info, KeyRound, Layers3, LoaderCircle, LockKeyhole, PaintBucket,
  Plus, RotateCcw, ShieldCheck, Sparkles, Trash2, Upload, X,
} from 'lucide-react';
import { getTool, tools, type ToolId } from '../data/tools';
import {
  createSample, downloadAll, downloadFile, formatSize, processCombined,
  processOne, readableError, type OutputFile, type QueuedFile,
} from '../lib/pdf-tools';
import type { DialogName } from './Dialog';

interface WorkspaceProps {
  activeTool: ToolId;
  onToolSelect: (id: ToolId, scroll?: boolean) => void;
  onDialog: (name: DialogName) => void;
  notify: (message: string, error?: boolean) => void;
  onProcessing: (processing: boolean) => void;
}

export default function Workspace({ activeTool, onToolSelect, onDialog, notify, onProcessing }: WorkspaceProps) {
  const tool = getTool(activeTool);
  const [files, setFiles] = useState<QueuedFile[]>([]);
  const [outputs, setOutputs] = useState<OutputFile[]>([]);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [individualPasswords, setIndividualPasswords] = useState(false);
  const [permission, setPermission] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sampling, setSampling] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [format, setFormat] = useState<'docx' | 'txt'>('docx');
  const [imageQuality, setImageQuality] = useState<'standard' | 'high'>('standard');
  const [pages, setPages] = useState('');
  const [extraPassword, setExtraPassword] = useState(false);
  const [bgTolerance, setBgTolerance] = useState(45);
  const [bgFeather, setBgFeather] = useState(25);
  const [outSize, setOutSize] = useState<'original' | '1024' | '2048' | '4096'>('original');
  const [outFormat, setOutFormat] = useState<'png' | 'jpg'>('png');
  const inputRef = useRef<HTMLInputElement>(null);
  const permissionRef = useRef<HTMLInputElement>(null);
  const previousTool = useRef(activeTool);
  const cancelRef = useRef(false);
  const dragCounter = useRef(0);
  const isImage = activeTool === 'image' || activeTool === 'whitebg';
  const isResult = outputs.length > 0 && !busy;

  useEffect(() => {
    const wasImage = previousTool.current === 'image' || previousTool.current === 'whitebg';
    setFiles(current => isImage || wasImage ? [] : current.map(item => ({ ...item, status: 'ready', error: undefined })));
    setOutputs([]); setPassword(''); setPermission(false); setError(''); setPages('');
    setIndividualPasswords(false); setExtraPassword(false); setShowPassword(false);
    setBgTolerance(45); setBgFeather(25); setOutSize('original'); setOutFormat('png');
    previousTool.current = activeTool;
  }, [activeTool, isImage]);

  const addFiles = (incoming: File[]) => {
    if (busy) return;
    const accepted: QueuedFile[] = [];
    const rejected: string[] = [];
    for (const file of incoming) {
      if (!(isImage ? /\.(jpe?g|png)$/i : /\.pdf$/i).test(file.name)) { rejected.push(isImage ? 'Choose JPG or PNG images for this tool.' : 'This tool accepts PDF files only.'); continue; }
      if (file.size > 50 * 1024 * 1024) { rejected.push(`${file.name} is over the 50 MB limit.`); continue; }
      if (file.size === 0) { rejected.push(`${file.name} is empty. Please choose another file.`); continue; }
      if (files.some(item => item.file.name === file.name && item.file.size === file.size && item.file.lastModified === file.lastModified)) continue;
      if (files.length + accepted.length >= 20) { rejected.push('You can work with up to 20 files at once.'); break; }
      accepted.push({ id: crypto.randomUUID(), file, password: '', status: 'ready' });
    }
    if (accepted.length) { setFiles(current => [...current, ...accepted]); setOutputs([]); setPermission(false); setError(''); }
    if (rejected.length) { setError(rejected[0]); notify(rejected[0], true); }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault(); event.stopPropagation(); setDragging(false); dragCounter.current = 0;
    addFiles(Array.from(event.dataTransfer.files));
  };
  const onDragEnter = (event: DragEvent) => { event.preventDefault(); dragCounter.current++; setDragging(true); };
  const onDragLeave = (event: DragEvent) => { event.preventDefault(); dragCounter.current--; if (dragCounter.current <= 0) setDragging(false); };

  const handleSample = async () => {
    if (sampling || busy) return;
    setSampling(true);
    try {
      const file = await createSample(activeTool);
      addFiles([file]);
      if (activeTool === 'unlock') { setPassword('unfold'); notify('Sample PDF added. Its password is “unfold”—we’ve filled it in for you.'); }
      else notify(activeTool === 'merge' ? 'Sample added. Add a second PDF (or another sample) to try merging.' : 'Sample added. Confirm permission below and give it a go.');
    } catch (err) { notify(readableError(err), true); }
    finally { setSampling(false); }
  };

  const updateFile = (id: string, update: Partial<QueuedFile>) => setFiles(current => current.map(item => item.id === id ? { ...item, ...update } : item));
  const reorderFile = (index: number, direction: number) => setFiles(current => {
    const next = [...current];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    return next;
  });
  const clearAll = () => { setFiles([]); setOutputs([]); setPassword(''); setPermission(false); setError(''); setIndividualPasswords(false); };

  const run = async () => {
    if (busy) return;
    setError('');
    if (!files.length) { setError(`Choose ${isImage ? 'an image' : 'a PDF'} to get started.`); inputRef.current?.click(); return; }
    if (activeTool === 'merge' && files.length < 2) { setError('Two is company. Add at least two PDFs to merge them.'); return; }
    if (activeTool === 'protect' && password.length < 6) { setError('Choose a password with at least 6 characters.'); document.getElementById('pdf-password')?.focus(); return; }
    if (!permission) { setError('Please confirm that you own these files or have permission to modify them.'); permissionRef.current?.focus(); return; }
    const currentFiles = files.map(item => ({ ...item, status: 'ready' as const, error: undefined }));
    setFiles(currentFiles); setBusy(true); onProcessing(true); setOutputs([]); cancelRef.current = false;
    const settings = { password, individualPasswords, format, imageQuality, pages, bgTolerance, bgFeather, outSize, outFormat };
    const finished: OutputFile[] = [];
    let failures = 0;
    try {
      if (activeTool === 'merge' || activeTool === 'image') {
        try {
          finished.push(...await processCombined(activeTool, currentFiles, settings, (id, status) => updateFile(id, { status })));
        } catch (err) {
          const message = readableError(err);
          setError(message);
          setFiles(current => current.map(item => item.status !== 'done' ? { ...item, status: 'error', error: message } : item));
          failures++;
        }
      } else {
        for (const item of currentFiles) {
          if (cancelRef.current) break;
          updateFile(item.id, { status: 'processing' });
          try {
            finished.push(...await processOne(activeTool, item, settings));
            updateFile(item.id, { status: 'done' });
          } catch (err) { updateFile(item.id, { status: 'error', error: readableError(err) }); failures++; }
        }
      }
      setOutputs(finished);
      if (finished.length) notify(`${finished.length} ${finished.length === 1 ? 'file is' : 'files are'} ready. All done, all on your device.`);
      if (failures) setError(`${failures} ${failures === 1 ? 'file couldn’t' : 'files couldn’t'} be processed. ${finished.length ? 'Your successful files are ready below.' : 'Check the message next to your file and try again.'}`);
      if (cancelRef.current) notify('Processing stopped. Your original files are unchanged.');
    } finally { setBusy(false); onProcessing(false); }
  };

  const handleDownloadAll = async () => {
    setDownloading(true);
    try { await downloadAll(outputs); notify(outputs.length > 1 ? 'Your ZIP download is ready. A little less admin, done.' : 'Download started. Go make something happen.'); }
    catch { notify('We couldn’t create your download. Try downloading files individually.', true); }
    finally { setDownloading(false); }
  };

  const completed = files.filter(item => item.status === 'done' || item.status === 'error').length;
  const progress = files.length ? Math.round(completed / files.length * 100) : 0;
  const passwordField = <div className="password-input-wrap">
    <LockKeyhole size={15} />
    <input id="pdf-password" type={showPassword ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} placeholder={activeTool === 'protect' ? 'Create a strong password' : 'Enter password, if needed'} autoComplete="off" disabled={busy} aria-label={activeTool === 'protect' ? 'New PDF password' : 'PDF password'} />
    <button className="icon-button password-visibility" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'} type="button">{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button>
  </div>;

  return (
    <section className="workspace" id="workspace" aria-label="PDF toolkit workspace">
      <aside className="tool-sidebar">
        <div className="sidebar-heading">YOUR FILE TOOLKIT <span>{String(tools.length).padStart(2, '0')}</span></div>
        <div className="sidebar-group-label">THE EVERYDAY ESSENTIALS</div>
        <nav className="tool-nav" aria-label="PDF tools">
          {tools.map((item, index) => <div key={item.id}>
            {index === 3 && <div className="sidebar-group-label second-group">A FEW MORE POSSIBILITIES</div>}
            <button className={`tool-nav-item${activeTool === item.id ? ' active' : ''}`} onClick={() => onToolSelect(item.id)} aria-current={activeTool === item.id ? 'page' : undefined} disabled={busy}>
              <item.icon size={18} strokeWidth={1.7} /><span>{item.title}</span>
              {activeTool === item.id ? <span className="active-tool-dot" /> : item.id === 'word' ? <span className="format-tag">DOCX</span> : null}
            </button>
          </div>)}
        </nav>
        <button className="sidebar-promise" onClick={() => onDialog('privacy')}>
          <span className="sidebar-shield"><ShieldCheck size={20} strokeWidth={1.7} /></span>
          <strong>Only on your device.</strong>
          <span>Your files never take a trip<br />to our servers. Ever.</span>
          <span className="sidebar-promise-link">That’s our promise <ArrowUpRight size={12} /></span>
        </button>
      </aside>

      <div className="workspace-main">
        <div className="workspace-titlebar">
          <div className="workspace-title-group">
            <span className={`tool-title-icon tool-icon ${tool.color}`}><tool.icon size={25} strokeWidth={1.6} /></span>
            <div><h2>{tool.title}</h2><p>{tool.description}</p></div>
          </div>
          <div className="workspace-title-actions"><span className="batch-badge"><Layers3 size={13} /> Batch-friendly</span><button className="icon-button help-button" onClick={() => onDialog('help')} aria-label={`Help with ${tool.title}`}><CircleHelp size={18} strokeWidth={1.6} /></button></div>
        </div>

        <input ref={inputRef} className="visually-hidden" type="file" accept={isImage ? '.jpg,.jpeg,.png,image/jpeg,image/png' : '.pdf,application/pdf'} multiple onChange={event => { addFiles(Array.from(event.target.files || [])); event.target.value = ''; }} aria-label={isImage ? 'Choose JPG or PNG images' : 'Choose PDF files'} tabIndex={-1} />

        {isResult ? <div className="results-content">
          <div className="result-intro"><span className="success-symbol"><Check size={25} strokeWidth={2.2} /></span><div><span className="eyebrow">AND JUST LIKE THAT…</span><h3>{outputs.length === 1 ? 'One less thing on your list.' : `${outputs.length} files. Zero roadblocks.`}</h3><p>Your files are ready. And they never left your device.</p></div><Sparkles className="result-sparkle" size={29} strokeWidth={1.2} /></div>
          {error && <div className="inline-alert" role="alert"><Info size={15} /><span>{error}</span></div>}
          <div className="output-list">
            {outputs.map(item => <div className="output-row" key={item.id}>
              <span className="output-file-icon"><FileCheck2 size={23} strokeWidth={1.5} /><span>{item.name.split('.').pop()?.toUpperCase()}</span></span>
              <div className="output-file-info"><strong title={item.name}>{item.name}</strong><small>{formatSize(item.blob.size)}<span>·</span>{item.note || 'Ready to download'}</small></div>
              <button className="download-one icon-button" aria-label={`Download ${item.name}`} title="Download file" onClick={() => downloadFile(item)}><Download size={18} /></button>
            </div>)}
          </div>
          {files.some(item => item.status === 'error') && <div className="failed-files-summary"><Info size={14} />{files.filter(item => item.status === 'error').map(item => <span key={item.id}>{item.file.name}: {item.error}</span>)}</div>}
          <div className="result-private-note"><ShieldCheck size={14} />Your originals are safe and unchanged.</div>
        </div> : <div className="workspace-content">
          {files.length === 0 ? <div className={`dropzone${dragging ? ' dragging' : ''}`} onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={event => event.preventDefault()} onDrop={onDrop}>
            <div className="upload-illustration"><span className="upload-back-sheet" /><span className="upload-front-sheet"><FileUp size={27} strokeWidth={1.55} /></span><span className="upload-plus"><Plus size={10} strokeWidth={2.5} /></span></div>
            <h3>{dragging ? 'Let go. We’ve got it from here.' : `Drop your ${isImage ? 'images' : 'PDFs'} here`}</h3>
            <p>{isImage ? 'A favorite image or a whole little collection.' : 'One document or a whole little stack.'}</p>
            <button className="button button-primary choose-files" onClick={() => inputRef.current?.click()}><Plus size={17} />Choose {isImage ? 'image' : 'PDF'} files</button>
            <div className="upload-limits">{isImage ? 'JPG & PNG' : 'PDF files only'}<span>·</span>Up to 50 MB each<span>·</span>20 files at once</div>
          </div> : <div className={`file-queue${dragging ? ' dragging' : ''}`} onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={event => event.preventDefault()} onDrop={onDrop}>
            <div className="file-queue-toolbar"><span>{busy ? tool.processing : 'Your little stack'} <small>{files.length} / 20</small></span><div>{!busy && <><button onClick={() => inputRef.current?.click()} className="text-button"><Plus size={13} />Add files</button><button className="icon-button clear-files" title="Clear all files" aria-label="Clear all files" onClick={clearAll}><Trash2 size={14} /></button></>}{busy && <span className="processing-count">{completed} of {files.length}</span>}</div></div>
            {busy && <div className="progress-track"><div style={{ width: `${Math.max(5, progress)}%` }} /></div>}
            <div className={`file-list${individualPasswords ? ' individual-passwords' : ''}`}>
              {files.map((item, index) => <div className={`file-row status-${item.status}`} key={item.id}>
                <span className={`queue-file-icon${isImage ? ' image-file' : ''}`}><FileText size={22} strokeWidth={1.4} /><span>{isImage ? 'IMG' : 'PDF'}</span></span>
                <div className="queued-file-info"><strong title={item.file.name}>{item.file.name}</strong><small>{formatSize(item.file.size)}<span>·</span>{item.status === 'processing' ? 'Working a little magic…' : item.status === 'done' ? 'All done' : item.status === 'error' ? 'Needs your attention' : 'Ready when you are'}</small>{item.error && <span className="file-error">{item.error}</span>}</div>
                {individualPasswords && !isImage && item.status !== 'done' && <input className="individual-password" type={showPassword ? 'text' : 'password'} value={item.password} onChange={event => updateFile(item.id, { password: event.target.value, status: 'ready', error: undefined })} placeholder={activeTool === 'protect' ? 'Current password' : 'File password'} aria-label={`Password for ${item.file.name}`} disabled={busy} />}
                {(activeTool === 'merge' || isImage) && !busy && <div className="reorder-buttons"><button className="icon-button" onClick={() => reorderFile(index, -1)} disabled={index === 0} aria-label={`Move ${item.file.name} up`}><ArrowUp size={12} /></button><button className="icon-button" onClick={() => reorderFile(index, 1)} disabled={index === files.length - 1} aria-label={`Move ${item.file.name} down`}><ArrowDown size={12} /></button></div>}
                {item.status === 'processing' ? <LoaderCircle className="spin file-status" size={18} /> : item.status === 'done' ? <CircleCheck size={18} className="file-done" /> : <button className="icon-button remove-file" disabled={busy} onClick={() => { setFiles(current => current.filter(file => file.id !== item.id)); setError(''); }} aria-label={`Remove ${item.file.name}`}><X size={15} /></button>}
              </div>)}
            </div>
            <div className="queue-bottom">{busy ? <><span className="live-dot" />Everything is happening right here, on your device.</> : <><Upload size={12} />You can drop more {isImage ? 'images' : 'PDFs'} here, too.</>}</div>
          </div>}

          <div className="sample-row"><span>{files.length ? 'Just exploring?' : 'No file handy?'}</span><button className="text-button" onClick={handleSample} disabled={sampling || busy}>{sampling ? <LoaderCircle size={12} className="spin" /> : null}Try a sample {isImage ? 'image' : 'PDF'}<ArrowUpRight size={12} /></button><span className="sample-row-spacer" /><span className="local-processing"><ShieldCheck size={12} />100% local processing</span></div>

          <div className="tool-settings">
            {(activeTool === 'unlock' || activeTool === 'protect') && <>
              <div className="settings-label"><KeyRound size={18} strokeWidth={1.7} /><div><label htmlFor="pdf-password">{activeTool === 'protect' ? 'Your new password' : 'PDF password'} {activeTool === 'unlock' && <span>(if required)</span>}</label><p>{activeTool === 'protect' ? 'At least 6 characters. Keep it somewhere safe.' : individualPasswords ? 'Add a password next to each file above.' : 'Just for unlocking. Never stored or shared.'}</p></div></div>
              <div className="settings-input-group">{(!individualPasswords || activeTool === 'protect') && passwordField}{activeTool === 'protect' && files.length > 0 && <button className="different-passwords text-button" onClick={() => setIndividualPasswords(value => !value)} disabled={busy}>{individualPasswords ? 'Hide current passwords' : 'Already protected? Add current passwords'}</button>}{files.length > 1 && activeTool === 'unlock' && <button className="different-passwords text-button" onClick={() => setIndividualPasswords(value => !value)} disabled={busy}>{individualPasswords ? 'Use one password for all files' : 'Different passwords for each file?'}</button>}</div>
            </>}
            {activeTool === 'word' && <><div className="settings-label"><FileText size={18} strokeWidth={1.7} /><div><label htmlFor="output-format">Make it your own</label><p>Editable text. A fresh place to start.</p></div></div><div className="select-wrap"><select id="output-format" value={format} onChange={event => setFormat(event.target.value as 'docx' | 'txt')} disabled={busy}><option value="docx">Word document (.docx)</option><option value="txt">Plain text (.txt)</option></select><ChevronDown size={15} /></div></>}
            {activeTool === 'jpg' && <><div className="settings-label"><Sparkles size={18} strokeWidth={1.7} /><div><label htmlFor="image-quality">A picture-perfect fit</label><p>One JPG image for every PDF page.</p></div></div><div className="select-wrap"><select id="image-quality" value={imageQuality} onChange={event => setImageQuality(event.target.value as 'standard' | 'high')} disabled={busy}><option value="standard">Standard quality · smaller files</option><option value="high">High quality · larger files</option></select><ChevronDown size={15} /></div></>}
            {activeTool === 'split' && <><div className="settings-label"><File size={18} strokeWidth={1.7} /><div><label htmlFor="page-ranges">Pick your pages</label><p>Leave blank to save every page separately.</p></div></div><input className="page-range-input" id="page-ranges" value={pages} onChange={event => setPages(event.target.value)} placeholder="All pages, or e.g. 1–3, 5" disabled={busy} /></>}
            {activeTool === 'merge' && <div className="settings-label full-width"><Layers3 size={19} strokeWidth={1.7} /><div><strong>Everything, in the right order.</strong><p>Add two or more PDFs. Use the arrows to arrange them before merging.</p></div></div>}
            {activeTool === 'image' && <div className="settings-label full-width"><Layers3 size={19} strokeWidth={1.7} /><div><strong>A place for every picture.</strong><p>One image per A4 page. Automatic orientation. Arrange them using the arrows.</p></div></div>}
            {activeTool === 'compress' && <><div className="settings-label"><Sparkles size={18} strokeWidth={1.7} /><div><strong>A lighter touch</strong><p>Lossless optimization. Savings depend on your file.</p></div></div><span className="quality-badge"><Check size={13} />Original quality, always</span></>}
            {activeTool === 'whitebg' && <><div className="settings-label"><PaintBucket size={18} strokeWidth={1.7} /><div><label htmlFor="bg-tolerance">Tune your background</label><p>Slide until the background turns white. Softer edges, cleaner results.</p></div></div><div className="bg-controls">
              <label className="range-field" htmlFor="bg-tolerance"><span>Background match <em>{bgTolerance}</em></span><input id="bg-tolerance" type="range" min={10} max={120} value={bgTolerance} onChange={event => setBgTolerance(Number(event.target.value))} disabled={busy} /></label>
              <label className="range-field" htmlFor="bg-feather"><span>Edge softness <em>{bgFeather}</em></span><input id="bg-feather" type="range" min={0} max={80} value={bgFeather} onChange={event => setBgFeather(Number(event.target.value))} disabled={busy} /></label>
              <div className="bg-selects">
                <div className="select-wrap"><select aria-label="Output size" value={outSize} onChange={event => setOutSize(event.target.value as typeof outSize)} disabled={busy}><option value="original">Original size</option><option value="1024">Max 1024 px</option><option value="2048">Max 2048 px</option><option value="4096">Max 4096 px</option></select><ChevronDown size={15} /></div>
                <div className="select-wrap"><select aria-label="Output format" value={outFormat} onChange={event => setOutFormat(event.target.value as typeof outFormat)} disabled={busy}><option value="png">PNG · best quality</option><option value="jpg">JPG · smaller file</option></select><ChevronDown size={15} /></div>
              </div>
            </div></>}
          </div>

          {!['unlock', 'protect', 'image', 'whitebg'].includes(activeTool) && <div className="extra-options"><button className="text-button" onClick={() => setExtraPassword(value => !value)}><KeyRound size={12} />Password-protected PDF?<ChevronDown size={12} className={extraPassword ? 'rotate' : ''} /></button>{extraPassword && passwordField}{activeTool === 'word' && <span><Info size={12} />Best for text PDFs. Complex layouts may change.</span>}</div>}
          {error && <div className="inline-alert" role="alert"><Info size={15} /><span>{error}</span><button className="icon-button" aria-label="Dismiss message" onClick={() => setError('')}><X size={13} /></button></div>}
          <div className={`permission-row${error && !permission && files.length ? ' permission-error' : ''}`}>
            <label><input type="checkbox" ref={permissionRef} checked={permission} onChange={event => { setPermission(event.target.checked); if (event.target.checked) setError(''); }} disabled={busy} /><span>I own these files or have permission to modify them.</span></label>
            <button className="icon-button" aria-label="Why do we ask for permission?" onClick={() => onDialog('permission')}><CircleHelp size={14} /></button>
          </div>
        </div>}

        <div className="workspace-footer">
          <span className="footer-safety"><ShieldCheck size={16} strokeWidth={1.7} /><span>{isResult ? 'All done. All yours.' : 'Your files stay yours. Always.'}<small>{isResult ? 'Download your files before closing this tab.' : 'No uploads. No sign-ups. No worries.'}</small></span></span>
          {isResult ? <div className="result-actions"><button className="text-button start-over" onClick={clearAll}><RotateCcw size={14} />Start fresh</button><button className="button button-primary workspace-action" onClick={handleDownloadAll} disabled={downloading}>{downloading ? <LoaderCircle size={16} className="spin" /> : <Download size={16} />}{downloading ? 'Preparing download…' : outputs.length > 1 ? `Download all (${outputs.length})` : 'Download file'}{!downloading && <ArrowDown size={15} />}</button></div> : <div className="result-actions">{busy && activeTool !== 'merge' && activeTool !== 'image' && <button className="text-button" onClick={() => { cancelRef.current = true; notify('Stopping after the current file finishes.'); }}>Cancel</button>}<button className="button button-primary workspace-action" onClick={run} disabled={busy}>
            {busy ? <LoaderCircle size={16} className="spin" /> : <tool.icon size={16} strokeWidth={1.8} />}
            {busy ? 'Working on it…' : activeTool === 'word' && format === 'txt' ? 'Convert to text' : activeTool === 'unlock' && files.length > 1 ? 'Unlock PDFs' : tool.action}
            {!busy && <ArrowRight size={16} />}
          </button></div>}
        </div>
      </div>
    </section>
  );
}
