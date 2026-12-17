/**
 * js/engine/workers/dspworker.js - Dedicated Web Worker hosting libopenmpt for off-main-thread DSP.
 */
/* global importScripts, XMOpenMpt */
importScripts('openmpt.js');

let openmpt = null, directPort = null, sampleRate = 0, modulePtr = 0, isPlaying = false, needsRewind = false;
let repeatCount = -1, leftBufferPtr = 0, rightBufferPtr = 0, renderedFrames = 0, activeLoadId = 0, moduleDuration = 0;
const CHUNK_FRAMES = 4096;

function ensureScratchBuffers() {
  if (!openmpt) return;
  if (!leftBufferPtr) {
    leftBufferPtr = openmpt._malloc(4 * CHUNK_FRAMES);
    if (!leftBufferPtr) throw new Error('Failed to allocate scratch buffer for left channel.');
  }
  if (!rightBufferPtr) {
    rightBufferPtr = openmpt._malloc(4 * CHUNK_FRAMES);
    if (!rightBufferPtr) throw new Error('Failed to allocate scratch buffer for right channel.');
  }
}

function freeModule() {
  isPlaying = false;
  renderedFrames = 0;
  moduleDuration = 0;
  if (modulePtr && openmpt) {
    openmpt._openmpt_module_destroy(modulePtr);
    modulePtr = 0;
  }
}

function renderAndSendChunk() {
  if (!isPlaying || !modulePtr || !directPort || !openmpt) return;
  ensureScratchBuffers();

  let chunkPos = renderedFrames / sampleRate;
  if (repeatCount !== 0 && moduleDuration > 0 && chunkPos >= moduleDuration) {
    const modPos = openmpt._openmpt_module_get_position_seconds(modulePtr);
    if (isFinite(modPos) && modPos < chunkPos - 0.5) {
      renderedFrames = Math.round(modPos * sampleRate);
      chunkPos = renderedFrames / sampleRate;
    }
  }
  const actual = openmpt._openmpt_module_read_float_stereo(modulePtr, sampleRate, CHUNK_FRAMES, leftBufferPtr, rightBufferPtr);

  if (actual === 0) {
    isPlaying = false;
    directPort.postMessage({ type: 'eos' });
    return;
  }

  renderedFrames += actual;
  const heapF32 = openmpt.HEAPF32;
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
  const num = Math.min(8, Math.max(1, count));
  for (let i = 0; i < num; i++) {
    if (!isPlaying || !modulePtr) break;
    renderAndSendChunk();
  }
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
    XMOpenMpt.ready().catch((err) => console.error('[dspworker] OpenMPT prewarm failed:', err));
  } else if (data.action === 'load') {
    const loadId = (typeof data.loadId === 'number') ? data.loadId : 0;
    activeLoadId = loadId;
    needsRewind = false;
    freeModule();
    repeatCount = (typeof data.repeatCount === 'number') ? data.repeatCount : -1;
    XMOpenMpt.ready().then((mod) => {
      if (loadId !== activeLoadId) return;
      openmpt = mod;
      const created = XMOpenMpt.createModule(mod, data.buffer, repeatCount);
      modulePtr = created.modulePtr;
      moduleDuration = (created.meta && typeof created.meta.duration === 'number') ? created.meta.duration : 0;
      renderedFrames = 0;
      self.postMessage({ type: 'metadata', loadId: loadId, meta: created.meta });
    }).catch((err) => {
      if (loadId !== activeLoadId) return;
      console.error('[dspworker] Exception during module load:', err);
      self.postMessage({ type: 'error', loadId: loadId, message: err.message });
    });
  } else if (data.action === 'play') {
    if (!modulePtr || !openmpt) {
      self.postMessage({ type: 'error', loadId: 0, message: 'Cannot play: No tracker module is loaded.' });
      return;
    }
    if (needsRewind) {
      openmpt._openmpt_module_set_position_seconds(modulePtr, 0);
      renderedFrames = 0;
      needsRewind = false;
    }
    isPlaying = true;
    renderBatch(4);
  } else if (data.action === 'pause') {
    isPlaying = false;
  } else if (data.action === 'seek') {
    if (modulePtr && openmpt && typeof data.seconds === 'number') {
      const targetSec = Math.max(0, data.seconds);
      needsRewind = false;
      openmpt._openmpt_module_set_position_seconds(modulePtr, targetSec);
      renderedFrames = Math.round(targetSec * sampleRate);
      if (directPort) directPort.postMessage({ type: 'flush', position: targetSec });
      if (isPlaying) renderBatch(4);
    }
  } else if (data.action === 'repeat') {
    repeatCount = data.repeatCount;
    if (modulePtr && openmpt) openmpt._openmpt_module_set_repeat_count(modulePtr, repeatCount);
  } else if (data.action === 'stop') {
    isPlaying = false;
    renderedFrames = 0;
    needsRewind = Boolean(modulePtr);
    if (directPort) directPort.postMessage({ type: 'flush', position: 0 });
  } else if (data.action === 'unload') {
    activeLoadId++;
    needsRewind = false;
    freeModule();
    if (directPort) directPort.postMessage({ type: 'flush', position: 0 });
  }
};