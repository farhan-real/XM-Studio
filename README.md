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

Powered by libopenmpt 0.8.9 compiled to WebAssembly with automatic v128 SIMD acceleration (and a baseline WASM fallback for non-SIMD browsers), XM-Studio delivers sample-accurate synthesis, sinc interpolation, stereo separation, and responsive spectrum analysis.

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

Tracker modules are musical instructions with instrument samples, not linear audio files. Real-time software synthesis drains mobile batteries, while waiting for full file encoding before starting causes noticeable delays.

XM-Studio solves both with a three-phase playback pipeline:

```text
[Select Track] ──▶ Phase 1: Real-time Live DSP (0ms Instant Sound)
                        │
                        ▼ (Parallel off-thread Web Worker)
                   Phase 2: Background Compilation (MP3/WAV + Calibrated FFT Spectrum)
                        │
                        ▼ (Upon 100% render completion)
                   Phase 3: Seamless Native Handoff (0% DSP CPU, Battery Friendly)
```

### Phase 1: Instant Start (PLAYBACK: ENGINE)
* Selecting a tracker module sends the raw file to a WebAssembly worker (dspworker.js running openmpt.js with libopenmptsimd.js or the baseline libopenmptwasm.js fallback).
* Float PCM chunks stream over a zero-copy MessagePort straight into an AudioWorkletProcessor (worklet.js).
* Playback starts with 0 ms latency and the deck status turns phosphor green (PLAYBACK: ENGINE).

### Phase 2: Background Compilation (COMPILE: COMPILING)
* A persistent warm compilation worker (worker.js managed by compiler.js) renders the full track in 18,432-sample batches (16× 1152) into 320 kbps MP3 via WasmMediaEncoder (mp3.wasm) or 16-bit WAV.
* In parallel, fft.js precomputes 28-band spectrum frames for the entire track into visData.
* Because rendering runs on a separate core, live playback never stutters while COMPILE pulses gold with live progress (for example, 45%).

### Phase 3: Native Audio Handoff
* Once compilation finishes, the browser's native audio element (nativeAudio) pre-seeks while muted to the exact phase-aligned timestamp.
* A 15 ms linear de-clicking ramp transitions audio output from the AudioWorklet to the native audio element.
* The WebAssembly synthesis worker stops, dropping DSP CPU usage to 0%.
* Deck status switches to sky-blue (PLAYBACK: MP3 or WAV) and compile status turns green (COMPILE: READY).

---

## Features & Optimizations

### 1. Audio Engine & Multithreaded DSP

* **Worker-to-Worklet Pipeline:** Runs 100% of OpenMPT synthesis in a background Web Worker (dspworker.js) feeding a real-time AudioWorklet (worklet.js) over a zero-copy MessagePort. The UI thread never touches audio DSP, avoiding stutter and deprecated ScriptProcessorNode APIs.
* **48 kHz Interactive Synthesis:** Renders natively at 48,000 Hz with interactive latency hints, avoiding resampling jitter and aliasing.
* **Automatic WASM+SIMD Selection:** At worker boot, openmpt.js probes WebAssembly.validate for v128 SIMD support. Modern Chromium, Brave, Firefox, and Safari browsers load libopenmptsimd.js (0.8.9 + SIMD), while non-SIMD environments load libopenmptwasm.js, both initialized via events with zero polling.
* **Ring-Buffered Audio Thread:** worklet.js uses a fixed 32-slot circular ring buffer, vectorized Float32Array.set output copies, a pendingChunks pull-flooding guard, and automatic underrun recovery to stay immune to garbage collection pauses.
* **Fast Memory Transfers & Linear Timing:** dspworker.js copies PCM from HEAPF32 in ~0.03 ms via Float32Array.set and tracks continuous linear sample counts (renderedFrames / sampleRate) rather than jittery pattern-row queries.
* **Persistent Scratch Buffers & DC Filter:** Pre-allocated 4,096-frame left/right WASM buffers prevent heap fragmentation, and a 25 Hz biquad highpass filter (Q=0.707) strips sub-audible DC offset before the master gain stage.
* **Detailed Tracker Detection & Strict Validation:** meta.js reads both tracker and type_long metadata tags to show exact tracker versions (such as FASTTRACKER 2 V1.04, PROTRACKER 2.3D, IMPULSE TRACKER 2.14, or SCREAM TRACKER 3.20). Missing metadata, corrupt files, or unknown engines fail loudly with explicit errors rather than silent defaults.
* **CORS-Enabled Native Streams:** Setting crossorigin="anonymous" on nativeAudio allows hardware-accelerated playback and full Web Audio spectrum analysis for remote CORS-enabled .flac, .ogg, .opus, .mp3, .m4a, and .wav streams, with automatic URL.revokeObjectURL cleanup.

### 2. Smooth Native Handoff

