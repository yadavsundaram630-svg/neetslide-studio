# NEETSlide Studio

A personal, distraction-free **NEET PDF-to-Interactive-PPT Quiz Studio** built with **Next.js 15 (App Router, TypeScript)**, **Tailwind CSS**, **Framer Motion**, **pdfjs-dist**, **Gemini 2.5 Flash (`@google/genai`)**, **Recharts**, and **Firebase Free Spark Plan** (plus instant zero-config **IndexedDB Local Workspace**).

## Features

- **Personal NEET Library Dashboard (`/`)** — Subject filters (`All`, `Biology`, `Physics`, `Chemistry`), 4 live KPIs computed strictly from real data, Upload dropzone, curated 12-question Biology sample deck, and saved deck actions (`Continue`, `Wrong`, `Scorecard`, `Verify / Edit`, `Delete`).
- **AI Ingestion Studio (`/upload`)** — Upload any coaching module / DPP / PYQ PDF plus an optional Answer Key PDF or Quick Answer Key Paste Box (`1-2, 2-4, 3-1` or `1.B 2.A 3.C`).
  - **Smart Structured Quiz Mode:** Batch-parses 2–4 pages per request via `gemini-3.5-flash-lite` (with automatic 404 fallback to `gemini-2.5-flash-lite` / `gemini-2.0-flash`) structured JSON output and automatic exponential backoff on `429` rate limits.
  - **Image / OMR Fallback Mode:** Renders PDF pages directly as crisp images with interactive `(1)(2)(3)(4)` OMR buttons and `+4 / -1` scoring (no API key needed).
- **Zero-Error Verification Studio (`/verify?id=...`)** — Automated Sanity Auditor flags missing sequence numbers, incomplete options, invalid answers, empty/duplicate explanations, and missing diagrams. Side-by-side PDF page canvas with **Drag-to-Crop Diagram Tool** (compresses to `< 45 KB` WebP data URIs — zero paid Firebase Storage needed!).
- **Interactive PPT-Style Quiz Player (`/quiz?id=...`)** — Framer Motion slide transitions, touch swipe, keyboard shortcuts (`1–4`, `←/→`, `B` bookmark, `H` NCERT explanation), tactile `+4 / -1` feedback with `canvas-confetti` + Web Audio chimes, timers (`Practice`, `45s/Q`, `60s/Q`, `Full Test`), filters, and slide-out **NEET CBT Question Palette**.
- **Scorecard & Negative-Marking Analytics (`/scorecard?id=...`)** — Official `+4 / -1` breakdown, Negative Marking Loss callout, and **Recharts** horizontal bar chart of Accuracy % by Topic.
- **Global Wrong Bank & Doubts Revision (`/revision`)** — Cross-quiz review of every wrong question and bookmarked doubt.

## Quick Setup (Local Dev / Full Stack)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.local.example` to `.env.local`:
   ```bash
   cp .env.local.example .env.local
   ```
3. Add your free **Google AI Studio Gemini API Key** (`GEMINI_API_KEY`) and optional **Firebase Spark Plan Web App keys** (`NEXT_PUBLIC_FIREBASE_*`).
4. Paste `firestore.rules` into **Firebase Console → Firestore Database → Rules → Publish**.
5. Start dev server:
   ```bash
   npm run dev
   ```

## Static Publishing (GitHub Pages / Netlify)

The app includes `npm run build:static` (via `scripts/build-static.mjs`) which builds a static `out/` bundle while keeping `/api/parse-pdf` intact in the repository for SSR/Vercel/local dev.

- **GitHub Pages:** Configured via `.github/workflows/deploy.yml` (runs automatically on push to `main`).
- **Netlify:** Configured via `netlify.toml` (`npm run build:static` -> publishes `out/`).
- On static hosting, paste your free Gemini API key (and optional Firebase Web App JSON config) inside the in-app **Settings** modal — stored privately in browser `localStorage`.
