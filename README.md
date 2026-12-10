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

Tracker modules are song instructions with instrument samples, not linear audio files. Real-time software synthesis drains mobile batteries, while waiting for a full MP3 export causes noticeable startup delay. XM-Studio solves both with a three-phase pipeline:

```mermaid
flowchart LR
  subgraph S1 ["1. User Selection"]
    SEL["Track Selected<br/>Tracker Module"]
  end

  subgraph S2 ["2. Dual Engines"]
    direction TB
    P1["Phase 1: Live DSP<br/>dspworker to worklet<br/>0 ms Instant Sound"]
    P2["Phase 2: Compile<br/>worker + mp3.wasm<br/>18,432-Sample Batches"]
  end

  subgraph S3 ["3. Native Stream"]
    P3["Phase 3: Handoff<br/>nativeAudio (15 ms)<br/>0% DSP CPU"]
  end

  SEL --> P1
  SEL --> P2
  P2 --> P3
  P1 -.->|Zero-CPU Handoff| P3
```

| Phase | Deck Status | Pipeline | Benefit |
| :--- | :--- | :--- | :--- |
| **1. Instant Start** | PLAYBACK: ENGINE (green) | dspworker.js (openmpt.js choosing libopenmptsimd.js or libopenmptwasm.js) streams float PCM over a zero-copy MessagePort to worklet.js. | Starts with **0 ms latency**. |
| **2. Parallel Compile** | COMPILE: COMPILING (gold %) | A persistent warm worker.js (via compiler.js) encodes 320 kbps MP3 (WasmMediaEncoder + mp3.wasm) or 16-bit WAV in 18,432-sample (16× 1152) batches while fft.js builds 28-band visData. | Runs on a separate core; audio **never stutters**. |
| **3. Native Handoff** | PLAYBACK: MP3 / WAV (blue), COMPILE: READY (green) | nativeAudio pre-seeks while muted to the phase-aligned timestamp and takes over via a 15 ms linear ramp; the DSP worker stops. | Drops DSP CPU to **0%** to save battery. |

---
## Architecture & Optimizations

### Multithreaded DSP & Audio Graph

```mermaid
flowchart LR
  subgraph Inputs ["1. Audio Inputs"]
    direction TB
    DSP["dspworker.js<br/>OpenMPT WASM"] -->|MessagePort| WK["worklet.js<br/>32-Slot Ring"]
    NA["nativeAudio<br/>CORS Stream"]
  end

  subgraph Mix ["2. Gain Staging"]
    direction TB
    WK --> WG["workletGain<br/>15 ms Ramp"]
    NA --> NG["nativeGainNode<br/>Muted Pre-Seek"]
    WG & NG --> MG["Master Gain<br/>Volume Fader"]
  end

  subgraph Out ["3. Output Chain"]
    direction TB
    MG --> HP["25 Hz Highpass<br/>DC Block (Q=0.707)"]
    HP --> AN["AnalyserNode<br/>64-Point FFT"]
    AN --> SPK["Audio Output<br/>Speakers"]
  end

  Inputs --> Mix --> Out
```

* **Zero Main-Thread Synthesis:** 100% of OpenMPT audio generation runs in dspworker.js and worklet.js over a zero-copy MessagePort at 48,000 Hz with interactive latency hints, eliminating ScriptProcessorNode deprecation warnings and main-thread audio stalls.
* **Automatic SIMD Routing:** openmpt.js probes WebAssembly.validate for v128 SIMD support at boot. Modern Chromium, Brave, Firefox, and Safari instances load libopenmptsimd.js (0.8.9 with SIMD), while non-SIMD environments load libopenmptwasm.js, all using event-driven readiness with zero polling.
* **Ring-Buffered Audio Worklet:** worklet.js runs a fixed 32-slot circular ring buffer, vectorized Float32Array.set copies to hardware buffers, a pendingChunks guard to prevent over-pulling, and automatic zero-fill underrun recovery to survive GC pauses.
* **Low-Latency Memory Transfers:** dspworker.js extracts HEAPF32 PCM chunks in ~0.03 ms via Float32Array.set, pre-allocates 4,096-frame WASM scratch buffers to stop heap churn, and measures continuous linear time (renderedFrames / sampleRate) to eliminate pattern-row quantization jitter.
* **DC Filtering & Loud Validation:** A 25 Hz biquad highpass filter (Q = 0.707) strips retro hardware infrasound before the master gain stage. meta.js inspects tracker and type_long metadata (such as FastTracker 2, ProTracker 2.3D, Impulse Tracker 2.14, or Scream Tracker 3.20) and fails with explicit errors on unresolvable files instead of using silent fallbacks.
* **CORS-Enabled Hardware Audio:** Setting crossorigin="anonymous" on nativeAudio allows remote CORS-enabled .flac, .ogg, .opus, .mp3, .m4a, and .wav streams to feed MediaElementAudioSourceNode without browser zero-output security blocks, complete with URL.revokeObjectURL lifecycle cleanup.

