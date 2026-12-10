/**
 * js/engine/workers/dspworker.js - Dedicated Web Worker hosting libopenmpt for off-main-thread DSP.
 */
/* global importScripts, libopenmpt */
self.libopenmpt = self.libopenmpt || {};
self.libopenmpt.print = function(text) { console.log('[libopenmpt DSP]', text); };
self.libopenmpt.printErr = function(text) { console.error('[libopenmpt DSP Error]', text); };

let isRuntimeReady = false, isRuntimeVerified = false, isRuntimeAborted = false, abortErrorMessage = '';
const readyQueue = [];

function flushReadyQueue(ok) {
  while (readyQueue.length > 0) {
    const item = readyQueue.shift();
    if (ok && isEngineReady()) item.callback();
    else if (item.errback) item.errback(new Error(abortErrorMessage ? abortErrorMessage : 'DSP engine aborted.'));
  }
}

const prevInit = self.libopenmpt.onRuntimeInitialized;
self.libopenmpt.onRuntimeInitialized = function() {
  isRuntimeReady = true;
  if (typeof prevInit === 'function') prevInit();
  flushReadyQueue(true);
};

const prevAbort = self.libopenmpt.onAbort;
self.libopenmpt.onAbort = function(msg) {
  isRuntimeAborted = true;
  abortErrorMessage = String(msg || 'Module aborted');
  console.error('[libopenmpt DSP Abort]', abortErrorMessage);
  if (typeof prevAbort === 'function') prevAbort(msg);
  flushReadyQueue(false);
};

self.libopenmpt.locateFile = function(f) {
  return '../../' + f;
};

importScripts('../../libopenmpt.js');

let directPort = null, sampleRate = 0, modulePtr = 0, ptrToFile = 0, isPlaying = false;
let repeatCount = -1, leftBufferPtr = 0, rightBufferPtr = 0, renderedFrames = 0, activeLoadId = 0;
const CHUNK_FRAMES = 4096;

function isEngineReady() {
  if (isRuntimeAborted) return false;
  if (isRuntimeVerified) return true;
  if (typeof libopenmpt === 'undefined' || !isRuntimeReady) return false;
  try {
    if (!libopenmpt.HEAPU8 || libopenmpt.HEAPU8.length === 0) return false;
    if (typeof libopenmpt._malloc !== 'function' || typeof libopenmpt._free !== 'function') return false;
    if (typeof libopenmpt._openmpt_module_create_from_memory !== 'function') return false;
    const probePtr = libopenmpt._malloc(4);
    if (!probePtr) return false;
    libopenmpt._free(probePtr);
    isRuntimeVerified = true;
    return true;
  } catch (err) {
    return false;
  }
}

function ensureScratchBuffers() {
  if (!leftBufferPtr && isEngineReady()) {
    leftBufferPtr = libopenmpt._malloc(4 * CHUNK_FRAMES);
    if (!leftBufferPtr) throw new Error('Failed to allocate scratch buffer for left channel.');
  }
  if (!rightBufferPtr && isEngineReady()) {
    rightBufferPtr = libopenmpt._malloc(4 * CHUNK_FRAMES);
    if (!rightBufferPtr) throw new Error('Failed to allocate scratch buffer for right channel.');
  }
}

function freeModule() {
  isPlaying = false;
  renderedFrames = 0;
  if (modulePtr) {
    libopenmpt._openmpt_module_destroy(modulePtr);
    modulePtr = 0;
  }
  if (ptrToFile) {
    libopenmpt._free(ptrToFile);
    ptrToFile = 0;
  }
}

function extractMetadata(mod) {
  const meta = {}, keys = ['title', 'artist', 'type_long', 'tracker', 'message'];
  for (let i = 0; i < keys.length; i++) {
    meta[keys[i]] = libopenmpt.ccall('openmpt_module_get_metadata', 'string', ['number', 'string'], [mod, keys[i]]);
  }
  if (!meta.type_long && !meta.tracker) throw new Error('OpenMPT failed to detect tracker format (type_long/tracker).');

  const ch = libopenmpt._openmpt_module_get_num_channels
    ? libopenmpt._openmpt_module_get_num_channels(mod)
    : libopenmpt.ccall('openmpt_module_get_num_channels', 'number', ['number'], [mod]);
  if (typeof ch !== 'number' || ch <= 0) throw new Error(`OpenMPT reported invalid channel count: ${ch}`);
  meta.channels = ch;

  libopenmpt.ccall('openmpt_module_set_repeat_count', 'number', ['number', 'number'], [mod, 0]);
  const rawDur = libopenmpt._openmpt_module_get_duration_seconds
    ? libopenmpt._openmpt_module_get_duration_seconds(mod)
    : libopenmpt.ccall('openmpt_module_get_duration_seconds', 'number', ['number'], [mod]);

  if (!isFinite(rawDur) || rawDur <= 0) throw new Error(`Invalid duration reported by libopenmpt: ${rawDur}s`);
  meta.duration = rawDur;
  return meta;
}

function renderAndSendChunk() {
  if (!isPlaying || !modulePtr || !directPort || !isEngineReady()) return;
  ensureScratchBuffers();

  const chunkPos = renderedFrames / sampleRate;
  const actual = libopenmpt._openmpt_module_read_float_stereo(modulePtr, sampleRate, CHUNK_FRAMES, leftBufferPtr, rightBufferPtr);

  if (actual === 0) {
    isPlaying = false;
    directPort.postMessage({ type: 'eos' });
    return;
  }

  renderedFrames += actual;
  const heapF32 = libopenmpt.HEAPF32;
  const baseL = leftBufferPtr >> 2, baseR = rightBufferPtr >> 2;
  const leftArray = new Float32Array(actual), rightArray = new Float32Array(actual);
  leftArray.set(heapF32.subarray(baseL, baseL + actual));
  rightArray.set(heapF32.subarray(baseR, baseR + actual));

  directPort.postMessage(
    { type: 'chunk', left: leftArray.buffer, right: rightArray.buffer, pos: chunkPos },
    [leftArray.buffer, rightArray.buffer]
  );
}

