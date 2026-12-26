# SyncMux

Lossless audio-video sync and section-mute tool for screen recordings — runs **100% locally in your browser** and works completely offline as an installable PWA.

## Features

- **Lossless Video Quality:** Adjusts audio timing in milliseconds without re-encoding video frames, saving a brand-new copy while keeping your original file untouched.
- **No Offset Limit:** Shift audio earlier or later by any millisecond value with live real-time preview and waveform visualization.
- **Mute Selected Parts (Silence Cuts):** Mark start/end sections to mute to silence with smooth fade edges while preserving the exact same lossless video and audio sync offset.
- **Large File Support:** Uses zero-copy MP4/MOV box patching for instant multi-GB syncing and **Mediabunny** with dynamic browser storage (OPFS via `navigator.storage.estimate()`) for streaming exports.
- **Offline Ready:** Installable on Android, iOS, and desktop via Progressive Web App (PWA) caching. No videos are ever uploaded.
- **Saved Presets:** Save your calibrated device or game delay once for one-tap reuse.

## Deploy to Vercel from GitHub

1. Push this repository to GitHub.
2. Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
3. Vercel automatically detects `vite` from `vercel.json`:
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Click **Deploy**. No environment variables are required.

## Local Development

```bash
npm install
npm run dev
npm run build
```

## Open-Source Licenses & Attribution

SyncMux uses the following open-source software in compliance with its respective licenses:

- **Mediabunny** — Copyright © Vanilagy and contributors. Licensed under the **Mozilla Public License 2.0 (MPL-2.0)** ([github.com/Vanilagy/mediabunny](https://github.com/Vanilagy/mediabunny) · [mozilla.org/MPL/2.0](https://mozilla.org/MPL/2.0/)). Used unmodified as an npm dependency.
- **React** & **React DOM** — MIT License.
- **Vite** & **vite-plugin-pwa** — MIT License.
- **Tailwind CSS** — MIT License.
- **Lucide Icons** — ISC License.

Users retain full responsibility for copyright and permissions on the videos they process locally in their browser.
