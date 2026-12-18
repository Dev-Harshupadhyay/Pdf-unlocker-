import { useState } from 'react';
import {
  ArrowRight, ArrowUpRight, Check, Download, FileCheck2,
  FileText, Heart, KeyRound, Layers3, MonitorSmartphone, Plus,
  ShieldCheck, Sparkles, Upload,
} from 'lucide-react';
import { getTool, type ToolId } from '../data/tools';
import { Brand } from './Header';
import type { DialogName } from './Dialog';

export function TrustStrip() {
  const benefits = [
    { icon: ShieldCheck, title: 'Private. By default.', text: 'Your files never leave your browser.' },
    { icon: Layers3, title: 'One file or twenty.', text: 'A whole stack, handled in one go.' },
    { icon: Sparkles, title: 'No sign-up. No friction.', text: 'Just the tools you came here for.' },
    { icon: MonitorSmartphone, title: 'At home on any device.', text: 'Big screen or small. You’re all set.' },
  ];
  return <div className="trust-strip">{benefits.map(benefit => <div className="trust-item" key={benefit.title}><benefit.icon size={23} strokeWidth={1.45} /><div><strong>{benefit.title}</strong><span>{benefit.text}</span></div></div>)}</div>;
}

export function HowItWorks() {
  const steps = [
    { icon: Upload, number: '01', title: 'Bring your files.', text: 'Choose your PDFs or a portrait photo, or drop them right in.' },
    { icon: KeyRound, number: '02', title: 'Make a little change.', text: 'Pick a tool, add a password if needed, and give us the go-ahead.' },
    { icon: Download, number: '03', title: 'Get on with your day.', text: 'Download your new files. Same ideas, a whole lot less hassle.' },
  ];
  return <section className="how-section section-space" id="how-it-works">
    <div className="section-heading"><span className="eyebrow">LESS FIGURING IT OUT. MORE GETTING IT DONE.</span><h2>Big on possibility. Easy as one, two, three.</h2><p>No learning curve. No complicated software. Just a little more flow.</p></div>
    <div className="steps-grid">{steps.map(step => <div className="step-card" key={step.number}><div className="step-top"><span className="step-icon"><step.icon size={25} strokeWidth={1.5} /></span><span className="step-number">{step.number}</span></div><h3>{step.title}</h3><p>{step.text}</p></div>)}</div>
  </section>;
}

export function MoreTools({ onSelect }: { onSelect: (id: ToolId, scroll?: boolean) => void }) {
  const featured: ToolId[] = ['photo', 'whitebg', 'word', 'merge'];
  return <section className="more-tools-section section-space" id="all-tools">
    <div className="section-heading section-heading-split"><div><span className="eyebrow">THERE’S A TOOL FOR THAT.</span><h2>More ways to move your work forward.</h2><p>From the first draft to the final file. We’ve got the in-between.</p></div><a href="#workspace" className="text-button browse-tools">Meet your toolkit <ArrowUpRight size={16} /></a></div>
    <div className="more-tools-grid">{featured.map(id => {
      const tool = getTool(id);
      return <button className={`more-tool-card card-${tool.color}`} key={id} onClick={() => onSelect(id, true)}><span className={`tool-icon ${tool.color}`}><tool.icon size={24} strokeWidth={1.55} /></span><h3>{tool.title}<ArrowUpRight size={18} /></h3><p>{tool.shortDescription}</p><span className="card-link">Let’s do it <ArrowRight size={13} /></span></button>;
    })}</div>
  </section>;
}

export function PromiseSection({ onDialog }: { onDialog: (name: DialogName) => void }) {
  return <section className="promise-section" id="our-promise">
    <div className="promise-copy"><span className="eyebrow"><ShieldCheck size={13} />YOUR FILES. YOUR BUSINESS.</span><h2>Good with your PDFs.<br />Even better with your privacy.</h2><p>Every unlock and conversion happens right here, in your browser. No uploads. No accounts. No “we’ll delete it later” promises. Your files simply never leave.</p><button className="text-button" onClick={() => onDialog('privacy')}>Read our privacy promise <ArrowUpRight size={15} /></button></div>
    <div className="privacy-visual" role="img" aria-label="Your files are processed locally in your browser">
      <div className="mini-browser" aria-hidden="true"><div className="mini-browser-bar"><span /><span /><span /><div><ShieldCheck size={10} />Your browser. Your business.</div><LockKeyholeIcon /></div><div className="mini-browser-body"><span className="privacy-doodle doodle-one">✧</span><div className="privacy-file"><FileText size={30} strokeWidth={1.3} /><span>YOUR PDF</span></div><div className="privacy-path"><span /><span /><span /><ArrowRight size={13} /></div><div className="privacy-center"><ShieldCheck size={35} strokeWidth={1.35} /></div><div className="privacy-path"><span /><span /><span /><ArrowRight size={13} /></div><div className="privacy-file complete"><FileCheck2 size={30} strokeWidth={1.3} /><span>ALL YOURS</span></div><span className="privacy-doodle doodle-two">✧</span></div><div className="mini-browser-bottom"><span className="live-dot" />Nothing uploaded. Nothing to worry about.</div></div>
      <span className="privacy-sticker" aria-hidden="true"><Check size={13} />A very short round trip.</span>
    </div>
  </section>;
}