function renderBatch(count) {
  const num = Math.min(16, Math.max(1, count));
  for (let i = 0; i < num; i++) {
    if (!isPlaying || !modulePtr) break;
    renderAndSendChunk();
  }
}

function waitForEngine(callback, errback) {
  if (isRuntimeAborted) {
    if (errback) errback(new Error(abortErrorMessage ? abortErrorMessage : 'DSP engine aborted.'));
    return;
  }
  if (isEngineReady()) {
    callback();
    return;
  }
  const entry = { callback, errback };
  readyQueue.push(entry);
  setTimeout(() => {
    const idx = readyQueue.indexOf(entry);
    if (idx < 0) return;
    if (isEngineReady()) {
      readyQueue.splice(idx, 1);
      callback();
    } else {
      readyQueue.splice(idx, 1);
      if (errback) errback(new Error('DSP engine timed out in worker.'));
    }
  }, 15000);
}

self.onmessage = function(e) {
  const data = e.data;
  if (!data) return;

  if (data.action === 'init-port') {
    if (!data.sampleRate) throw new Error('dspworker init-port error: sampleRate is required');
    if (!data.port) throw new Error('dspworker init-port error: port is required');
    directPort = data.port;
    sampleRate = data.sampleRate;
    directPort.onmessage = (msgEvent) => {
      if (msgEvent.data && msgEvent.data.type === 'pull') renderBatch(msgEvent.data.count ? msgEvent.data.count : 1);
    };
  } else if (data.action === 'load') {
    const loadId = (typeof data.loadId === 'number') ? data.loadId : 0;
    activeLoadId = loadId;
    freeModule();
    waitForEngine(() => {
      if (loadId !== activeLoadId) return;
      try {
        const byteArray = new Uint8Array(data.buffer);
        if (!byteArray || byteArray.byteLength === 0) throw new Error('Empty module buffer received.');
        ptrToFile = libopenmpt._malloc(byteArray.byteLength);
        if (!ptrToFile) throw new Error('Failed to allocate memory for module buffer.');
        libopenmpt.HEAPU8.set(byteArray, ptrToFile);

        modulePtr = libopenmpt._openmpt_module_create_from_memory(ptrToFile, byteArray.byteLength, 0, 0, 0);
        if (!modulePtr) throw new Error('Could not parse tracker module (libopenmpt returned null pointer).');

        libopenmpt.ccall('openmpt_module_set_render_param', 'number', ['number', 'number', 'number'], [modulePtr, 3, 4]);
        libopenmpt.ccall('openmpt_module_set_render_param', 'number', ['number', 'number', 'number'], [modulePtr, 4, 5]);
        libopenmpt.ccall('openmpt_module_set_render_param', 'number', ['number', 'number', 'number'], [modulePtr, 2, 100]);

        const meta = extractMetadata(modulePtr);
        repeatCount = (typeof data.repeatCount === 'number') ? data.repeatCount : -1;
        libopenmpt.ccall('openmpt_module_set_repeat_count', 'number', ['number', 'number'], [modulePtr, repeatCount]);

        renderedFrames = 0;
        self.postMessage({ type: 'metadata', loadId: loadId, meta: meta });
      } catch (err) {
        if (loadId !== activeLoadId) return;
        console.error('[dspworker] Exception during module load:', err);
        self.postMessage({ type: 'error', loadId: loadId, message: err.message });
      }
    }, (err) => {
      if (loadId !== activeLoadId) return;
      console.error('[dspworker] Engine readiness error:', err);
      self.postMessage({ type: 'error', loadId: loadId, message: err.message });
    });
  } else if (data.action === 'play') {
    if (!modulePtr) {
      self.postMessage({ type: 'error', loadId: 0, message: 'Cannot play: No tracker module is loaded.' });
      return;
    }
    isPlaying = true;
    renderBatch(14);
  } else if (data.action === 'pause') {
    isPlaying = false;
  } else if (data.action === 'seek') {
    if (modulePtr && typeof data.seconds === 'number') {
      const targetSec = Math.max(0, data.seconds);
      libopenmpt.ccall('openmpt_module_set_position_seconds', 'number', ['number', 'number'], [modulePtr, targetSec]);
      renderedFrames = Math.round(targetSec * sampleRate);
      if (directPort) directPort.postMessage({ type: 'flush', position: targetSec });
      if (isPlaying) renderBatch(14);
    }
  } else if (data.action === 'repeat') {
    repeatCount = data.repeatCount;
    if (modulePtr) libopenmpt.ccall('openmpt_module_set_repeat_count', 'number', ['number', 'number'], [modulePtr, repeatCount]);
  } else if (data.action === 'stop') {
    isPlaying = false;
    renderedFrames = 0;
    if (modulePtr) {
      libopenmpt.ccall('openmpt_module_set_position_seconds', 'number', ['number', 'number'], [modulePtr, 0]);
    }
    if (directPort) directPort.postMessage({ type: 'flush', position: 0 });
  } else if (data.action === 'unload') {
    activeLoadId++;
    freeModule();
    if (directPort) directPort.postMessage({ type: 'flush', position: 0 });
  }
};