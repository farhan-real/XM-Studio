/**
 * js/engine/workers/worklet.js - High-performance jitter-buffered AudioWorkletProcessor.
 * Runs directly on the browser's native audio rendering thread.
 */
class XMAudioWorkletProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ringCap = 32;
    this.leftRing = new Array(32);
    this.rightRing = new Array(32);
    this.posRing = new Float64Array(32);
    this.ringHead = 0;
    this.ringTail = 0;
    this.ringCount = 0;
    this.readOffset = 0;
    this.isPaused = false;
    this.isEos = false;
    this.directPort = null;
    this.currentPosition = 0;
    this.processTick = 0;
    this.pendingChunks = 0;
    this.underrunTicks = 0;

    this.port.onmessage = (e) => {
      const data = e.data;
      if (!data) return;
      if (data.type === 'init-port') {
        this.initDirectPort(data.port);
      } else if (data.type === 'pause') {
        this.isPaused = true;
      } else if (data.type === 'resume') {
        this.isPaused = false;
      } else if (data.type === 'seek') {
        this.currentPosition = typeof data.position === 'number' ? data.position : 0;
      } else if (data.type === 'flush') {
        this.flush();
        if (typeof data.position === 'number') {
          this.currentPosition = data.position;
        }
      }
    };
  }

  enqueue(left, right, pos) {
    if (this.ringCount === this.ringCap) {
      const newCap = this.ringCap * 2;
      const nL = new Array(newCap);
      const nR = new Array(newCap);
      const nP = new Float64Array(newCap);
      for (let i = 0; i < this.ringCount; i++) {
        const idx = (this.ringHead + i) % this.ringCap;
        nL[i] = this.leftRing[idx];
        nR[i] = this.rightRing[idx];
        nP[i] = this.posRing[idx];
      }
      this.leftRing = nL;
      this.rightRing = nR;
      this.posRing = nP;
      this.ringCap = newCap;
      this.ringHead = 0;
      this.ringTail = this.ringCount;
    }
    this.leftRing[this.ringTail] = left;
    this.rightRing[this.ringTail] = right;
    this.posRing[this.ringTail] = pos;
    this.ringTail = (this.ringTail + 1) % this.ringCap;
    this.ringCount++;
  }

  requestPull(count) {
    if (!this.directPort || this.isPaused || this.isEos) return;
    this.pendingChunks += count;
    this.directPort.postMessage({ type: 'pull', count });
  }

  initDirectPort(port) {
    this.directPort = port;
    this.directPort.onmessage = (e) => {
      const data = e.data;
      if (!data) return;
      if (data.type === 'chunk') {
        if (this.pendingChunks > 0) this.pendingChunks--;
        this.underrunTicks = 0;
        this.enqueue(new Float32Array(data.left), new Float32Array(data.right), typeof data.pos === 'number' ? data.pos : 0);
      } else if (data.type === 'eos') {
        this.isEos = true;
        this.pendingChunks = 0;
      } else if (data.type === 'flush') {
        this.flush();
        if (typeof data.position === 'number') {
          this.currentPosition = data.position;
        }
      }
    };
  }

  flush() {
    this.leftRing.fill(undefined);
    this.rightRing.fill(undefined);
    this.ringHead = 0;
    this.ringTail = 0;
    this.ringCount = 0;
    this.readOffset = 0;
    this.isEos = false;
    this.pendingChunks = 0;
    this.underrunTicks = 0;
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output[1] || null;
    const isMono = !outR;
    const framesNeeded = outL.length;

    if (this.isPaused || this.ringCount === 0) {
      outL.fill(0);
      if (outR) outR.fill(0);
      if (this.isEos && this.ringCount === 0 && !this.isPaused) {
        this.isEos = false;
        this.port.postMessage({ type: 'ended' });
      } else if (!this.isPaused && this.directPort) {
        if (this.pendingChunks === 0 || ++this.underrunTicks > 32) {
          this.pendingChunks = 0;
          this.underrunTicks = 0;
          this.requestPull(8);
        }
      }
      return true;
    }

    const chunkPos = this.posRing[this.ringHead];
    const sr = (typeof sampleRate === 'number' && sampleRate > 0) ? sampleRate : 48000;
    this.currentPosition = chunkPos + (this.readOffset / sr);

    let framesWritten = 0;
    while (framesWritten < framesNeeded && this.ringCount > 0) {
      const curL = this.leftRing[this.ringHead];
      const curR = this.rightRing[this.ringHead];
      const available = curL.length - this.readOffset;
      const toCopy = Math.min(available, framesNeeded - framesWritten);

      if (isMono) {
        for (let i = 0; i < toCopy; i++) {
          outL[framesWritten + i] = 0.5 * (curL[this.readOffset + i] + curR[this.readOffset + i]);
        }
      } else {
        const endOffset = this.readOffset + toCopy;
        outL.set(curL.subarray(this.readOffset, endOffset), framesWritten);
        outR.set(curR.subarray(this.readOffset, endOffset), framesWritten);
      }

      this.readOffset += toCopy;
      framesWritten += toCopy;

      if (this.readOffset >= curL.length) {
        this.leftRing[this.ringHead] = undefined;
        this.rightRing[this.ringHead] = undefined;
        this.ringHead = (this.ringHead + 1) % this.ringCap;
        this.ringCount--;
        this.readOffset = 0;
      }
    }

    if (this.ringCount + this.pendingChunks < 8 && !this.isPaused && !this.isEos) {
      this.requestPull(this.ringCount < 4 ? 4 : 2);
    }

    if (framesWritten < framesNeeded) {
      outL.subarray(framesWritten).fill(0);
      if (outR) outR.subarray(framesWritten).fill(0);
    }

    this.processTick = (this.processTick + 1) || 1;
    if (this.processTick % 8 === 0) {
      this.port.postMessage({ type: 'position', position: this.currentPosition });
    }

    return true;
  }
}

registerProcessor('xm-audio-worklet', XMAudioWorkletProcessor);