function LockKeyholeIcon() { return <ShieldCheck size={12} className="browser-shield" />; }

const faqs = [
  { q: 'Can I unlock a PDF without its password?', a: 'If your PDF needs a password to open, you’ll need to enter the correct one. Unfold doesn’t guess or crack passwords. If a PDF opens normally but has editing restrictions, you can remove those restrictions when you own the file or have the owner’s permission.' },
  { q: 'Can I work with several PDFs at once?', a: 'Absolutely. Add up to 20 files, each under 50 MB. For unlocking, use one shared password or choose “Different passwords” to enter a password for each file. Download your results individually or together in a ZIP.' },
  { q: 'Are my files uploaded or stored anywhere?', a: 'No. Your files and passwords stay in your browser’s temporary memory. There’s no server upload, no account, and no file storage. Refresh or close this page to clear your workspace. Download any results you want to keep first.' },
  { q: 'Will my PDFs keep their original quality?', a: 'Unlocking preserves your PDF’s original content, fonts, and page layout. Lossless compression keeps image quality, although file-size savings vary. As with any PDF editing, digital signatures may become invalid. Always review your results and keep your originals.' },
  { q: 'Can I make a passport photo with a white background?', a: 'Yes. Choose Passport Photo, add one clear portrait, and select the 35 × 45 mm passport/ID preset or the 51 × 51 mm square visa preset. The person-segmentation model runs in your browser; you can adjust the crop and download a single image or 4×6 / A4 print sheet. Check the photo rules for the organisation you are applying to before submitting.' },
  { q: 'What should I expect from PDF to Word?', a: 'You’ll get editable text with basic styling and page breaks. It works best with text-based PDFs; complex tables, images, and exact layouts aren’t recreated. Scanned PDFs need OCR, which isn’t available here. You can also export plain text.' },
  { q: 'Do I need an account or a subscription?', a: 'Nope. All ten tools are free to use, with no sign-up or subscription. Just bring your files and a browser. Larger jobs use your device’s memory, so working in smaller batches can help on older phones and computers.' },
  { q: 'Can I make a photo’s background white?', a: 'Yes — open the White Background studio and drop in a JPG, PNG, or WebP. Person-aware AI detects the subject and paints a pure white background behind it while your pixels stay untouched; non-portrait images use smart color detection. One click switches between White, Transparent, and Custom color, a before/after slider shows the difference, and you can download PNG, JPG, or WebP — individually or as a ZIP. Everything happens in your browser; your photo is never uploaded.' },
];

export function FAQSection() {
  const [open, setOpen] = useState<number | null>(0);
  return <section className="faq-section section-space" id="faqs"><div className="faq-intro"><span className="eyebrow">GOOD QUESTIONS. STRAIGHT ANSWERS.</span><h2>A little clarity,<br />before you click.</h2><p>All the things you might be wondering.<br />None of the fine-print feeling.</p><span className="faq-little-note"><Heart size={14} />Here to make things simpler.</span></div><div className="faq-list">{faqs.map((faq, index) => <div className={`faq-item${open === index ? ' faq-open' : ''}`} key={faq.q}><h3><button onClick={() => setOpen(open === index ? null : index)} aria-expanded={open === index} aria-controls={`faq-answer-${index}`}>{faq.q}<span>{open === index ? <span className="minus-line" /> : <Plus size={17} strokeWidth={1.7} />}</span></button></h3><div id={`faq-answer-${index}`} className="faq-answer" hidden={open !== index}><p>{faq.a}</p></div></div>)}</div></section>;
}

export function Footer({ onDialog }: { onDialog: (name: DialogName) => void }) {
  return <footer className="site-footer"><div className="container"><div className="footer-top"><div><Brand footer /><p>A little more flow for your files.</p></div><nav aria-label="Footer navigation"><a href="#workspace">File toolkit</a><a href="#how-it-works">How it works</a><button onClick={() => onDialog('privacy')}>Privacy</button><button onClick={() => onDialog('terms')}>Terms</button><button onClick={() => onDialog('help')}>Need a hand?</button></nav><a className="back-to-top" href="#">Back to the top <ArrowUp size={14} /></a></div><div className="footer-bottom"><span>© 2026 Unfold. More possibility, less paperwork.</span><span><span className="live-dot" />Made to work on your device.</span></div></div></footer>;
}

function ArrowUp({ size }: { size: number }) { return <ArrowUpRight size={size} style={{ transform: 'rotate(-45deg)' }} />; }
