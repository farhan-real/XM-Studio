# XM-Studio

> Client-side tracker module player and WebAssembly audio renderer.

**Live:** **[farhan-real.github.io/XM-Studio](https://farhan-real.github.io/XM-Studio)** | **[xm-studio.pages.dev](https://xm-studio.pages.dev/)**

Runs locally via WebAssembly and Web Audio with offline asset/track caching (service-worker.js). Supports 68 tracker/container formats and 12 browser-native audio formats via libopenmpt 0.8.9 (WASM + runtime v128 SIMD probe, with non-SIMD fallback):

* **Tracker:** .xm, .mod, .it, .s3m, .mptm, .mtm, .mo3, .oxm, .fc, .fc13, .fc14, .med, .669, .667, .far, .ptm, .amf, .ams, .c67, .cba, .dbm, .digi, .dmf, .dsm, .dsym, .dtm, .etx, .fmt, .fst, .ftm, .imf, .ims, .ice, .j2b, .m15, .mdl, .mms, .mt2, .mus, .nst, .okt, .plm, .psm, .pt36, .puma, .rtm, .sfx, .sfx2, .smod, .st26, .stk, .stm, .stx, .stp, .symmod, .tcb, .gmc, .gtk, .gt2, .ult, .unic, .wow, .xmf, .gdm, .umx, .xpk, .ppm, .mmcmp
* **Browser Audio:** .flac, .wav, .mp3, .ogg, .oga, .opus, .aac, .m4a, .m4b, .weba, .webm, .mp4

---
## Keyboard Shortcuts

Suppressed while typing in an input field.

| Key | Action |
| :--- | :--- |
| <kbd>Space</kbd> / <kbd>K</kbd> | Play / Pause |
| <kbd>←</kbd> / <kbd>→</kbd> | Seek -5s / +5s |
| <kbd>↑</kbd> / <kbd>↓</kbd> | Volume +/-5% |
| <kbd>Shift</kbd>+<kbd>←</kbd> / <kbd>P</kbd> / <kbd>[</kbd> | Previous track |
| <kbd>Shift</kbd>+<kbd>→</kbd> / <kbd>N</kbd> / <kbd>]</kbd> | Next track |
| <kbd>M</kbd> | Mute |
| <kbd>F</kbd> | Toggle favorite |
| <kbd>R</kbd> | Random track |
| <kbd>S</kbd> | Cycle mode (Next, Loop, Rand, Stop) |
| <kbd>L</kbd> | Toggle loop |
| <kbd>/</kbd> | Focus search |
| <kbd>H</kbd> / <kbd>F1</kbd> | Shortcut modal |
| <kbd>Esc</kbd> | Close modal / blur input |

---
## Three-Phase Playback Pipeline

Real-time WASM synthesis runs on start to avoid encode latency, then hands off to native audio once background compilation finishes to drop DSP CPU load.

```mermaid
flowchart LR
  SEL["Module Load"] --> P1["Phase 1: dspworker.js<br/>Live PCM"]
  SEL --> P2["Phase 2: worker.js<br/>mp3.wasm + FFT"]
  P2 --> P3["Phase 3: nativeAudio<br/>0% DSP CPU"]
  P1 -.->|Phase-Locked Handoff| P3
```

* **Phase 1 (PLAYBACK: ENGINE):** dspworker.js feeds 48 kHz float PCM over a MessagePort to worklet.js for immediate playback.
* **Phase 2 (COMPILE: %):** worker.js renders 320 kbps MP3 (mp3.wasm) or 16-bit WAV in 18,432-sample batches while fft.js builds 28-band spectrum frames (visData).
* **Phase 3 (PLAYBACK: MP3 / WAV, COMPILE: READY):** handoff.js phase-locks nativeAudio to worklet.js via a DelayNode, crossfades over 15 ms, and stops dspworker.js.

---

## Architecture

### Audio Graph & Workers

```mermaid
flowchart LR
  DSP["dspworker.js"] -->|Port| WK["worklet.js"]
  WK --> WG["workletGain"]
  NA["nativeAudio"] -.->|Tap| WK
  NA --> DL["DelayNode"] --> NG["nativeGain"]
  WG & NG --> MG["Master Gain"] --> HP["25 Hz HPF"] --> AN["Analyser"] --> SPK["Output"]
```

* **DSP & Worklet:** openmpt.js selects libopenmptsimd.js or libopenmptwasm.js via WebAssembly.validate. dspworker.js renders 4,096-frame stereo chunks into a 32-slot ring buffer in worklet.js with a pendingChunks guard and zero-fill underrun handling.
* **Clock Continuity:** dspworker.js tracks linear time via renderedFrames / sampleRate and re-syncs from openmpt_module_get_position_seconds on loop wrap. chiptune2.js interpolates worklet position against AudioContext.currentTime.
* **Filtering & Metadata:** A 25 Hz biquad highpass (Q = 0.707) strips tracker DC offset pre-output. meta.js requires valid tracker/type_long metadata and errors loudly on unparseable modules.

### Closed-Loop Handoff

* **Pre-Roll & Capture:** handoff.js pre-seeks nativeAudio ahead of the worklet with nativeGain at 0.0, taps nativeAudioSource into workletNode input 0, and triggers an 85 ms (4,096-sample) capture alongside worklet.js's 8,192-sample history ring and 12,288-sample lookahead queue.
* **Cross-Correlation & Delay Lock:** An 8x box-filtered coarse pass and full-rate ZNCC refinement locate the exact sample offset. nativeDelayNode aligns the native stream once its delay buffer fills, ramps gains over 15 ms, drops the tap, and stops dspworker.js. getPosition() subtracts the active delay to keep timeline and visData continuous.
* **Edge Cases:** Negative lag (slow startup) triggers an adaptive-lead retry; silent regions (RMS < 0.0015) fall back to clock delta.

### Background Compilation & Lookahead

* **Warm Worker:** compiler.js reuses a single worker.js instance across renders with jobId fencing, feeding 18,432-sample Float32Array views directly to WasmMediaEncoder (mp3.wasm).
* **Spectrum Extraction:** fft.js runs a 64-point Radix-2 Hann FFT mapped to 28 log bands (-100 to -30 dB -> 0..255) at 15 FPS.
* **Lookahead:** precompiler.js pre-renders N+1 and N+2 (including deterministic shuffle order) with AbortController preemption, pausing below 15% battery or when hidden.

### UI & Rendering

* **Visualizer:** visualizer.js indexes precomputed visData frames during native playback, capped at 15 FPS and 1.25x DPR, sleeping when hidden or paused.
* **Virtual List & Input:** library.js recycles 32 translate3d cards with delegated handlers; scroller.js handles rAF touch momentum (0.94 decay); modal.js and shortcuts.js handle native dialogs and keyboard-only focus rings.

### Storage & Caching

* **Split IDB Stores:** cache.js separates ~200-byte records (compiled_meta) from payloads (compiled_songs) so LRU pruning avoids reading blobs into RAM. Enforces 35 global tracks, 10 per playlist, and 3 recent playlists.
* **Catalog & Backup:** custom.js and catalog.js load uploaded/folder blobs on demand and index lowercase search strings in memory. zip.js and backup.js pack/unpack backups with CRC-32 and DecompressionStream (deflate-raw).
* **Background Carrier:** background.js plays an in-memory silent WAV carrier during synthesis to retain mobile audio focus and syncs MediaSession metadata/controls.

---
## Music Repositories & XM-Music Integration

XM-Studio fetches remote audio files on demand over CORS without bundling music in the app repository.

### Default Repository: `XM-Music`

By default, XM-Studio connects to **[XM-Music](https://github.com/farhan-real/XM-Music)** (`https://farhan-real.github.io/XM-Music/`), streaming thousands of indexed chiptunes and demoscene tracker modules directly through GitHub Pages.

### Backup Repository: `XM-Archive`

XM-Studio includes **XM-Archive** (`https://xm-archive.pages.dev/`) as a built-in secondary backup repository. Enable it under the **Source** tab to stream additional demoscene modules and mirrored chiptune releases.

---

### How to Set Up a Custom Music Repository

You can host your own audio library on GitHub Pages or any standard static web server and mount it directly into XM-Studio.

#### 1. Repository Directory Structure

Organize your audio files within a `music/` folder:

```text
My-Music-Repo/
├── tracks.json             <-- Root index manifest consumed by XM-Studio
├── generate_index.py       <-- Script to build tracks.json automatically
└── music/
    ├── Demoscene/
    │   └── Skaven - Catch That Goblin.xm
    └── Amiga/
        └── Jochen Hippel - Wings of Death.mod
```

File naming convention: `Artist - Title.ext` (e.g. `Purple Motion - Satellite One.s3m`).

#### 2. The `tracks.json` Manifest Format

At the root of your repository, supply a `tracks.json` array containing an entry for every track:

```json
[
  {
    "title": "Catch That Goblin",
    "artist": "Skaven",
    "folder": "Demoscene",
    "path": "music/Demoscene/Skaven - Catch That Goblin.xm",
    "ext": "XM"
  },
  {
    "title": "Wings of Death",
    "artist": "Jochen Hippel",
    "folder": "Amiga",
    "path": "music/Amiga/Jochen Hippel - Wings of Death.mod",
    "ext": "MOD"
  }
]
```

Fields: `title`, `artist`, `folder` (grouping/search label), `path` (relative to repo root), and `ext` (uppercase extension).
#### 3. Indexing Script (`generate_index.py`)

Use this Python script inside your repository to generate `tracks.json` recursively:

```python
import os, json, re

MUSIC_DIR = "music"
EXTS = (".xm", ".mod", ".it", ".s3m", ".mptm", ".mtm", ".mo3", ".oxm", ".fc", ".fc13", ".fc14", ".med", ".669", ".far", ".ptm", ".ult", ".umx", ".flac", ".mp3", ".ogg", ".oga", ".opus", ".wav", ".aac", ".m4a", ".weba")

tracks = []
for root, _, files in os.walk(MUSIC_DIR):
    for f in sorted(files):
        ext = os.path.splitext(f)[1].lower()
        if ext in EXTS:
            rel = os.path.relpath(os.path.join(root, f), ".").replace("\\", "/")
            base = re.sub(r'\s+', ' ', f.rsplit(".", 1)[0].replace("_-_", " - ").replace("_", " ")).strip()
            artist, title = base.split(" - ", 1) if " - " in base else ("Unknown Artist", base)
            folder = os.path.basename(root)
            tracks.append({
                "title": title.strip(),
                "artist": artist.strip(),
                "folder": folder if folder.lower() != "music" else "Root",
                "path": rel,
                "ext": ext.replace(".", "").upper()
            })

with open("tracks.json", "w", encoding="utf-8") as out:
    json.dump(tracks, out, indent=2, ensure_ascii=False)
```

#### 4. Enable GitHub Pages & Cross-Origin Access

1. Push your repository to GitHub.
2. Go to **Settings** → **Pages** → select **Deploy from a branch** (`main` / root).
3. GitHub Pages automatically serves files with open `Access-Control-Allow-Origin: *` headers, allowing XM-Studio to stream and decode files into Web Audio buffers.

#### 5. Connect to XM-Studio

1. In XM-Studio, click the **Source** tab in the navigation bar.
2. Under **Online Repositories (Multiple)**, enter your repository URL:
   ```text
   https://<your-username>.github.io/<repo-name>/
   ```
3. Click **+ Add**, then click **Sync All Repos**.
4. Tracks from all active repositories will blend into the unified **Archive** list.

---

## Local Development (Python)

To run or test XM-Studio locally, serve the directory with Python:

```bash
# Clone the repository
git clone https://github.com/farhan-real/XM-Studio.git
cd XM-Studio

# Start local server with Python
python3 -m http.server 8080
```

Open `http://localhost:8080` in your web browser.

---

## Downloading Core Dependencies Separately

XM-Studio relies on WebAssembly binaries hosted externally due to file size. Run the following commands in the project root directory to fetch all four core assets into `js/`:

```bash
# Download WasmMediaEncoder wrapper and LAME MP3 WASM binary
curl -fsSL -o js/lamewasm.js https://cdn.jsdelivr.net/npm/wasm-media-encoders@0.7.0/dist/umd/WasmMediaEncoder.min.js
curl -fsSL -o js/mp3.wasm https://cdn.jsdelivr.net/npm/wasm-media-encoders@0.7.0/wasm/mp3.wasm

# Download libopenmpt 0.8.9 WASM+SIMD and baseline WASM fallback
curl -fsSL -o js/libopenmptsimd.js https://cdn.jsdelivr.net/npm/chiptune3/libopenmpt.worklet.js
curl -fsSL -o js/libopenmptwasm.js https://cdn.jsdelivr.net/npm/@audio/decode-mod/src/mod.wasm.js
```

### Windows (PowerShell) Alternative

```powershell
$jsDir = (Resolve-Path "js").Path
Invoke-WebRequest -UseBasicParsing -Uri "https://cdn.jsdelivr.net/npm/wasm-media-encoders@0.7.0/dist/umd/WasmMediaEncoder.min.js" -OutFile (Join-Path $jsDir "lamewasm.js")
Invoke-WebRequest -UseBasicParsing -Uri "https://cdn.jsdelivr.net/npm/wasm-media-encoders@0.7.0/wasm/mp3.wasm" -OutFile (Join-Path $jsDir "mp3.wasm")
Invoke-WebRequest -UseBasicParsing -Uri "https://cdn.jsdelivr.net/npm/chiptune3/libopenmpt.worklet.js" -OutFile (Join-Path $jsDir "libopenmptsimd.js")
Invoke-WebRequest -UseBasicParsing -Uri "https://cdn.jsdelivr.net/npm/@audio/decode-mod/src/mod.wasm.js" -OutFile (Join-Path $jsDir "libopenmptwasm.js")
```

### Optional: Wrap for Classic Web Workers (Used in This Project)

XM-Studio uses this classic Web Worker wrap in `js/libopenmptsimd.js` and `js/libopenmptwasm.js`.

Upstream `chiptune3` and `@audio/decode-mod` ship as **ES Modules**, whereas `dspworker.js` and `worker.js` run as **classic Web Workers** (`new Worker(...)` using `importScripts()`). Loading the raw ES modules via `importScripts()` throws `SyntaxError` on `export default ...;` and `import.meta.url`.

Wrapping each file in an IIFE replaces import.meta.url with self.location.href, removes export default, isolates Emscripten's internal scope so only createOpenMptSimd / createOpenMptWasm are exposed, lets openmpt.js load only the SIMD or baseline bundle after probing WebAssembly.validate, and preserves compatibility with older mobile browsers and WebViews that lack module Worker support.

#### Bash (Node.js)

```bash
node -e "const fs=require('fs'),f='js/libopenmptsimd.js',s=fs.readFileSync(f,'utf8');if(!s.includes('createOpenMptSimd'))fs.writeFileSync(f,'(function(self){\n'+s.replace(/import\.meta\.url/g,'self.location.href').replace(/export\s+default\s+libopenmpt;\s*$/,'')+'\nself.createOpenMptSimd=libopenmpt;\n})(self);\n');"
node -e "const fs=require('fs'),f='js/libopenmptwasm.js',s=fs.readFileSync(f,'utf8');if(!s.includes('createOpenMptWasm'))fs.writeFileSync(f,'(function(self){\n'+s.replace(/import\.meta\.url/g,'self.location.href').replace(/export\s+default\s+createMod;\s*$/,'')+'\nself.createOpenMptWasm=createMod;\n})(self);\n');"
```

#### Windows (PowerShell)

```powershell
$u = New-Object System.Text.UTF8Encoding $false
$jsDir = (Resolve-Path "js").Path
foreach ($item in @(
  @{ File = "libopenmptsimd.js"; Fn = "createOpenMptSimd"; Target = "libopenmpt" },
  @{ File = "libopenmptwasm.js"; Fn = "createOpenMptWasm"; Target = "createMod" }
)) {
  $p = Join-Path $jsDir $item.File
  $s = [IO.File]::ReadAllText($p, $u)
  if ($s -notmatch $item.Fn) {
    $s = ($s -replace 'import\.meta\.url', 'self.location.href') -replace "export\s+default\s+$($item.Target);\s*$", ''
    [IO.File]::WriteAllText($p, "(function(self){`n$s`nself.$($item.Fn) = $($item.Target);`n})(self);`n", $u)
  }
}
```

