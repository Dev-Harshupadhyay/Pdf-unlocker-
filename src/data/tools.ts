import {
  LockOpen, FileText, Files, Images, ImagePlus, Scissors,
import {
  LockOpen, FileText, Files, Images, ImagePlus, Scissors,
  Minimize2, ShieldCheck, PaintBucket, IdCard, type LucideIcon,
} from 'lucide-react';

export type ToolId = 'unlock' | 'word' | 'merge' | 'jpg' | 'image' | 'split' | 'compress' | 'protect' | 'photo' | 'whitebg';

export interface PdfTool {
  id: ToolId;
  title: string;
  shortDescription: string;
  description: string;
  action: string;
  processing: string;
  icon: LucideIcon;
  color: string;
  output: string;
}

export const tools: PdfTool[] = [
  { id: 'unlock', title: 'Unlock PDF', shortDescription: 'Less locked. More possibilities.', description: 'Remove password protection. Keep everything else.', action: 'Unlock PDF', processing: 'Unlocking your PDFs', icon: LockOpen, color: 'purple', output: 'PDF' },
  { id: 'word', title: 'PDF to Word', shortDescription: 'From read-only to ready to edit.', description: 'Turn PDF text into an editable Word document.', action: 'Convert to Word', processing: 'Creating your documents', icon: FileText, color: 'blue', output: 'DOCX' },
  { id: 'merge', title: 'Merge PDF', shortDescription: 'Bring your pages together.', description: 'A few separate PDFs. One perfectly organized file.', action: 'Merge PDFs', processing: 'Bringing your PDFs together', icon: Files, color: 'orange', output: 'PDF' },
  { id: 'jpg', title: 'PDF to JPG', shortDescription: 'Give every page a new format.', description: 'Save each PDF page as a high-quality JPG image.', action: 'Convert to JPG', processing: 'Creating your images', icon: Images, color: 'green', output: 'JPG' },
  { id: 'image', title: 'JPG to PDF', shortDescription: 'Your images, all on the same page.', description: 'Turn JPG and PNG images into one easy-to-share PDF.', action: 'Create PDF', processing: 'Putting your images on paper', icon: ImagePlus, color: 'pink', output: 'PDF' },
  { id: 'split', title: 'Split PDF', shortDescription: 'Keep just the pages you need.', description: 'Separate a PDF into individual, ready-to-use pages.', action: 'Split PDF', processing: 'Separating your pages', icon: Scissors, color: 'purple', output: 'PDF' },
  { id: 'compress', title: 'Compress PDF', shortDescription: 'Less weight. Same good looks.', description: 'Optimize PDF streams without reducing image quality.', action: 'Compress PDF', processing: 'Finding a little extra space', icon: Minimize2, color: 'orange', output: 'PDF' },
  { id: 'protect', title: 'Protect PDF', shortDescription: 'A little extra peace of mind.', description: 'Keep your PDF private with AES-256 password protection.', action: 'Protect PDF', processing: 'Securing your PDFs', icon: ShieldCheck, color: 'teal', output: 'PDF' },
  { id: 'photo', title: 'Passport Photo', shortDescription: 'White background & print-ready sizes.', description: 'Clean up a portrait and make it passport-ready.', action: 'Make background white', processing: 'Cleaning up your portrait', icon: IdCard, color: 'green', output: 'JPG' },
  { id: 'whitebg', title: 'White Background', shortDescription: 'A clean white canvas, every time.', description: 'Turn any photo’s background to white — right in your browser.', action: 'Make background white', processing: 'Whitening your background', icon: PaintBucket, color: 'pink', output: 'PNG' },
];

export const getTool = (id: ToolId) => tools.find(tool => tool.id === id)!;