### Native Handoff & Latency Alignment

* **Sub-Frame Offset Compensation:** Compensates for LAME's 528-sample MDCT filterbank priming delay (≈11 ms at 48 kHz via ENCODER_DELAY = 0.011, zero for uncompressed WAV) and an empirical 34 ms browser media start lead (PLAY_START_LEAD = 0.034).
* **Muted Pre-Seek:** nativeAudio pre-seeks to the aligned position while muted (gain 0.0) before starting playback, eliminating the standard 150 ms seek dropout.
* **Linear De-Clicking Ramp:** A 15 ms linear crossfade anchored directly to instantaneous AudioParam values transitions workletGain to nativeGainNode without a -3 dB volume dip or comb filtering.
* **WSOLA Chirp Prevention:** Keeps playbackRate locked at 1.0× to avoid browser time-stretch artifacts. Separate workletGain and nativeGainNode stages allow stream crossfading without disturbing master volume fader levels.

### Background Compilation & Lookahead Pipeline

```mermaid
flowchart LR
  subgraph Input ["1. Raw Source"]
    RAW["Raw Module<br/>ArrayBuffer"]
  end

  subgraph Worker ["2. worker.js (Warm Worker)"]
    direction TB
    MPT["openmpt.js<br/>WASM + SIMD"] -->|Float32 PCM| ENC["WasmMediaEncoder<br/>mp3.wasm (320k)"]
    MPT -->|Mono Mix| FFT["fft.js<br/>64-pt Radix-2"]
  end

  subgraph Storage ["3. IndexedDB Cache"]
    direction TB
    ENC --> BLOB[("compiled_songs<br/>Audio Blob")]
    FFT --> META[("compiled_meta<br/>visData + Timing")]
  end

  Input --> Worker --> Storage
```

* **Warm Worker Pool:** compiler.js keeps a single initialized Web Worker alive across active and lookahead renders with jobId fencing, eliminating ~1.7 MB of WASM re-parsing between songs while aborting instantly on user skips.
* **Direct Float32 WASM MP3 Encoding:** worker.js feeds 18,432-sample (16× 1152) Float32Array WASM heap views straight into WasmMediaEncoder (lamewasm.js + mp3.wasm), encoding ~4.6× faster than pure-JS encoders and skipping float-to-int16 conversion entirely.
* **Decoupled Spectrum FFT:** fft.js separates spectrum analysis from audio encoding to eliminate millions of modulo operations. A 64-point Radix-2 FFT with precomputed Hann window and bit-reversal tables extracts 28 frequency bands calibrated from -100 to -30 dB (0..255) via direct power-domain math (10 log10 P - 30.103).
* **Serial Lookahead Precompiler:** precompiler.js pre-renders tracks N+1 and N+2 sequentially in the background using AbortController preemption. It mirrors deterministic shuffle sequences when Random mode is active and pauses when battery drops below 15% or the browser tab is hidden.

### Spectrum Analysis & Canvas Visualizer

* **O(1) Precomputed Cache Lookup:** visualizer.js reads spectrum frames directly from visData byte offsets during native playback, bypassing live audio thread polling and real-time FFT calculations.
* **15 FPS Hardware Throttle:** Redraws are capped at 15 FPS (~67 ms interval) and pixel density is clamped to 1.25× DPR, eliminating up to 83% of redundant draw calls and saving over 60% of GPU fill-rate overhead on mobile displays.
* **Zero-Allocation Rendering:** Mounts precomputed spectrum typed arrays directly without buffer cloning, skips redraws on silent idle frames, pauses rendering during touch scrolls, and sleeps requestAnimationFrame entirely when the page is hidden.
* **Opaque Rasterization:** Canvas uses an opaque context ({ alpha: false }) with imageSmoothingEnabled disabled for direct GPU blitting, and clears spectrum bars immediately on song unload or stop.

