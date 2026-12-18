<div align="center">

# 🔓 Unfold — Your PDFs. Without the limits.

**Unlock and organize PDFs, turn portraits into print-ready passport photos, and keep everything on your device.**

**Unlock password-protected PDFs, convert PDF to Word, make passport photos, whiten any photo’s background, merge, split, compress & protect — 100% privately, right in your browser.**

No account. No image or document upload. Just useful tools in your browser.

![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![MediaPipe](https://img.shields.io/badge/MediaPipe-on--device_AI-4285F4?style=for-the-badge&logo=google&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)

</div>

---

## Introduction

**Unfold** is a responsive, browser-based PDF and photo toolkit built with React, TypeScript, HTML, and CSS. It helps you unlock, convert, arrange, resize, and protect everyday files without sending them to an app server.

Whether you forgot a PDF password (for your own file), need to convert a PDF to an editable Word document, merge multiple PDFs into one, compress a large file, or turn a photo’s background clean white — everything happens **locally in your browser** using modern JavaScript libraries.

The **Passport Photo** tool removes a portrait background on-device, places the subject on a clean white background, and exports common passport/visa dimensions or a print sheet. The **White Background** tool is a full premium remover studio: a dual-model AI ensemble (person segmenter plus general-object segmentation) with conservative mask fusion, or smart color detection for everything else — plus a manual correction brush to restore or erase any region. One-click White / Transparent / Custom-color modes, a before-and-after comparison slider, zoomable preview, Ultra-High edge refinement, and a soft natural shadow — with subject pixels kept byte-for-byte original so nothing ever looks washed out. PDF processing remains local too.

> 🔒 Your selected documents and photos are processed in browser memory. They are not uploaded to a backend or stored by this site.

## Screenshots

### PDF toolkit

![Unfold PDF toolkit](docs/screenshot-home.png)

### Passport photo editor

![Passport photo editor with white background, size presets, and print options](docs/screenshot-passport-photo.png)

### 🎨 White Background studio — premium remover with before/after slider

![Background remover studio landing with lime-accented upload card](docs/screenshot-studio-landing.png)

![Background remover with before/after comparison, results, and glowing download](docs/screenshot-studio-editor.png)

![Background remover dark mode](docs/screenshot-studio-dark.png)

### More tools

![How it works and available tools](docs/screenshot-tools.png)

## Features

| Tool | What it does |
|---|---|
| 🔓 **Unlock PDF** | Unlock up to 20 password-protected PDFs in one batch, using one shared password or per-file passwords. Correct passwords are required; there is no password cracking. |
| 📄 **PDF to Word** | Export selectable PDF text to editable `.docx` or `.txt`. |
| 🔀 **Merge PDF** | Combine PDFs in the order you choose. |
| 🖼️ **PDF to JPG** | Render PDF pages as JPG images. |
| 📑 **JPG to PDF** | Place JPEG and PNG images onto automatically oriented A4 pages. |
| ✂️ **Split PDF** | Export individual pages or selected page ranges. |
| 🗜️ **Compress PDF** | Apply lossless stream/font optimization without reducing image quality. |
| 🔐 **Protect PDF** | Apply AES-256 PDF password protection or change a password when the current one is provided. |
| 🪪 **Passport Photo** | Remove a person’s background, make it white (or choose a light finish), crop to passport/visa/custom dimensions, and export a single photo or 4×6/A4 print sheet. |
| 🎨 **White Background** | Premium background-remover studio: dual-model AI ensemble (person + general-object segmentation) with conservative mask fusion — uncertain pixels always stay foreground — or smart color detection for everything else. Manual correction brush restores accidentally removed regions and erases leftover background. One-click **White / Transparent / Custom color** modes, before/after comparison slider, zoom preview, Ultra-High edge refinement (adaptive 0.5–1 px feather), optional soft natural shadow, JPG/PNG/WebP in and out, original resolution, batch of 20 with ZIP download — 100% on-device. |

### Passport Photo details

- **Passport / ID:** 35 × 45 mm (413 × 531 px at 300 DPI)
- **Square visa:** 51 × 51 mm (602 × 602 px at 300 DPI)
- **Custom:** set width and height in millimetres
- White, pale-blue, soft-gray, or transparent background
- Zoom and vertical-position controls
- JPG or PNG output; transparency is preserved as PNG
- Single image, 4×6-inch print sheet, or A4 print sheet
- Accepts JPG, PNG, and WebP portraits up to 20 MB

The cutout uses MediaPipe’s person-segmentation model in the browser. It is designed for clear, single-person portraits; it is not a universal object/background remover. Always review the result and check the photo rules of the passport, visa, or organisation you are applying to.

## Privacy and permission

- **No backend upload:** selected PDFs, photos, and passwords stay in the browser. Originals are never overwritten.
- **Permission first:** users confirm that they own the file or have permission to modify it.
- **On-device photo AI:** the first background-removal run downloads the MediaPipe WebAssembly runtime from jsDelivr and the small segmentation model from Google’s public model host. Those requests fetch model/runtime assets only; the selected photo is processed locally and is not included in the requests. An internet connection is needed to load these assets.
- **Website assets:** the site also loads fonts from Google Fonts. File content is never sent with font requests.
- Refreshing or closing the page clears the working session; download any results you want to keep first.

## Tech stack

| Area | Technology |
|---|---|
| Frontend | React 19, TypeScript, HTML5, CSS3 |
| Styling | Tailwind CSS 4 and custom responsive CSS |
| Build | Vite 7 |
| PDF processing | `@libpdf/core`, `pdfjs-dist` |
| Photo segmentation | `@mediapipe/tasks-vision` + MediaPipe Selfie Segmenter |
| DOCX / ZIP | `docx`, `jszip` |
| Icons | `lucide-react` |

## Run locally

**Prerequisites:** Node.js 20+ and npm.

```bash
git clone https://github.com/Dev-Harshupadhyay/Pdf-unlocker-.git
cd Pdf-unlocker-
npm install
npm run dev
```

Open the local URL shown by Vite, usually `http://localhost:5173`.

```bash
npm run build      # TypeScript check + production build
npm run preview    # Preview the built site
```

## Browser checks

```bash
npx playwright install --with-deps chromium
npm run build
npm run test:browser
```

The browser checks cover PDF operations, photo permission, local person cutout, white/transparent backgrounds, passport dimensions, print-sheet downloads, dialogs, navigation, and responsive overflow. The photo test loads the public MediaPipe model/runtime assets from their CDNs.

## Project structure

```text
Pdf-unlocker-/
├── docs/                   # README screenshots
├── public/images/           # Hero illustration and sample portrait
├── scripts/                # Browser QA and screenshot scripts
├── src/
│   ├── components/         # PDF workspace, photo workspace, dialogs, sections
│   ├── data/tools.ts       # Tool labels, descriptions, and icons
│   ├── lib/pdf-tools.ts    # PDF processing
│   ├── lib/photo-tools.ts  # On-device segmentation, cropping, and export
│   ├── App.tsx
│   └── index.css
├── index.html
├── package.json
└── vite.config.ts
```

## Limitations

- Passport photo presets provide **pixel dimensions at 300 DPI**; they do not guarantee compliance with every country’s official framing, expression, background, or file-size rules.
- Background removal runs entirely on-device. Portraits are handled by the AI person mask, common objects by general-object segmentation, and anything else by smart color detection — the manual correction brush is there for any region that needs a human touch.
- The AI model/runtime need an internet connection the first time the photo tool is used. Images themselves remain local.
- PDF-to-Word extracts editable text; it does not reproduce complex layouts, tables, images, or scanned text. OCR is not included.
- Certificate-encrypted, damaged, or unusual PDFs may not be supported. Editing a signed PDF may invalidate its digital signature.
- PDF-to-JPG is limited to 100 pages per file; splitting is limited to 200 selected pages per file. Large files depend on available device memory.

## Contributing

Issues and pull requests are welcome. For substantial changes, please open an issue first to discuss what you would like to change.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.

<div align="center">

**Made with ❤️ for private, hassle-free file work.**

</div>
