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
    this.wHistLen = 8192;
    this.wHist = new Float32Array(8192);
    this.wHistWrite = 0;
    this.wHistFilled = 0;
    this.cap = null;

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
      } else if (data.type === 'start-capture') {
        this.cap = { state: 1, wait: 0, firstSig: -1, hist: null, n: null, w: null, idx: 0 };
      } else if (data.type === 'cancel-capture') {
        this.cap = null;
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
    this.wHistWrite = 0;
    this.wHistFilled = 0;
    if (this.cap) {
      this.cap = null;
      this.port.postMessage({ type: 'capture-aborted' });
    }
  }

  emitCaptureComplete(sr) {
    const cap = this.cap;
    const futMax = 12288;
    const futTemp = new Float32Array(futMax);
    let futCount = 0, rIdx = this.ringHead, rOff = this.readOffset;
    for (let c = 0; c < this.ringCount && futCount < futMax; c++) {
      const cL = this.leftRing[rIdx], cR = this.rightRing[rIdx];
      const take = Math.min(cL.length - rOff, futMax - futCount);
      for (let i = 0; i < take; i++) futTemp[futCount + i] = 0.5 * (cL[rOff + i] + cR[rOff + i]);
      futCount += take;
      rIdx = (rIdx + 1) % this.ringCap;
      rOff = 0;
    }
    const histLen = cap.hist.length;
    const wAll = new Float32Array(histLen + 4096 + futCount);
    wAll.set(cap.hist, 0);
    wAll.set(cap.w, histLen);
    if (futCount > 0) wAll.set(futTemp.subarray(0, futCount), histLen + 4096);
    const nBuf = cap.n;
    const firstSignalTime = cap.firstSig;
    this.cap = null;
    this.port.postMessage({
      type: 'capture-complete',
      nBuf: nBuf.buffer,
      wBuf: wAll.buffer,
      histLen,
      firstSignalTime,
      sampleRate: sr
    }, [nBuf.buffer, wAll.buffer]);
  }

  processCapture(inputs, outL, outR, framesNeeded, sr) {
    const cap = this.cap;
    if (cap) {
      const in0 = inputs[0];
      const inL = (in0 && in0.length > 0) ? in0[0] : null;
      const inR = (in0 && in0.length > 1) ? in0[1] : inL;
      if (cap.state === 1) {
        let hasSig = false;
        if (inL) {
          for (let i = 0; i < inL.length; i++) {
            if (inL[i] > 1e-4 || inL[i] < -1e-4) { hasSig = true; break; }
          }
        }
        if (hasSig && cap.firstSig < 0) cap.firstSig = currentTime;
        cap.wait += framesNeeded;
        if (hasSig || cap.wait >= 12000) {
          const hCount = this.wHistFilled;
          const histCopy = new Float32Array(hCount);
          if (hCount > 0) {
            const startIdx = (this.wHistWrite - hCount + this.wHistLen) % this.wHistLen;
            const firstPart = Math.min(hCount, this.wHistLen - startIdx);
            histCopy.set(this.wHist.subarray(startIdx, startIdx + firstPart), 0);
            if (firstPart < hCount) histCopy.set(this.wHist.subarray(0, hCount - firstPart), firstPart);
          }
          cap.hist = histCopy;
          cap.n = new Float32Array(4096);
          cap.w = new Float32Array(4096);
          if (cap.firstSig < 0) cap.firstSig = currentTime;
          cap.state = 2;
        }
      }
      if (cap.state === 2) {
        const take = Math.min(framesNeeded, 4096 - cap.idx);
        for (let i = 0; i < take; i++) {
          cap.w[cap.idx + i] = outR ? 0.5 * (outL[i] + outR[i]) : outL[i];
          cap.n[cap.idx + i] = (inL && i < inL.length) ? (inR ? 0.5 * (inL[i] + inR[i]) : inL[i]) : 0;
        }
        cap.idx += take;
        if (cap.idx >= 4096) this.emitCaptureComplete(sr);
      }
    }
    for (let i = 0; i < framesNeeded; i++) {
      this.wHist[this.wHistWrite] = outR ? 0.5 * (outL[i] + outR[i]) : outL[i];
      this.wHistWrite = (this.wHistWrite + 1) % this.wHistLen;
    }
    this.wHistFilled = Math.min(this.wHistLen, this.wHistFilled + framesNeeded);
  }

  process(inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output[1] || null;
    const isMono = !outR;
    const framesNeeded = outL.length;

    if (this.isPaused || this.ringCount === 0) {
      if (this.cap && this.cap.state === 2) {
        this.cap = null;
        this.port.postMessage({ type: 'capture-aborted' });
      }
      outL.fill(0);
      if (outR) outR.fill(0);
      if (this.isEos && this.ringCount === 0 && !this.isPaused) {
        this.isEos = false;
        this.port.postMessage({ type: 'ended' });
      } else if (!this.isPaused && this.directPort) {
        if (this.pendingChunks === 0 || ++this.underrunTicks > 120) {
          this.pendingChunks = 0;
          this.underrunTicks = 0;
          this.requestPull(4);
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

    if (this.ringCount + this.pendingChunks < 10 && !this.isPaused && !this.isEos) {
      this.requestPull(this.ringCount < 6 ? 4 : 2);
    }

    if (framesWritten < framesNeeded) {
      outL.subarray(framesWritten).fill(0);
      if (outR) outR.subarray(framesWritten).fill(0);
    }

    this.processCapture(inputs, outL, outR, framesNeeded, sr);

    this.processTick = (this.processTick + 1) || 1;
    if (this.processTick % 4 === 0) {
      this.port.postMessage({ type: 'position', position: this.currentPosition, contextTime: currentTime });
    }

    return true;
  }
}

registerProcessor('xm-audio-worklet', XMAudioWorkletProcessor);