### Virtual DOM & Interaction Physics

* **Recycled 32-Node Card Pool:** library.js manages 5,000+ tracks by recycling a fixed pool of 32 translate3d DOM cards. Format badges and favorite stars are diff-checked on card instances to skip redundant DOM mutations.
* **Single-Node Event Delegation:** Archive, Playlist, and Source panels delegate click and action events at the container level, avoiding thousands of per-card event listener closures.
* **Custom Momentum Scroller:** scroller.js executes touch momentum physics inside requestAnimationFrame with an exponential decay factor of 0.94 and suppresses accidental track clicks after touch drags.
* **Modal Architecture & Focus Modality:** shortcuts.js tracks keyboard versus pointer modality, scoping focus outlines strictly to keyboard navigation (Tab, arrow keys in tablists or radiogroups) and auto-blurring buttons or sliders after pointer interactions. modal.js coordinates native `<dialog>` top-layer exit animations.

### Storage Tiering & Lookahead Cache Lifecycle

```mermaid
flowchart LR
  subgraph Queue ["1. Playlist Queue"]
    direction TB
    T0["Track N<br/>Active Playback"]
    T1["Track N+1<br/>Next in Queue"]
    T2["Track N+2<br/>Lookahead Target"]
  end

  subgraph Gate ["2. Gating Checks"]
    direction TB
    PWR["Battery >= 15%<br/>& Tab Visible?"]
    PWR -->|Yes| HIT{"IndexedDB<br/>Cache Check"}
    PWR -->|No| SLP["Pause Task"]
  end

  subgraph Exec ["3. Cache & Quotas"]
    direction TB
    HIT -->|Miss| COM["Compile Lookahead<br/>AbortController"]
    HIT -->|Hit| RDY["Ready in Cache"]
    COM --> QTA["Quota Manager<br/>35 Global / 10 PL"]
  end

  Queue --> Gate --> Exec
```

* **Split Metadata & Blob Stores:** cache.js stores lightweight ~200-byte records in compiled_meta and binary payloads in compiled_songs. Startup cache pruning and LRU timestamp updates query only metadata, avoiding deserializing up to 210 MB of audio blobs into memory.
* **Three-Tier Quota Management:** Enforces a 35-song global ceiling (~210 MB limit), 10 songs per playlist quota, and retention of the 3 most-recent playlists. Dynamic database migrations (oldVersion < newVersion) reset schemas safely, and cache initialization purges stale generic engine records.
* **Low-RAM Catalog Indexing:** custom.js and catalog.js keep audio blobs out of JavaScript heap memory, loading them from IndexedDB strictly on demand. Lowercase search strings (artist\0title\0folder) and favorites are pre-indexed in memory Sets for sub-millisecond filtering.
* **Streaming ZIP Workstation Backup:** zip.js exports and restores custom tracks, playlists, favorites, and folder configurations using slicing-by-8 CRC-32 tables and native browser DecompressionStream (deflate-raw).

### Workstation Deck & Background Audio Focus

* **Dual Status Cluster:** Dedicated status badges display PLAYBACK state (ENGINE in green, MP3 or WAV in sky-blue, or IDLE in slate) alongside live COMPILE progress (COMPILING % with gold pulse, READY in green, or IDLE), paired with channel count badges (32CH, 16CH, 4CH, 2CH).
* **Transport Deck & Docked Miniplayer:** Features interactive scrubbers, volume fader with mute toggle, four playback modes (STOP, NEXT, LOOP, RAND), deck action shortcuts, and a docked mobile miniplayer that expands to the full deck on touch.
* **Audio Focus Carrier:** background.js runs a silent in-memory PCM WAV carrier loop that keeps mobile audio threads active in the background, updates browser tab audio indicators and titles (â–¶ Song Title - Artist), and synchronizes lock-screen MediaSession controls with SVG and 192/512 PNG artwork.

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