### Verification

Ensure the files are placed directly inside `js/`:
```text
js/
├── lamewasm.js           # ~6 KB    (WasmMediaEncoder UMD wrapper)
├── libopenmptsimd.js     # ~1.5 MB  (libopenmpt 0.8.9 WASM+SIMD for classic Workers)
├── libopenmptwasm.js     # ~1.4 MB  (Baseline non-SIMD libopenmpt WASM fallback)
└── mp3.wasm              # ~133 KB  (LAME MP3 WebAssembly binary)
```

At runtime, openmpt.js probes WebAssembly.validate for v128 SIMD support and loads libopenmptsimd.js on SIMD-capable browsers or libopenmptwasm.js otherwise.

---

## Directory Architecture

```text
.
├── index.html                  # Workstation HTML chassis layout
├── manifest.json               # Progressive Web App manifest
├── service-worker.js           # Offline runtime asset caching & network-first shell
├── icon.svg                    # Vector chassis application icon
├── README.md                   # Technical documentation
├── css/
│   ├── main.css                # Chassis layout & CSS tokens
│   ├── badges.css              # Status indicators & engine badges
│   ├── player.css              # Deck chassis, readout & mobile miniplayer
│   ├── controls.css            # Transport controls, faders & buttons
│   ├── tracks.css              # Virtual list viewport & custom scrollbar
│   └── library.css             # Navigation tabs & source configuration
└── js/
    ├── lamewasm.js             # WasmMediaEncoder UMD wrapper
    ├── libopenmptsimd.js       # libopenmpt 0.8.9 WASM+SIMD Worker bundle
    ├── libopenmptwasm.js       # Baseline non-SIMD libopenmpt WASM Worker bundle
    ├── mp3.wasm                # LAME MP3 WebAssembly encoder binary
    ├── app.js                  # Main transport coordinator & deck status
    ├── engine/
    │   ├── dsp/
    │   │   ├── audio.js        # Master playback & native stream coordination
    │   │   ├── background.js   # MediaSession, lock screen & carrier audio
    │   │   ├── chiptune2.js    # AudioWorklet player manager & context clock interpolation
    │   │   ├── handoff.js      # Closed-loop PCM cross-correlation & DelayNode handoff
    │   │   ├── meta.js         # Engine identification & metadata validation
    │   │   ├── queue.js        # Playback queue, modes & lookahead preview
    │   │   └── visualizer.js   # 15 FPS spectrum visualizer & precomputed cache reader
    │   ├── export/
    │   │   ├── compiler.js     # Warm compilation worker pool & job fencing
    │   │   ├── export.js       # Audio export formats & instant download
    │   │   └── precompiler.js  # 2-track lookahead playlist precompiler
    │   └── workers/
    │       ├── dspworker.js    # Off-thread libopenmpt synthesis worker
    │       ├── fft.js          # 64-point FFT & logarithmic decibel mapping
    │       ├── openmpt.js      # Shared WASM+SIMD detector & OpenMPT helper
    │       ├── worker.js       # Background MP3/WAV compilation worker
    │       └── worklet.js      # Ring-buffered AudioWorkletProcessor
    └── data/
        ├── catalog/
        │   ├── catalog.js      # Catalog indexing, search filtering & sorting
        │   └── sources.js      # Multi-repo aggregator & local folder sources
        ├── playlist/
        │   ├── playlist.js     # Playlist CRUD & metadata synchronization
        │   └── playlistui.js   # Playlist views & modal collection picker
        ├── storage/
        │   ├── backup.js       # Full workstation ZIP export & restore
        │   ├── cache.js        # Split blob/metadata IndexedDB cache & quotas
        │   ├── custom.js       # IndexedDB custom track store & migration
        │   └── zip.js          # Pure JS binary ZIP writer & reader
        └── view/
            ├── library.js      # Virtual DOM card pool & archive navigation
            ├── modal.js        # Native <dialog> coordinator & DOM helpers
            ├── scroller.js     # Momentum custom scrollbar coordinator
            └── shortcuts.js    # Keyboard shortcuts & focus modality tracker
```

---

## License

XM-Studio is open source under the MIT License. Built with `libopenmpt` (`chiptune3` / `@audio/decode-mod`, BSD-3-Clause) and `wasm-media-encoders` / LAME (LGPL).