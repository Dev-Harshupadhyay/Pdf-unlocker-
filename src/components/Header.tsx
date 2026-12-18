import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, Menu, ShieldCheck, X } from 'lucide-react';
import { tools, type ToolId } from '../data/tools';

export function Brand({ footer = false }: { footer?: boolean }) {
  return (
    <a className={`brand${footer ? ' brand-footer' : ''}`} href="#" aria-label="Unfold home">
      <svg className="brand-symbol" viewBox="0 0 36 38" fill="none" aria-hidden="true">
        <path d="M4 8.5 18 2l14 6.5v21L18 36 4 29.5v-21Z" fill="currentColor" />
        <path d="m10 12 8 3.8 8-3.8v13l-8 3.8-8-3.8V12Z" fill="white" fillOpacity=".96" />
        <path d="M18 15.8v13M10 12l8 3.8 8-3.8" stroke="currentColor" strokeWidth="1.6" />
        <path d="m10 12 8 3.8v5.6l-8-3.7V12Z" fill="#C7B9FF" />
      </svg>
      <span>unfold<span className="brand-dot">.</span></span>
    </a>
  );
}

interface HeaderProps {
  onToolSelect: (tool: ToolId, scroll?: boolean) => void;
}

export default function Header({ onToolSelect }: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenuOpen(false); setMobileOpen(false); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, []);

  const select = (id: ToolId) => { onToolSelect(id, true); setMenuOpen(false); setMobileOpen(false); };

  return (
    <header className="site-header">
      <div className="header-inner container">
        <Brand />
        <nav className={`desktop-nav${mobileOpen ? ' mobile-open' : ''}`} aria-label="Main navigation">
          <div className="tools-menu" ref={menuRef}>
            <button className={`nav-link${menuOpen ? ' is-open' : ''}`} onClick={() => setMenuOpen(value => !value)} aria-expanded={menuOpen} aria-controls="tools-dropdown">
              All PDF tools <ChevronDown size={14} className={menuOpen ? 'rotate' : ''} />
            </button>
            {menuOpen && (
              <div className="tools-dropdown" id="tools-dropdown">
                <div className="dropdown-heading"><span>A little help for every PDF.</span><span>{tools.length} free tools</span></div>
                <div className="dropdown-grid">
                  {tools.map(tool => <button key={tool.id} className="dropdown-tool" onClick={() => select(tool.id)}>
                    <span className={`tool-icon ${tool.color}`}><tool.icon size={20} strokeWidth={1.7} /></span>
                    <span><strong>{tool.title}</strong><small>{tool.shortDescription}</small></span>
                    <ArrowUpRight size={14} />
                  </button>)}
                </div>
              </div>
            )}
          </div>
          <a className="nav-link" href="#how-it-works" onClick={() => setMobileOpen(false)}>How it works</a>
          <a className="nav-link" href="#our-promise" onClick={() => setMobileOpen(false)}>Our promise</a>
          <a className="nav-link" href="#faqs" onClick={() => setMobileOpen(false)}>FAQs</a>
        </nav>
        <div className="header-right">
          <span className="private-label"><ShieldCheck size={16} strokeWidth={1.8} /> Private by design</span>
          <a className="button button-dark button-small" href="#workspace">Get started <ArrowUpRight size={16} /></a>
          <button className="mobile-menu-toggle icon-button" onClick={() => setMobileOpen(value => !value)} aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileOpen}>{mobileOpen ? <X size={22} /> : <Menu size={22} />}</button>
        </div>
      </div>
    </header>
  );
}
