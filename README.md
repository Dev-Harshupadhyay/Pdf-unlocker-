<div align="center">

# 🔓 Pdf-Unlocker

### Your PDFs. Without the limits.

**Unlock password-protected PDFs, convert PDF to Word, whiten photo backgrounds, merge, split, compress & protect — 100% privately, right in your browser.**

No upload. No server. No sign-up. No file ever leaves your device.

![React](https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-7-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38BDF8?style=for-the-badge&logo=tailwindcss&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)

</div>

---

## 📖 Introduction

**Pdf-Unlocker** is a complete, responsive, browser-based PDF toolkit built with **React, TypeScript, HTML & CSS**. It helps you work with PDFs quickly and safely — without uploading your private documents to any server.

Whether you forgot a PDF password (for your own file), need to convert a PDF to an editable Word document, merge multiple PDFs into one, compress a large file, or turn a photo’s background clean white — everything happens **locally in your browser** using modern JavaScript libraries.

> 🔒 **Privacy first:** All processing is done in browser memory. Your files and passwords are never sent to a server, stored, or shared.

---

## 📸 Screenshots

### 🏠 Homepage — Hero & Toolkit Workspace

![Homepage — hero and PDF toolkit workspace](docs/screenshot-home.png)

### 🎨 White Background — photo background → white, with size & format controls

![White Background tool with sliders and output options](docs/screenshot-whitebg-tool.png)

![White Background result — ready to download](docs/screenshot-whitebg-result.png)

### ⚙️ How it works & Tool cards

![How it works and tool cards](docs/screenshot-tools.png)

---

## ✨ Features

| Tool | Description |
|------|-------------|
| 🔓 **Unlock PDF** | Unlock password-protected PDFs — **multi-PDF support (up to 20 files)**, shared or individual passwords, original content preserved |
| 📄 **PDF to Word (DOCX)** | Convert PDF to editable `.docx` with basic text styling & page breaks. Optional `.txt` output |
| 🔀 **Merge PDF** | Combine multiple PDFs in your chosen order into one file |
| 🖼️ **PDF to JPG** | Render every page as a high-quality JPG image |
| 📑 **JPG to PDF** | Combine JPEG/PNG images into automatically oriented A4 PDF pages |
| ✂️ **Split PDF** | Export individual pages or selected page ranges |
| 🗜️ **Compress PDF** | Lossless stream & font optimization — already optimized files are kept as-is |
| 🔐 **Protect PDF** | AES-256 password protection, including changing an existing password |
| 🎨 **White Background** | Turn any JPG/PNG photo’s background white — adjustable background match & edge softness, output size (original / 1024 / 2048 / 4096 px) and format (PNG / JPG) |

### More highlights
- 📂 **Drag & drop** + native multi-file selection
- 🗑️ Easy file removal & reordering (merge / images)
- 📦 Download files individually or together as a **ZIP**
- 👁️ Password visibility toggle & clear per-file error messages
- 📊 Real-time progress for every file
- 🧪 Locally generated sample documents to test instantly
- 📱 Fully responsive — mobile, tablet & desktop
- ♿ Accessible dialogs, FAQ accordion & privacy info

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|------------|
| **Frontend** | React 19, TypeScript, HTML5, CSS3 |
| **Styling** | Tailwind CSS 4, custom CSS |
| **Build Tool** | Vite 7 |
| **PDF Engine** | `@libpdf/core`, `pdfjs-dist` (PDF.js) |
| **Word Export** | `docx` |
| **ZIP Export** | `jszip` |
| **Icons** | `lucide-react` |

---

## 🚀 Getting Started

### Prerequisites
- [Node.js](https://nodejs.org/) 18+ (recommended 20+)
- npm (comes with Node.js)

### Installation & Run

```bash
# Clone the repo
git clone https://github.com/Dev-Harshupadhyay/Pdf-unlocker-.git
cd Pdf-unlocker-

# Install dependencies
npm install

# Start development server
npm run dev
```

Open the URL shown in your terminal (usually `http://localhost:5173`) in your browser. 🎉

### Build for Production

```bash
npm run build      # Type-check + production build
npm run preview    # Preview the production build locally
```

---

## 📋 How to Use

1. **Choose a tool** from the homepage — e.g. *Unlock PDF* or *PDF to Word*.
2. **Select or drag & drop** your PDF file(s). For unlocking, enter the password you already know.
3. **Confirm permission** — tick the checkbox confirming you own the file or have permission to process it.
4. **Click Process** and wait for the progress bar.
5. **Download** your result individually, or download all files as a ZIP.

> ⚠️ **Note:** Unlocking requires the correct password. This tool does **not** crack, guess, or recover passwords. It only removes the restriction when you provide the valid password for a file you own / have permission to use.

---

## 📁 Project Structure

```
Pdf-unlocker-/
├── docs/                   # Screenshots for README
├── public/                 # Static assets (images, favicon)
├── scripts/                # Browser QA / smoke test scripts
├── src/
│   ├── components/         # Header, Workspace, Dialog, Sections
│   ├── data/               # Tool definitions
│   ├── lib/                # PDF processing logic
│   ├── utils/              # Helpers (cn, etc.)
│   ├── App.tsx             # Main app
│   ├── main.tsx            # Entry point
│   └── index.css           # Global styles
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## 🔒 Privacy & Permission

- Documents and passwords stay **in browser memory only** — nothing is uploaded.
- You explicitly select files and confirm ownership / permission before processing.
- Originals are **never overwritten**; the workspace is cleared on refresh.
- The site loads fonts from Google Fonts. Document contents are never sent with those requests.

---

## ⚠️ Limitations

- PDF-to-Word extracts editable text — it is not an exact reproduction of complex layouts, images, or tables. OCR is not included.
- Certificate-encrypted PDFs and some unusual / damaged PDFs may not be supported.
- Editing a signed document may invalidate its digital signature.
- PDF-to-JPG is limited to 100 pages per file; splitting is limited to 200 selected pages per file.
- Very large documents depend on your device's available memory.

---

## 🤝 Contributing

Contributions, issues, and feature requests are welcome!

1. Fork the repo
2. Create your feature branch (`git checkout -b feat/amazing-feature`)
3. Commit your changes (`git commit -m 'feat: add amazing feature'`)
4. Push to the branch (`git push origin feat/amazing-feature`)
5. Open a Pull Request

---

## 📄 License

This project is licensed under the **MIT License** — see the [LICENSE](LICENSE) file for details.

---

<div align="center">

**Made with ❤️ for private, hassle-free PDF work.**

⭐ If you like this project, give it a star on GitHub!

</div>
