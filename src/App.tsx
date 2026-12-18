import { useCallback, useEffect, useState } from 'react';
import { CircleCheck, Info, ShieldCheck, Sparkles, X } from 'lucide-react';
import Header from './components/Header';
import Workspace from './components/Workspace';
import PhotoWorkspace from './components/PhotoWorkspace';
import BackgroundStudio from './components/BackgroundStudio';
import Dialog, { type DialogName } from './components/Dialog';
import { FAQSection, Footer, HowItWorks, MoreTools, PromiseSection, TrustStrip } from './components/Sections';
import type { ToolId } from './data/tools';

interface Toast { id: number; message: string; error: boolean }

export default function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('unlock');
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [processing, setProcessing] = useState(false);
  const notify = useCallback((message: string, error = false) => setToast({ id: Date.now(), message, error }), []);
  const closeDialog = useCallback(() => setDialog(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const prevent = (event: globalThis.DragEvent) => event.preventDefault();
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    const leave = (event: BeforeUnloadEvent) => {
      if (processing) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', leave);
    return () => { window.removeEventListener('dragover', prevent); window.removeEventListener('drop', prevent); window.removeEventListener('beforeunload', leave); };
  }, [processing]);

  const selectTool = useCallback((id: ToolId, scroll = false) => {
    if (processing) { notify('Let your current files finish first. Good things take a moment.'); return; }
    setActiveTool(id);
    if (scroll) requestAnimationFrame(() => document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [processing, notify]);

  return (
    <>
      <a className="skip-link" href="#workspace">Skip to tools</a>
      <Header onToolSelect={selectTool} />
      <main>
        <div className="top-area">
          <div className="hero-background-pattern" />
          <div className="container">
            <section className="hero" aria-labelledby="hero-title">
              <div className="hero-copy">
                <span className="hero-eyebrow"><Sparkles size={13} strokeWidth={1.8} />A LITTLE LESS ADMIN. A LOT MORE POSSIBILITY.</span>
                <h1 id="hero-title">Your PDFs.<br /><span>Without the limits.</span></h1>
                <p>Unlock, convert, and organize PDFs—or make a portrait passport-ready.<br className="desktop-break" /> All the tools you need. None of the hassle.</p>
              </div>
              <div className="hero-art" aria-hidden="true">
                <div className="hero-art-halo" />
                <img src="/images/pdf-unlocked.webp" alt="" fetchPriority="high" />
                <span className="hero-art-sparkle sparkle-one">✳</span>
                <span className="hero-art-sparkle sparkle-two">+</span>
                <span className="hero-art-label"><span><ShieldCheck size={13} /></span>Your files. Only yours.</span>
                <span className="art-file-label pdf-label">PDF</span>
                <span className="art-file-label docx-label">DOCX</span>
              </div>
            </section>
            {activeTool === 'photo'
              ? <PhotoWorkspace onToolSelect={selectTool} onDialog={setDialog} notify={notify} onProcessing={setProcessing} />
              : activeTool === 'whitebg'
                ? <BackgroundStudio onToolSelect={selectTool} onDialog={setDialog} notify={notify} onProcessing={setProcessing} />
                : <Workspace activeTool={activeTool} onToolSelect={selectTool} onDialog={setDialog} notify={notify} onProcessing={setProcessing} />
            }
            <TrustStrip />
          </div>
        </div>
        <div className="container below-fold">
          <HowItWorks />
          <MoreTools onSelect={selectTool} />
          <PromiseSection onDialog={setDialog} />
          <FAQSection />
        </div>
      </main>
      <Footer onDialog={setDialog} />
      {dialog && <Dialog name={dialog} onClose={closeDialog} />}
      {toast && <div className={`toast${toast.error ? ' toast-error' : ''}`} key={toast.id} role="status">{toast.error ? <Info size={19} /> : <CircleCheck size={19} />}<span>{toast.message}</span><button className="icon-button" onClick={() => setToast(null)} aria-label="Dismiss notification"><X size={16} /></button></div>}
    </>
  );
}
