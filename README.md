# XM-Studio

> High-performance offline Digital Signal Processing (DSP) workstation, chiptune engine, and tracker module player for desktop and mobile browsers.

---

## Use the App

**Launch Online:** **[farhan-real.github.io/XM-Studio](https://farhan-real.github.io/XM-Studio)** or **[xm-studio.pages.dev](https://xm-studio.pages.dev/)**

* **Runs Everywhere:** Works in Desktop and Android browsers (Chrome, Brave, Firefox, Safari, Edge) across portrait and landscape orientations with zero installation.
* **100% Client-Side Privacy:** All synthesis, DSP mixing, and MP3/WAV encoding run locally via WebAssembly and Web Audio. Nothing is uploaded.
* **Offline PWA:** Application shell precaching and runtime audio caching (service-worker.js) support instant offline playback.

---

## Overview

XM-Studio plays, visualizes, curates, and exports **68 tracker/container formats** and **12 native audio streams**:

* **Tracker Modules:** FastTracker II (.xm), ProTracker (.mod), Impulse Tracker (.it), ScreamTracker (.s3m), OpenMPT (.mptm), MultiTracker (.mtm), Future Composer (.fc, .fc13, .fc14), MO3/OXM (.mo3, .oxm), OctaMED (.med), Composer 669 (.669), and 50+ classic Amiga/PC formats and compressed containers (.xpk, .ppm, .mmcmp).
* **Native Audio Streams:** .flac, .wav, .mp3, .ogg, .oga, .opus, .aac, .m4a, .m4b, .weba, .webm, and .mp4.

Powered by libopenmpt 0.8.9 compiled to WebAssembly with automatic v128 SIMD acceleration (plus a baseline WASM fallback for non-SIMD browsers), it provides sample-accurate synthesis, sinc interpolation, stereo separation, and spectrum analysis.

---
## Keyboard Shortcuts

XM-Studio provides global desktop keyboard navigation for workstation transport, volume, playback modes, and archive searching:

| Key | Action | Description |
| :--- | :--- | :--- |
| <kbd>Space</kbd> / <kbd>K</kbd> | **Play / Pause** | Toggle active audio synthesis / streaming |
| <kbd>→</kbd> | **Seek Forward** | Advance playback timestamp by +5 seconds |
| <kbd>←</kbd> | **Seek Backward** | Rewind playback timestamp by -5 seconds |
| <kbd>↑</kbd> | **Volume Up** | Increase master output volume (+5%) |
| <kbd>↓</kbd> | **Volume Down** | Decrease master output volume (-5%) |
| <kbd>Shift</kbd> + <kbd>→</kbd> / <kbd>N</kbd> / <kbd>]</kbd> | **Next Track** | Advance to next playable track in queue |
| <kbd>Shift</kbd> + <kbd>←</kbd> / <kbd>P</kbd> / <kbd>[</kbd> | **Previous Track** | Return to previous track in queue |
| <kbd>M</kbd> | **Mute** | Toggle master output mute |
| <kbd>F</kbd> | **Favorite** | Star / unstar currently loaded deck track |
| <kbd>R</kbd> | **Random Track** | Pick and play a random supported track |
| <kbd>S</kbd> | **Cycle Mode** | Rotate mode (`NEXT` ➔ `LOOP` ➔ `RAND` ➔ `STOP`) |
| <kbd>L</kbd> | **Toggle Loop** | Toggle between Loop and Next mode |
| <kbd>/</kbd> | **Search** | Jump cursor directly to Archive search input |
| <kbd>H</kbd> / <kbd>F1</kbd> | **Shortcut Guide** | Open on-screen interactive shortcut cheat sheet |
| <kbd>Esc</kbd> | **Dismiss / Unfocus** | Close active modals, dismiss guides, or blur search |

> *Note: Shortcuts are automatically suppressed when entering text inside input fields or search bars.*

---

## Three-Phase Playback Pipeline

Tracker modules are song instructions plus samples, not linear audio streams. Real-time software synthesis drains mobile batteries, while encoding a full MP3 before starting causes awkward delays. XM-Studio solves both with a three-phase pipeline:

```mermaid
flowchart LR
  A["Select Track"] --> B["Phase 1: Live DSP\ndspworker.js to worklet.js\n0 ms Instant Start"]
  A --> C["Phase 2: Background Compile\nworker.js + mp3.wasm + fft.js\n18,432-Sample Batches"]
  C --> D["Phase 3: Native Handoff\nnativeAudio (15 ms Ramp)\n0% DSP CPU"]
```

| Phase | Deck Status | Pipeline | Benefit |
| :--- | :--- | :--- | :--- |
| **1. Instant Start** | PLAYBACK: ENGINE (green) | dspworker.js (openmpt.js choosing libopenmptsimd.js or libopenmptwasm.js) streams float PCM over a zero-copy MessagePort to worklet.js. | Starts with **0 ms latency**. |
| **2. Parallel Compile** | COMPILE: COMPILING (gold %) | A persistent warm worker.js (via compiler.js) encodes 320 kbps MP3 (WasmMediaEncoder + mp3.wasm) or 16-bit WAV in 18,432-sample (16× 1152) batches while fft.js builds 28-band visData. | Runs on a separate core; audio **never stutters**. |
| **3. Native Handoff** | PLAYBACK: MP3 / WAV (blue), COMPILE: READY (green) | nativeAudio pre-seeks while muted to the phase-aligned timestamp and takes over via a 15 ms linear ramp; the DSP worker stops. | Drops DSP CPU to **0%** to save battery. |

---

## Architecture & Optimizations

### Audio Engine & Multithreaded DSP

```mermaid
flowchart LR
  DSP["dspworker.js\n(OpenMPT WASM)"] -->|MessagePort| WK["worklet.js\n(32-Slot Ring Buffer)"]
  WK --> WG["workletGain"]
  NA["nativeAudio\n(CORS / Blob)"] --> NG["nativeGainNode"]
  WG --> MG["Master Gain"]
  NG --> MG
  MG --> HP["25 Hz Highpass\n(Q = 0.707)"]
  HP --> AN["Analyser\n(64-pt FFT)"]
  AN --> OUT["Audio Output"]
```

* **Zero Main-Thread DSP:** dspworker.js and worklet.js keep 100% of synthesis off the UI thread without deprecated ScriptProcessorNode APIs, synthesizing natively at 48 kHz with interactive latency hints.
* **Automatic SIMD Routing:** At worker boot, openmpt.js checks WebAssembly.validate for v128 SIMD support, loading libopenmptsimd.js on modern Chromium, Brave, Firefox, and Safari or libopenmptwasm.js on non-SIMD targets via event-driven init (zero polling).
* **Ring-Buffered Audio Thread:** worklet.js uses a fixed 32-slot circular ring buffer, vectorized Float32Array.set output copies, a pendingChunks pull-flooding guard, and automatic underrun recovery.
* **Fast Transfers & Linear Timing:** dspworker.js copies HEAPF32 PCM in ~0.03 ms (Float32Array.set), pre-allocates 4,096-frame left/right WASM buffers, and tracks linear time (renderedFrames / sampleRate) without pattern-row jitter.
* **Signal Cleanup & Strict Metadata:** A 25 Hz biquad highpass (Q = 0.707) strips DC bias; meta.js reads tracker and type_long tags (such as FASTTRACKER 2 V1.04, PROTRACKER 2.3D, IMPULSE TRACKER 2.14, and SCREAM TRACKER 3.20) and raises explicit errors on missing metadata or unknown formats.
* **CORS-Enabled Native Streams:** Setting crossorigin="anonymous" on nativeAudio unlocks hardware playback and full Web Audio spectrum analysis for remote CORS-enabled .flac, .ogg, .opus, .mp3, .m4a, and .wav streams, with automatic URL.revokeObjectURL cleanup.

### Native Handoff Alignment

* **Latency Offsets:** Compensates for LAME's 528-sample MDCT priming delay (≈11 ms at 48 kHz via ENCODER_DELAY = 0.011; 0 ms for WAV) plus a 34 ms browser media start lead (PLAY_START_LEAD = 0.034).
* **Muted Pre-Seek & 15 ms Ramp:** nativeAudio seeks while muted (gain 0.0) to eliminate the 150 ms seek dropout, then crossfades with a 15 ms linear ramp anchored to the active AudioParam value to avoid -3 dB dips and comb filtering.
* **Isolated Gain & Fixed Rate:** Keeps playbackRate fixed at 1.0× (avoiding WSOLA resampler chirps) and separates workletGain from nativeGainNode so transitions never affect master volume.

### Compilation, Spectrum FFT & Lookahead

* **Warm Worker Pool:** compiler.js reuses a single initialized Web Worker across active and lookahead jobs with jobId fencing, eliminating ~1.7 MB WASM re-parsing between tracks while preempting immediately on cancel.
* **Direct Float32 MP3 Encoding:** worker.js passes 18,432-sample (16× 1152) Float32Array WASM heap views straight into WasmMediaEncoder (lamewasm.js + mp3.wasm), running ~4.6× faster than pure-JS lamejs with zero float-to-int16 conversion loop.
* **Decoupled 64-Point FFT:** fft.js separates spectrum extraction from encoding (eliminating millions of % 64 modulo ops) and uses a precomputed Hann window, bit-reversal tables, and a logarithmic binMap to map 28 bands from -100 to -30 dB (0..255 via 10 log10 P - 30.103).
* **Serial 2-Track Lookahead:** precompiler.js compiles upcoming playlist tracks N+1 and N+2 sequentially with AbortController preemption, following deterministic shuffle order and pausing below 15% battery or when the tab is hidden.

### Visualizer, Virtual List & Input

* **Paced 15 FPS Visualizer:** visualizer.js reads O(1) byte offsets from visData during native playback, caps redraws at 15 FPS (~67 ms, cutting ~83% of GPU draws) and 1.25× DPR (>60% fill-rate savings), mounts Uint8Array caches zero-copy, skips idle clears, throttles during scroll, sleeps rAF when hidden, uses `{ alpha: false }` with imageSmoothingEnabled disabled, and clears immediately on btnUnload or stop.
* **Recycled 32-Card Pool & Momentum Scroll:** library.js renders 5,000+ songs by recycling 32 translate3d card nodes with cached format/favorite slot flags and container-level event delegation; scroller.js batches touch momentum in requestAnimationFrame (0.94 decay) with post-drag click suppression.
* **Keyboard Focus & Native Dialogs:** shortcuts.js restricts focus outlines to keyboard navigation (Tab, tablists, radiogroups, open dialogs), blurs clicked buttons and sliders, and disables mobile tap flashes; modal.js handles native `<dialog>` top-layer exit transitions.

### Storage, Quotas & Workstation Backup

* **Split Blob & Metadata Cache:** cache.js separates ~200-byte metadata (compiled_meta) from audio blobs (compiled_songs) so startup pruning and LRU updates never deserialize up to 210 MB of blobs, while enforcing a 35-song global ceiling, 10 songs per playlist, 3 recent playlists, dynamic migrations (oldVersion < newVersion), and stale XM/MOD/IT eviction.
* **Low-RAM Catalog & Fast Lookups:** custom.js and catalog.js strip blobs from RAM (loading on demand), pre-index lowercase search strings (artist\0title\0folder), and back favorites with an in-memory Set while playlist.js heals legacy metadata.
* **Streaming ZIP Backup:** zip.js exports and restores full workstations (custom audio, playlists, favorites, and sources) using slicing-by-8 CRC-32 tables and browser DecompressionStream (deflate-raw).

### Deck Controls & Background OS Integration

* **Status & Channel Badges:** Right-aligned status cluster shows PLAYBACK (ENGINE green, MP3/WAV sky-blue, IDLE) and COMPILE (COMPILING % gold, READY green, IDLE), paired with streamlined channel badges (32CH, 16CH, 4CH, 2CH).
* **Controls & Mobile Miniplayer:** Includes an interactive timeline scrubber, master volume/mute fader, four playback modes (STOP, NEXT, LOOP, RAND), deck favorite/playlist/random/locate controls, and a docked mobile miniplayer that expands on tap.
* **OS Integration:** background.js mounts a silent in-memory PCM WAV carrier loop for mobile background focus, updates tab speaker icons and title (▶ Song Title - Artist), and binds lock-screen/Bluetooth MediaSession controls (play, pause, previous, next, stop, seekto, skip) with SVG and 192/512 PNG artwork.

---
## Supported Formats

| Category | File Extensions |
| :--- | :--- |
| **Tracker Modules (68 Formats)** | `.xm`, `.mod`, `.it`, `.s3m`, `.mptm`, `.mtm`, `.mo3`, `.oxm`, `.fc`, `.fc13`, `.fc14`, `.med`, `.669`, `.667`, `.far`, `.ptm`, `.amf`, `.ams`, `.c67`, `.cba`, `.dbm`, `.digi`, `.dmf`, `.dsm`, `.dsym`, `.dtm`, `.etx`, `.fmt`, `.fst`, `.ftm`, `.imf`, `.ims`, `.ice`, `.j2b`, `.m15`, `.mdl`, `.mms`, `.mt2`, `.mus`, `.nst`, `.okt`, `.plm`, `.psm`, `.pt36`, `.puma`, `.rtm`, `.sfx`, `.sfx2`, `.smod`, `.st26`, `.stk`, `.stm`, `.stx`, `.stp`, `.symmod`, `.tcb`, `.gmc`, `.gtk`, `.gt2`, `.ult`, `.unic`, `.wow`, `.xmf`, `.gdm`, `.umx`, `.xpk`, `.ppm`, `.mmcmp` |
| **Native Audio Streams (12 Formats)** | `.flac` (Lossless), `.wav` (PCM), `.mp3` (MPEG Layer 3), `.ogg`, `.oga`, `.opus`, `.aac`, `.m4a`, `.m4b`, `.weba`, `.webm`, `.mp4` |

---

## Music Repositories & XM-Music Integration

XM-Studio streams audio on demand directly into client-side DSP memory without bundling music into application assets. By leveraging open CORS headers, it streams audio on demand directly into client-side Web Audio buffers.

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

#### Field Specifications

| Field | Type | Description |
| :--- | :--- | :--- |
| `title` | `string` | Track song title displayed in the player and card lists. |
| `artist` | `string` | Composer or musician name. |
| `folder` | `string` | Category, subfolder, or collection label for searching and grouping. |
| `path` | `string` | Relative path to the audio file from the repository root. |
| `ext` | `string` | Uppercase audio format extension (`XM`, `MOD`, `IT`, `S3M`, `FLAC`, etc.). |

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
    │   │   ├── audio.js        # Master playback & latency-aligned handoff
    │   │   ├── background.js   # MediaSession, lock screen & carrier audio
    │   │   ├── chiptune2.js    # AudioWorklet player manager & event bus
    │   │   ├── meta.js         # Engine identification & strict metadata validation
    │   │   ├── queue.js        # Playback queue, modes & lookahead preview
    │   │   └── visualizer.js   # 15 FPS spectrum visualizer loop & O(1) cache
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