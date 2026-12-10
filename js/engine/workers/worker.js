/**
 * js/engine/workers/worker.js - Dedicated Web Worker for OpenMPT rendering and MP3/WAV compilation.
 */
/* global importScripts, XMOpenMpt, WasmMediaEncoder, computeFftBars, FFT_SIZE, FFT_BARS */
importScripts('fft.js', 'openmpt.js', '../../lamewasm.js');

let mp3EncoderPromise = null;

function getMp3Encoder() {
  if (!mp3EncoderPromise) {
    const wasmUrl = new URL('../../mp3.wasm', self.location.href).href;
    mp3EncoderPromise = WasmMediaEncoder.createEncoder('audio/mpeg', wasmUrl)
      .catch((err) => {
        mp3EncoderPromise = null;
        throw err;
      });
  }
  return mp3EncoderPromise;
}

function createWavBlob(pcmChunks, totalPcmBytes, sampleRate) {
  const header = new ArrayBuffer(44), view = new DataView(header);
  function writeStr(offset, str) {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  }
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalPcmBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalPcmBytes, true);
  return new Blob([header, ...pcmChunks], { type: 'audio/wav' });
}

function resolveEngineString(tracker, typeLong) {
  const t = tracker ? tracker.trim() : '', tl = typeLong ? typeLong.trim() : '';
  if (t && tl) {
    const tL = t.toLowerCase(), tlL = tl.toLowerCase();
    if (tL.includes('compatible') && !tlL.includes('compatible')) return tl.toUpperCase();
    if (tlL.includes('compatible') && !tL.includes('compatible')) return t.toUpperCase();
    return (t.length >= tl.length ? t : tl).toUpperCase();
  }
  if (tl) return tl.toUpperCase();
  if (t) return t.toUpperCase();
  throw new Error('OpenMPT failed to determine tracker engine metadata (type_long/tracker).');
}

