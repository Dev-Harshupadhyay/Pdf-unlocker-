import { useEffect, useRef } from 'react';
import { ArrowRight, Check, FileLock2, HelpCircle, LockKeyhole, ShieldCheck, X } from 'lucide-react';

export type DialogName = 'privacy' | 'permission' | 'help' | 'terms';

export default function Dialog({ name, onClose }: { name: DialogName; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab' && ref.current) {
        const elements = ref.current.querySelectorAll<HTMLElement>('button, a, input, select, [tabindex="0"]');
        const first = elements[0];
        const last = elements[elements.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', handleKey); previousFocus?.focus(); };
  }, [onClose]);

  const titles = { privacy: 'Your files. Your business.', permission: 'A quick permission check.', help: 'A little help, right here.', terms: 'Simple tools. Clear terms.' };
  const Icon = name === 'help' ? HelpCircle : name === 'terms' ? FileLock2 : name === 'permission' ? LockKeyhole : ShieldCheck;

  return (
    <div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" ref={ref}>
        <button className="dialog-close icon-button" aria-label="Close dialog" onClick={onClose} ref={closeRef}><X size={20} /></button>
        <span className="dialog-icon"><Icon size={28} strokeWidth={1.6} /></span>
        <span className="eyebrow">THE UNFOLD WAY</span>
        <h2 id="dialog-title">{titles[name]}</h2>
        {name === 'privacy' && <div className="dialog-content">
          <p>We built Unfold to help with your documents—not to collect them.</p>
          <ul className="promise-list">
            <li><Check size={18} /><div><strong>Everything happens on your device.</strong><p>PDFs, photos, and passwords are processed in your browser. Your files are never sent to a server.</p></div></li>
            <li><Check size={18} /><div><strong>No account. No file storage.</strong><p>Your files stay in temporary browser memory. Refresh or close the page to clear the workspace.</p></div></li>
            <li><Check size={18} /><div><strong>You choose what to share.</strong><p>We only access the files you explicitly select. No camera, contacts, or full-device access is requested.</p></div></li>
          </ul>
          <p className="dialog-note">The photo tool downloads its small on-device AI model and WebAssembly runtime from Google/JSDelivr when first used. Your image is processed locally and is never included in those requests. Website fonts may also load from a network.</p>
        </div>}
        {name === 'permission' && <div className="dialog-content">
          <p>A PDF or photo can contain someone else’s private or copyrighted work. Before making changes, please confirm that you own the file or have the owner’s permission.</p>
          <h3>What happens when I confirm?</h3>
          <p>You authorize this browser to read and process only the files you chose. We don’t ask for access to other files on your device.</p>
          <h3>What about passwords?</h3>
          <p>If a PDF needs a password to open, you must provide the correct one. Unfold does not guess or crack passwords. For owner-restricted PDFs, only remove restrictions you are authorized to remove.</p>
          <p className="dialog-note">Your original files are never overwritten. Results are saved as new files.</p>
        </div>}
        {name === 'help' && <div className="dialog-content">
          <p>Here are a few things that help your PDFs and passport photos feel right at home.</p>
          <h3>Start small. Or bring a stack.</h3><p>Add up to 20 files at once, each under 50 MB. Modern browsers work best, especially for larger documents.</p>
          <h3>A locked file?</h3><p>Use the correct opening password. With several PDFs, use one shared password or choose “Different passwords” to enter one per file.</p>
          <h3>Making a passport photo?</h3><p>Use one well-lit portrait with a person facing the camera. Choose 35 × 45 mm or a square visa size, fine-tune the crop, and review the result against your application’s photo rules. The AI model runs on your device; its model files download from Google/JSDelivr, not your photo.</p>
          <h3>Converting to Word?</h3><p>Text-based PDFs work best. You’ll get editable paragraphs, not a perfect recreation of complex layouts. Scanned PDFs need OCR, which isn’t included.</p>
          <h3>Photo with the wrong background?</h3><p>Open the White Background tool, drop in your image, and slide “Background match” until the background turns white. Your photo stays on your device, just like everything else here.</p>
          <h3>Something didn’t work?</h3><p>Check the message next to your file, double-check the password, or try another PDF. Your original is always safe.</p>
        </div>}
        {name === 'terms' && <div className="dialog-content">
          <p>Unfold is a free, browser-based PDF toolkit. By using it, you agree to a few straightforward things.</p>
          <h3>Only work with files you’re allowed to change.</h3><p>You must own your files or have permission to process them. Don’t use these tools to violate privacy, copyright, or access restrictions.</p>
          <h3>Keep your originals.</h3><p>Always review the result before relying on it. Conversion can change layouts, optimization savings vary, and editing a digitally signed PDF may invalidate its signature.</p>
          <h3>Your browser does the work.</h3><p>Tools are provided as-is. Very large, damaged, certificate-encrypted, or unusual files may not be supported. There is no password recovery or OCR service.</p>
          <p className="dialog-note">Last updated: December 2026.</p>
        </div>}
        <button className="button button-primary dialog-done" onClick={onClose}>Got it <ArrowRight size={16} /></button>
      </div>
    </div>
  );
}