* **Encoder & Hardware Alignment:** Compensates for LAME's 528-sample MDCT priming delay (≈11 ms at 48 kHz via ENCODER_DELAY = 0.011, 0 ms for WAV) plus a 34 ms browser media start lead (PLAY_START_LEAD = 0.034).
* **Muted Pre-Seeking & De-Clicking Ramp:** nativeAudio seeks while muted (gain 0.0) to eliminate the 150 ms seek dropout, then performs a 15 ms linear fade anchored to the current AudioParam value to avoid the -3 dB dip and comb filtering of long crossfades.
* **Fixed 1.0× Rate & Dual Gain Nodes:** Prohibits playbackRate stretching (avoiding WSOLA resampler chirps) and isolates workletGain from nativeGainNode so transitions never disturb the master volume fader.

### 3. Background Compilation & FFT Spectrum

* **Warm Worker Pool:** compiler.js reuses one initialized Web Worker across active and lookahead jobs with jobId fencing, eliminating ~1.7 MB WASM re-parsing between tracks while preempting cleanly on cancel.
* **Direct Float32 WASM MP3 Encoding:** worker.js passes 18,432-sample (16× 1152) Float32Array WASM heap views straight into WasmMediaEncoder (mp3.wasm), encoding ~4.6× faster than pure-JS lamejs with no float-to-int16 conversion loop.
* **Decoupled FFT & Calibrated Curve:** Separating spectrum analysis from audio conversion removes millions of circular buffer writes and modulo ops. fft.js computes a 64-point Radix-2 FFT (precomputed Hann window and bit-reversal tables) into 28 bands scaled from -100 dB to -30 dB (0..255) using a precomputed logarithmic binMap and power-domain math (10 log10 P - 30.103).
* **Serial 2-Track Lookahead:** precompiler.js prepares upcoming playlist tracks N+1 and N+2 sequentially in the background using AbortController preemption, pausing when battery is below 15% or the tab is hidden, and following a deterministic shuffle order when Shuffle is active.

### 4. Visualizer & Canvas Rendering

* **Precomputed Cache & Paced 15 FPS Loop:** visualizer.js reads O(1) byte offsets from visData during native playback and caps redraws at 15 FPS (~67 ms interval), cutting redundant GPU draw calls by ~83%.
* **Mobile Fill-Rate Savings:** Caps canvas resolution at 1.25× DPR (>60% GPU fill-rate savings), mounts Uint8Array caches without cloning, skips redundant clears during idle frames, pauses during touch scrolling, and stops requestAnimationFrame completely when the tab is hidden.
* **Non-Blended Context & Clean Reset:** Uses an opaque { alpha: false } 2D context with imageSmoothingEnabled disabled, and clears spectrum bars immediately on unload or stop.

### 5. Virtual List, Modals & Input Handling

* **Recycled 32-Node Card Pool:** library.js renders 5,000+ track catalogs smoothly by reusing 32 GPU-translated (translate3d) card nodes, caching format/favorite slot flags to skip redundant DOM updates, and delegating clicks at the container level.
* **Momentum Custom Scroller:** scroller.js batches scroll physics in requestAnimationFrame with a 0.94 decay factor and click suppression after drags.
* **Keyboard-Only Focus & Native Dialogs:** shortcuts.js scopes :focus-visible outlines to keyboard navigation (Tab, tablists, radiogroups, and open dialogs), blurs buttons and sliders after pointer clicks/drags, and disables mobile tap highlights. modal.js manages native `<dialog>` top-layer exit transitions.

### 6. Storage, Quotas & Backup

* **Split Blob & Metadata Cache:** cache.js separates ~200-byte metadata records (compiled_meta) from audio blobs (compiled_songs), so startup pruning and LRU timestamp updates never deserialize up to 210 MB of blobs from IndexedDB.
* **Low-RAM Catalog & Fast Lookups:** custom.js and catalog.js strip audio blobs from RAM (loading them only on play), pre-index lowercase search strings (artist\0title\0folder), and back favorites with an in-memory Set.
* **Migrations, Quotas & Self-Healing:** IndexedDB upgrades reset schemas dynamically (oldVersion < newVersion), evict stale generic engine entries (XM, MOD, IT), and enforce a 35-song global limit, 10 songs per playlist, and 3 most-recent playlists while repairing legacy track metadata against catalog headers.
* **Streaming ZIP Backup:** zip.js exports and restores full workstations (custom audio, playlists, favorites, and sources) using slicing-by-8 CRC-32 tables and browser DecompressionStream (deflate-raw).

### 7. Workstation Deck, Transport & Badges

* **Status & Channel Badges:** Right-aligned status cluster shows PLAYBACK (ENGINE in green, MP3/WAV in sky-blue, or IDLE) and COMPILE (COMPILING % in gold, READY in green, or IDLE), alongside streamlined channel badges (32CH, 16CH, 4CH, 2CH).
* **Controls & Mobile Miniplayer:** Includes an interactive timeline scrubber, master volume fader with mute, four playback modes (STOP, NEXT, LOOP, RAND), deck favorite/playlist/random/locate controls, and a docked mobile miniplayer that expands to the full deck on tap.

### 8. Background Playback & OS Integration

* **Mobile Audio Focus & MediaSession:** background.js mounts an in-memory silent PCM WAV carrier loop to prevent background suspension, updates tab audio indicators and title (▶ Song Title - Artist), and binds lock-screen/Bluetooth MediaSession controls (play, pause, previous, next, stop, seekto, skip) with SVG and 192/512 PNG artwork.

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