async function runCompilation(data) {
  const jobId = data.jobId;
  let openmpt = null, modulePtr = 0, leftBufferPtr = 0, rightBufferPtr = 0;
  try {
    if (!data.sampleRate) throw new Error('Worker compilation error: sampleRate is required.');
    if (!data.format) throw new Error('Worker compilation error: format is required.');
    const sampleRate = data.sampleRate, isMp3 = data.format === 'mp3';

    const [mod, mp3Encoder] = await Promise.all([
      XMOpenMpt.ready(),
      isMp3 ? getMp3Encoder() : Promise.resolve(null)
    ]);
    openmpt = mod;

    const created = XMOpenMpt.createModule(openmpt, data.buffer, 0);
    modulePtr = created.modulePtr;
    const meta = created.meta;
    const engineName = resolveEngineString(meta.tracker, meta.type_long);
    const channelsStr = `${meta.channels}CH`;
    const duration = meta.duration, totalFrames = Math.ceil(duration * sampleRate);

    if (isMp3) {
      mp3Encoder.configure({ channels: 2, sampleRate: sampleRate, bitrate: 320 });
    }

    const BLOCK_SIZE = 1152, chunkSize = BLOCK_SIZE * 16;
    leftBufferPtr = openmpt._malloc(4 * chunkSize);
    rightBufferPtr = openmpt._malloc(4 * chunkSize);
    if (!leftBufferPtr || !rightBufferPtr) throw new Error('Failed to allocate stereo render buffers in Worker.');

    const baseL = leftBufferPtr >> 2, baseR = rightBufferPtr >> 2;
    const interleavedPcm = !isMp3 ? new Int16Array(chunkSize * 2) : null;
    const encodedChunks = [];
    let totalPcmBytes = 0;

    const VIS_FPS = 15, visStep = Math.max(1, Math.round(sampleRate / VIS_FPS));
    const totalVisFrames = Math.ceil(totalFrames / visStep) + 16;
    const visBuffer = new Uint8Array(totalVisFrames * FFT_BARS);
    const fftWindowBuf = new Float32Array(FFT_SIZE), prevTailMono = new Float32Array(FFT_SIZE);
    let hasPrevTail = false, visFrameIndex = 0, nextVisFrameTarget = 0, framesRendered = 0, lastReportedPct = -1;

    try {
      while (framesRendered < totalFrames) {
        const framesToRead = Math.min(chunkSize, totalFrames - framesRendered);
        const actual = openmpt._openmpt_module_read_float_stereo(modulePtr, sampleRate, framesToRead, leftBufferPtr, rightBufferPtr);
        if (!actual || actual <= 0) break;
        const heapF32 = openmpt.HEAPF32;

        if (isMp3) {
          const mp3buf = mp3Encoder.encode([
            heapF32.subarray(baseL, baseL + actual),
            heapF32.subarray(baseR, baseR + actual)
          ]);
          if (mp3buf && mp3buf.length > 0) encodedChunks.push(mp3buf.slice());
        } else {
          for (let i = 0; i < actual; i++) {
            let sL = heapF32[baseL + i], sR = heapF32[baseR + i];
            if (sL > 1.0) sL = 1.0; else if (sL < -1.0) sL = -1.0;
            if (sR > 1.0) sR = 1.0; else if (sR < -1.0) sR = -1.0;
            const idx = i << 1;
            interleavedPcm[idx] = (sL < 0 ? sL * 32768 : sL * 32767) | 0;
            interleavedPcm[idx + 1] = (sR < 0 ? sR * 32768 : sR * 32767) | 0;
          }
          const pcmSlice = interleavedPcm.slice(0, actual * 2);
          encodedChunks.push(pcmSlice.buffer);
          totalPcmBytes += pcmSlice.byteLength;
        }

        const chunkEnd = framesRendered + actual;
        while (nextVisFrameTarget < chunkEnd && visFrameIndex < totalVisFrames) {
          const localIdx = nextVisFrameTarget - framesRendered;
          if (localIdx >= FFT_SIZE - 1) {
            const start = localIdx - (FFT_SIZE - 1);
            for (let k = 0; k < FFT_SIZE; k++) fftWindowBuf[k] = 0.5 * (heapF32[baseL + start + k] + heapF32[baseR + start + k]);
          } else if (hasPrevTail) {
            const fromPrev = (FFT_SIZE - 1) - localIdx;
            for (let k = 0; k < fromPrev; k++) fftWindowBuf[k] = prevTailMono[FFT_SIZE - fromPrev + k];
            for (let k = 0; k <= localIdx; k++) fftWindowBuf[fromPrev + k] = 0.5 * (heapF32[baseL + k] + heapF32[baseR + k]);
          } else {
            for (let k = 0; k < FFT_SIZE; k++) {
              const srcIdx = Math.max(0, localIdx - (FFT_SIZE - 1) + k);
              fftWindowBuf[k] = 0.5 * (heapF32[baseL + srcIdx] + heapF32[baseR + srcIdx]);
            }
          }
          computeFftBars(fftWindowBuf, visBuffer, visFrameIndex * FFT_BARS);
          visFrameIndex++;
          nextVisFrameTarget += visStep;
        }

        const tailCount = Math.min(FFT_SIZE, actual), tailStart = actual - tailCount;
        for (let k = 0; k < tailCount; k++) prevTailMono[k] = 0.5 * (heapF32[baseL + tailStart + k] + heapF32[baseR + tailStart + k]);
        hasPrevTail = true;

        framesRendered += actual;
        const pct = Math.min(100, Math.round((framesRendered / totalFrames) * 100));
        if (pct !== lastReportedPct) {
          lastReportedPct = pct;
          self.postMessage({ type: 'progress', jobId: jobId, progress: pct / 100 });
        }
      }
    } finally {
      if (modulePtr) { openmpt._openmpt_module_destroy(modulePtr); modulePtr = 0; }
      if (leftBufferPtr) { openmpt._free(leftBufferPtr); leftBufferPtr = 0; }
      if (rightBufferPtr) { openmpt._free(rightBufferPtr); rightBufferPtr = 0; }
    }

    let finalBlob = null;
    if (isMp3) {
      const endBuf = mp3Encoder.finalize();
      if (endBuf && endBuf.length > 0) encodedChunks.push(endBuf.slice());
      finalBlob = new Blob(encodedChunks, { type: 'audio/mpeg' });
    } else {
      finalBlob = createWavBlob(encodedChunks, totalPcmBytes, sampleRate);
    }

    const trimmedVisBuffer = visBuffer.slice(0, visFrameIndex * FFT_BARS);
    self.postMessage({
      type: 'complete',
      jobId: jobId,
      blob: finalBlob,
      visData: trimmedVisBuffer.buffer,
      visFps: VIS_FPS,
      duration: duration,
      engine: engineName,
      channels: channelsStr
    }, [trimmedVisBuffer.buffer]);
  } catch (err) {
    if (openmpt) {
      if (modulePtr) { openmpt._openmpt_module_destroy(modulePtr); modulePtr = 0; }
      if (leftBufferPtr) { openmpt._free(leftBufferPtr); leftBufferPtr = 0; }
      if (rightBufferPtr) { openmpt._free(rightBufferPtr); rightBufferPtr = 0; }
    }
    console.error('[worker] runCompilation exception:', err);
    self.postMessage({ type: 'error', jobId: jobId, message: err.message });
  }
}

self.onmessage = function(e) {
  const data = e.data;
  if (!data || data.type !== 'compile') return;
  runCompilation(data);
};