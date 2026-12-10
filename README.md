# XM-Studio

> High-performance offline Digital Signal Processing (DSP) workstation, chiptune engine, and tracker module player for desktop and mobile browsers.

---

## Use the App

XM-Studio runs directly in any modern web browser with zero installation:

**Launch Online:** **[farhan-real.github.io/XM-Studio](https://farhan-real.github.io/XM-Studio)** or **[xm-studio.pages.dev](https://xm-studio.pages.dev/)**

* **Runs Everywhere:** Works seamlessly across Desktop and Android browsers (Chrome, Firefox, Safari, Edge) in both portrait and landscape orientations.
* **100% Client-Side Privacy:** All audio synthesis, DSP mixing, and file processing happen locally via WebAssembly and Web Audio. Nothing is uploaded to external servers.
* **Offline Capable:** Progressive Web App (PWA) with runtime caching and application shell precaching (`service-worker.js`) for instant offline playback.

---

## Overview

XM-Studio plays, visualizes, curates, and exports classic tracker music modules along with modern lossless and compressed audio streams:

* **Tracker Modules (68 OpenMPT Formats):** FastTracker II (`.xm`), ProTracker (`.mod`), Impulse Tracker (`.it`), ScreamTracker (`.s3m`), OpenMPT (`.mptm`), MultiTracker (`.mtm`), Future Composer (`.fc`, `.fc13`, `.fc14`), MO3/OXM (`.mo3`, `.oxm`), OctaMED (`.med`), Composer 669 (`.669`), and 50+ classic Amiga/PC tracker and compressed container formats (`.xpk`, `.ppm`, `.mmcmp`).
* **Lossless & Native Audio Streams (12 Formats):** `.flac`, `.wav`, `.mp3`, `.ogg`, `.oga`, `.opus`, `.aac`, `.m4a`, `.m4b`, `.weba`, `.webm`, and `.mp4`.

Powered by `libopenmpt` 0.8.9 compiled to WebAssembly with automatic `v128` SIMD acceleration (plus a baseline WASM fallback for non-SIMD browsers), XM-Studio delivers sample-accurate synthesis, sinc interpolation, stereo separation, and responsive spectrum analysis.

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

## The Hybrid Dual-Engine Architecture

Tracker modules (`.xm`, `.mod`, etc.) are musical instructions with instrument samples, not linear audio files. Real-time software synthesis can drain mobile batteries, while waiting for full file encoding before playback causes awkward delays.

XM-Studio solves this with an intelligent **three-phase playback pipeline**:

```text
[Select Track] ──▶ Phase 1: Real-time Live DSP (0ms Instant Sound)
                        │
                        ▼ (Parallel off-thread Web Worker)
                   Phase 2: Background Compilation (MP3/WAV + Calibrated FFT Spectrum)
                        │
                        ▼ (Upon 100% render completion)
                   Phase 3: Seamless Native Handoff (0% DSP CPU, Battery Friendly)
```

### Phase 1: Instant Start (`PLAYBACK: ENGINE`)
* The moment you select a tracker module, raw binary is dispatched to an isolated WebAssembly synthesis worker (`dspworker.js` running `openmpt.js` with `libopenmptsimd.js` or baseline `libopenmptwasm.js`).
* Float PCM chunks stream through a zero-copy transferable `MessagePort` directly into a hardware-thread `AudioWorkletProcessor` (`worklet.js`).
* Playback begins **instantly with 0ms latency**.
* Deck status glows phosphor green: **`PLAYBACK: ENGINE`**.

### Phase 2: Parallel Background Compilation (`COMPILE: COMPILING`)
* A persistent warm compilation worker (`worker.js` coordinated by `compiler.js`) renders the full song in the background into 320k MP3 via `WasmMediaEncoder` (`mp3.wasm`) or 16-bit WAV audio using high-throughput 18,432-sample batches (16× 1152).
* Simultaneously, a dedicated FFT engine (`fft.js`) precomputes 28-band frequency spectrum frames for every frame of the song into a typed array buffer (`visData`).
* Because rendering executes on a separate CPU core, **the playing music never stutters, drops frames, or glitches**.
* Deck status pulses gold with live progress: **`COMPILE: COMPILING`** (e.g. `45%`).

### Phase 3: Seamless Native Handoff
* When compilation completes, the browser's native `<audio id="nativeAudio">` pre-seeks to the exact phase-aligned timestamp while muted.
* An equal-power linear de-clicking micro-ramp smoothly transitions audio output from the Worklet to the native audio element.
* The WebAssembly synthesis worker stops, cutting DSP CPU usage down to **0%**.
* Deck status transitions to sky-blue: **`PLAYBACK: MP3`** (or `WAV` if WAV export target is active), and compile status turns to green: **`COMPILE: READY`**.

---

## Features & Optimizations

### 1. Audio Engine & Multithreaded DSP

* **Worker-to-Worklet Multithreaded Pipeline:** Offloads 100% of OpenMPT module synthesis into a dedicated background Web Worker (`dspworker.js`) communicating directly with a real-time `AudioWorkletProcessor` (`worklet.js`) via a zero-copy transferable `MessagePort`. The browser's main UI thread never touches audio calculations, eliminating stutter and removing legacy `ScriptProcessorNode` deprecation warnings.
* **Sample-Accurate 48 kHz Synthesis:** Synthesizes audio natively at 48,000 Hz with interactive latency hints (`AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })`), eliminating resampling jitter or frequency aliasing.
* **Runtime WASM+SIMD Capability Routing (`openmpt.js`):** Probes `WebAssembly.validate` for `v128` SIMD support at worker boot, loading `libopenmptsimd.js` (0.8.9 + SIMD) on modern Chromium/Brave/Firefox/Safari browsers and `libopenmptwasm.js` (baseline WASM) on non-SIMD targets, with event-driven initialization (zero polling).
* **Zero-Allocation Worklet Ring Buffer & Pull Guard (`worklet.js`):** Fixed 32-slot circular ring buffer with native `Float32Array.set` output copies, `pendingChunks` pull-flooding protection, and automatic underrun recovery insulates the audio thread from GC pauses and background thread jitter.
* **0.03ms Fast TypedArray Memory Transfers:** `dspworker.js` copies OpenMPT WASM heap PCM via `Float32Array.set(HEAPF32.subarray(...))` and transfers ownership zero-copy over `MessagePort`.
* **Continuous Linear Frame Counting:** `dspworker.js` tracks continuous linear frame counts (`renderedFrames / sampleRate`), eliminating pattern-row quantization position jitter inherent in tracker position queries.
* **Persistent WASM Scratch Buffers:** Pre-allocated `_malloc` memory buffers (`leftBufferPtr`, `rightBufferPtr` for 4096 frames) prevent heap reallocation and memory fragmentation in WebAssembly memory.
* **25 Hz DC-Blocking Highpass Filter:** Biquad highpass filter ($Q=0.707$, $f_c=25\text{ Hz}$) removes DC bias and sub-audible infrasound inherent in retro tracker instruments before reaching the master gain stage.
* **Detailed Tracker Identification (`meta.js`):** Inspects both `tracker` and `type_long` OpenMPT metadata tags to resolve exact software and versions (e.g. `FASTTRACKER 2 V1.04`, `PROTRACKER 2.3D`, `IMPULSE TRACKER 2.14`, `SCREAM TRACKER 3.20`) rather than generic file extensions.
* **Strict Zero-Fallback Validation:** Falsy fallback operators (`||`) and placeholder defaults (`"Custom Artist"`, `"Local Artist"`, `'XM'`) are completely eliminated; missing metadata, corrupt formats, or unresolvable engines raise explicit, loud errors immediately.
* **CORS-Enabled Native Hardware Streams:** `<audio id="nativeAudio" crossorigin="anonymous">` enables hardware-accelerated playback and full Web Audio spectrum analysis across remote CORS-enabled `.flac`, `.ogg`, `.opus`, `.mp3`, `.m4a`, and `.wav` streams with automatic `URL.revokeObjectURL` lifecycle cleanup.

### 2. Latency-Compensated Zero-Stutter Native Handoff

* **LAME MP3 Priming Delay Offset (11ms):** Compensates for LAME MP3's 528-sample MDCT filterbank priming delay ($\approx 11\text{ms}$ at 48 kHz via `ENCODER_DELAY = 0.011`), eliminating phase drift between decoded MP3 audio and live WebAssembly PCM, while maintaining exact zero-offset alignment for uncompressed 16-bit WAV audio.
* **Hardware Buffer Lead Alignment (34ms):** Compensates for the 34ms hardware start lead (`PLAY_START_LEAD = 0.034`) between the seek event and the browser media engine emitting audio frames into Web Audio.
* **Muted Pre-Seeking:** `<audio id="nativeAudio">` pre-seeks to the latency-aligned timestamp with native gain muted (`gain = 0.0`) *before* playback begins, eliminating the 150ms seek dropout.
* **Phase-Aligned 15ms De-Clicking Ramp:** Smooth 15ms linear gain transition anchored directly to instantaneous `AudioParam.value`, avoiding the -3dB power dip and double-transient comb filtering of long crossfades.
* **Fixed 1.0× Playback Rate:** Prohibits `playbackRate` time-stretching during handoff, completely avoiding browser WSOLA grain-buffer chirps and resampler artifacts.
* **Dedicated Dual Gain Staging:** `player.workletGain` and `nativeGainNode` allow independent volume ramping and muting during stream preparation without affecting master fader levels.

### 3. Background Compilation & FFT Spectrum Precomputation

* **Persistent Warm Worker Pool (`compiler.js`):** Reuses a single initialized Web Worker across active and lookahead compilation jobs with `jobId` fencing, eliminating repeated ~1.7 MB WASM re-parsing between tracks while still preempting immediately on cancellation.
* **Direct Float32 WASM MP3 Encoding (`lamewasm.js` + `mp3.wasm`):** Feeds 18,432-sample (16× 1152) `Float32Array` WASM heap views straight into `WasmMediaEncoder` (`mp3.wasm`), achieving ~4.6x faster MP3 encoding than pure-JS `lamejs` and eliminating the JS float-to-int16 conversion loop.
* **Decoupled Inner Loop Optimization:** Isolates FFT spectrum extraction from audio encoding, eliminating millions of circular buffer writes and modulo operators (`% 64`).
* **Radix-2 FFT Spectrum Precomputation (`fft.js`):** Standalone 64-point FFT with precomputed Hann window and bit-reversal lookup tables computes 28-band spectrum magnitudes during background rendering.
* **Calibrated Decibel Curve:** FFT frames match native Web Audio decibel scaling ($-100\text{ dB}$ to $-30\text{ dB} \rightarrow 0..255$) with precomputed logarithmic bin lookup tables (`binMap`) and direct power-domain logarithm calculations ($10\log_{10} P - 30.103$) for seamless visual handoff.
* **Serial 2-Track Lookahead Precompilation (`precompiler.js`):** Precompiles upcoming playlist tracks ($N+1$, $N+2$) serially in the background with `AbortController` preemption, battery gating (<15%), and visibility pausing matching the active export format.
* **Deterministic Shuffle Synchronization:** In shuffle mode, precomputes a deterministic sequence so background precompilation targets the exact randomized tracks that will play next.

### 4. Zero-Lag Visualizer & Canvas Rendering Optimizations

* **$O(1)$ Spectrum Cache Lookup (`visualizer.js`):** Reads directly from precalculated `visData` byte offsets during native playback, bypassing live audio thread polling and FFT calculations.
* **Paced 15 FPS Draw Loop:** Caps visualizer canvas redraws to 15 FPS (~67ms interval), eliminating up to 83% of redundant GPU draw calls without losing perceived fluidity.
* **1.25× DPR Resolution Cap:** Restricts mobile canvas pixel density to 1.25× DPR on high-density screens, saving over 60% of GPU fill-rate overhead and memory bandwidth.
* **Idle-Frame Skip & Zero-Copy Cache Mount:** Avoids cloning precomputed `Uint8Array` spectrum buffers and skips redundant canvas clears during silent frames.
* **Scroll Throttling & Deep Sleep:** Pauses non-critical rendering during touch scrolling, and completely terminates `requestAnimationFrame` loops when the browser tab is hidden or device locked.
* **Composite Optimization:** Configured with `{ alpha: false }` and `imageSmoothingEnabled = false` for direct, non-blended GPU rasterization.
* **Pristine Canvas Clearing:** Unloading a track (`btnUnload`) or stopping immediately wipes spectrum bars and restores the dark grid chassis.

### 5. Persistent Virtual DOM, Modals & Input Modality

* **Persistent 32-Node Virtual DOM Pool (`library.js`):** Navigates catalogs of 5,000+ songs by recycling a fixed pool of 32 GPU-translated (`translate3d`) DOM cards with cached format and favorite slot flags to skip redundant DOM writes.
* **Single-Node Event Delegation:** Container-level event delegation across the Archive, Playlists, and Source panels eliminates thousands of per-card event closures and garbage collection pauses.
* **Zero-Reflow Custom Scroller (`scroller.js`):** rAF-batched touch momentum physics with exponential decay factor (0.94) and drag-click suppression.
* **Keyboard-Scoped Focus & Native `<dialog>` Modals (`shortcuts.js`, `modal.js`):** Scopes `:focus-visible` outlines to `html.keyboard-nav` (`Tab` / tablist / dialog navigation), blurs buttons/sliders after pointer interaction, disables mobile tap flashes, and manages top-layer exit transitions on `<dialog>`.

### 6. Memory, Multi-Tier Storage & Self-Healing Cache

* **Split Blob & Metadata Stores (`cache.js`):** Separates ~200-byte records (`compiled_meta`) from audio blobs (`compiled_songs`), so cache startup pruning and LRU timestamp updates avoid deserializing up to 210 MB of blobs from IndexedDB.
* **Metadata-Only RAM Caching (`custom.js`, `catalog.js`):** Strips raw audio `Blob` payloads (`stripBlob`) from in-memory catalog arrays and loads binary blobs from IndexedDB strictly on demand, keeping heap usage minimal even with thousands of local tracks mounted.
* **Pre-Indexed $O(1)$ Search Strings:** Pre-computes lowercased null-delimited search strings (`artist\0title\0folder`) on track objects during indexing for sub-millisecond filtering.
* **$O(1)$ Favorites Set Caching:** Starred favorites use an in-memory `Set` lookup cache for instant favorite status checks during virtual list rendering.
* **Dynamic Database Migrations (`cache.js`, `custom.js`):** Upgrades IndexedDB object stores dynamically (`e.oldVersion < e.newVersion`) without hardcoded versions, automatically resetting schemas when database versions advance.
* **Stale Cache Sanitization & Quota Management:** Evicts stale generic engine records (`"XM"`, `"MOD"`, `"IT"`) and enforces a 35-song global ceiling, 10-song per-playlist quota, and 3 most-recent playlists policy.
* **Automatic Metadata Self-Healing:** Automatically repairs legacy playlist, favorite, and custom track tags by synchronizing against catalog indexes and module binary headers.
* **Pure JavaScript Streaming ZIP Engine (`zip.js`):** Streaming ZIP writer and reader with slicing-by-8 CRC-32 tables and `DecompressionStream('deflate-raw')` for full workstation backup and restore.

### 7. Workstation Deck, Transport & Status Badges

* **Dual Right-Aligned Status Cluster:**
  * **PLAYBACK Badge:** Displays **`ENGINE`** (phosphor green, real-time DSP synthesis), **`MP3`** (sky-blue, native hardware stream), or **`IDLE`** (slate gray).
  * **COMPILE Badge:** Displays **`COMPILING`** (gold, live rendering percentage and pulse animation), **`READY`** (green), or **`IDLE`** (slate gray).
* **Streamlined Channel Badge:** Displays channel count directly as **`32CH`**, **`16CH`**, **`4CH`**, or **`2CH`** without redundant labels.
* **Hardware Fader & Scrubber:** Interactive timeline progress bar with elapsed/total time readouts, master volume fader with mute toggle, and sample rate indicators.
* **Transport Modes:** 4 dedicated playback modes (`STOP`, `NEXT`, `LOOP`, `RAND`).
* **Deck Transport & Playlist Controls:** Deck favorite star, playlist picker, shuffle, loop, previous, play/pause, next, and jump-to-random track buttons.
* **Mobile Miniplayer:** Compact docked bottom bar on the mobile Archive view displaying track number badge, song title, artist, and transport controls, with one-tap toggle to the full Player Deck.

### 8. Background Playback & OS Integration

* **Continuous Audio Focus Carrier (`background.js`):** Generates an in-memory silent PCM WAV carrier loop satisfying mobile background audio policies and preventing thread suspension.
* **Chrome Media Visibility & Tab Audio Indicators:** Displays browser tab speaker icons, desktop Chrome Global Media Controls, and dynamic tab titles (`▶ Song Title - Artist`).
* **Full MediaSession Integration:** Lock-screen, notification shade, and Bluetooth controls for play/pause, previous, next, stop, seekto, and skip with dual vector and rasterized artwork (SVG + 192/512 PNG data URLs).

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

Wrapping each file in an IIFE `(function(self){ ... })(self);` replaces `import.meta.url` with `self.location.href`, strips `export default`, isolates Emscripten's internal scope so only `self.createOpenMptSimd` / `self.createOpenMptWasm` are exposed, allows `openmpt.js` to load only the SIMD or baseline bundle after probing `WebAssembly.validate`, and keeps compatibility with older mobile browsers and WebViews that lack module Worker support.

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

`openmpt.js` automatically detects browser `v128` SIMD support via `WebAssembly.validate` and selects `libopenmptsimd.js` on SIMD-capable browsers or `libopenmptwasm.js` otherwise.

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