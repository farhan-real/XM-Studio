/**
 * js/engine/dsp/handoff.js - Sample-accurate closed-loop PCM cross-correlation handoff engine.
 */
(function(window) {
  let nativeAudioSource = null;
  let nativeDelayNode = null;
  let nativeGainNode = null;
  let isTappedToWorklet = false;
  let isPending = false;
  let activeHandoffId = 0;
  let activeNativeDelay = 0;
  let activeTimer = null;
  let activeAudioListeners = [];

  function ensureGraph(player, audioEl) {
    if (!player || !player.context || !audioEl) {
      throw new Error('XMHandoff: AudioContext or audio element missing.');
    }
    if (audioEl.crossOrigin !== 'anonymous') audioEl.crossOrigin = 'anonymous';
    audioEl.volume = 1.0;
    if (!nativeAudioSource) {
      nativeAudioSource = player.context.createMediaElementSource(audioEl);
      nativeDelayNode = player.context.createDelay(1.0);
      nativeGainNode = player.context.createGain();
      nativeAudioSource.connect(nativeDelayNode);
      nativeDelayNode.connect(nativeGainNode);
      nativeGainNode.connect(player.gainNode);
    }
  }

  function disconnectTap(player) {
    if (isTappedToWorklet && nativeAudioSource && player && player.workletNode) {
      try { nativeAudioSource.disconnect(player.workletNode); } catch (e) {}
    }
    isTappedToWorklet = false;
  }

  function clearAsync(audioEl, player) {
    if (activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    for (let i = 0; i < activeAudioListeners.length; i++) {
      const [ev, fn] = activeAudioListeners[i];
      audioEl.removeEventListener(ev, fn);
    }
    activeAudioListeners = [];
    if (player) {
      player.on('onCapture', null);
      if (player.workletNode) player.workletNode.port.postMessage({ type: 'cancel-capture' });
    }
    disconnectTap(player);
  }

  function addAudioOnce(audioEl, eventName, handler) {
    const wrapped = (e) => {
      activeAudioListeners = activeAudioListeners.filter((item) => item[1] !== wrapped);
      handler(e);
    };
    activeAudioListeners.push([eventName, wrapped]);
    audioEl.addEventListener(eventName, wrapped, { once: true });
  }

  function safeSeek(audioEl, sec) {
    if (audioEl.seekable && audioEl.seekable.length > 0) {
      audioEl.currentTime = Math.max(0, Math.min(sec, audioEl.seekable.end(audioEl.seekable.length - 1)));
    } else if (isFinite(audioEl.duration) && audioEl.duration > 0) {
      audioEl.currentTime = Math.max(0, Math.min(sec, audioEl.duration));
    } else {
      audioEl.currentTime = Math.max(0, sec);
    }
  }

  function findSampleLag(nBuf, wBuf, histLen) {
    const nLen = nBuf.length;
    const wLen = wBuf.length;
    if (wLen < nLen) return { confident: false, silent: false, lagSamples: 0, corr: 0 };

    let sumN = 0;
    for (let i = 0; i < nLen; i++) sumN += nBuf[i];
    const meanN = sumN / nLen;
    let energyN = 0;
    for (let i = 0; i < nLen; i++) {
      const d = nBuf[i] - meanN;
      energyN += d * d;
    }
    if (Math.sqrt(energyN / nLen) < 0.0015) {
      return { confident: false, silent: true, lagSamples: 0, corr: 0 };
    }

    const DS = 8;
    const nDsLen = (nLen / DS) | 0;
    const wDsLen = (wLen / DS) | 0;
    const nDs = new Float32Array(nDsLen);
    const wDs = new Float32Array(wDsLen);

    let nDsSum = 0;
    for (let i = 0; i < nDsLen; i++) {
      let s = 0;
      const base = i * DS;
      for (let k = 0; k < DS; k++) s += nBuf[base + k];
      const v = s / DS;
      nDs[i] = v;
      nDsSum += v;
    }
    const meanNDs = nDsSum / nDsLen;
    let energyNDs = 0;
    for (let i = 0; i < nDsLen; i++) {
      nDs[i] -= meanNDs;
      energyNDs += nDs[i] * nDs[i];
    }
    if (energyNDs < 1e-9) return { confident: false, silent: true, lagSamples: 0, corr: 0 };

    for (let i = 0; i < wDsLen; i++) {
      let s = 0;
      const base = i * DS;
      for (let k = 0; k < DS; k++) s += wBuf[base + k];
      wDs[i] = s / DS;
    }

    const maxDsLag = wDsLen - nDsLen;
    const coarseCorrs = new Float32Array(maxDsLag + 1);
    for (let j = 0; j <= maxDsLag; j++) {
      let dot = 0, sumW = 0, sumW2 = 0;
      for (let k = 0; k < nDsLen; k++) {
        const w = wDs[j + k];
        dot += nDs[k] * w;
        sumW += w;
        sumW2 += w * w;
      }
      const varW = sumW2 - (sumW * sumW) / nDsLen;
      coarseCorrs[j] = varW > 1e-9 ? dot / Math.sqrt(energyNDs * varW) : 0;
    }

    const peaks = [];
    for (let p = 0; p < 3; p++) {
      let bestJ = -1, bestVal = -2;
      for (let j = 0; j <= maxDsLag; j++) {
        let tooClose = false;
        for (let q = 0; q < peaks.length; q++) {
          if (Math.abs(j - peaks[q]) < 8) { tooClose = true; break; }
        }
        if (!tooClose && coarseCorrs[j] > bestVal) {
          bestVal = coarseCorrs[j];
          bestJ = j;
        }
      }
      if (bestJ >= 0) peaks.push(bestJ);
    }

    const nZero = new Float32Array(nLen);
    for (let i = 0; i < nLen; i++) nZero[i] = nBuf[i] - meanN;

    let bestIdx = histLen, bestCorr = -2;
    const maxLag = wLen - nLen;
    for (let p = 0; p < peaks.length; p++) {
      const center = peaks[p] * DS;
      const lo = Math.max(0, center - 16);
      const hi = Math.min(maxLag, center + 16);
      for (let lag = lo; lag <= hi; lag++) {
        let dot = 0, sumW = 0, sumW2 = 0;
        for (let k = 0; k < nLen; k++) {
          const w = wBuf[lag + k];
          dot += nZero[k] * w;
          sumW += w;
          sumW2 += w * w;
        }
        const varW = sumW2 - (sumW * sumW) / nLen;
        const c = varW > 1e-9 ? dot / Math.sqrt(energyN * varW) : 0;
        if (c > bestCorr) {
          bestCorr = c;
          bestIdx = lag;
        }
      }
    }

    return { confident: bestCorr >= 0.70, silent: false, lagSamples: bestIdx - histLen, corr: bestCorr };
  }

  function resetDelay(player) {
    activeNativeDelay = 0;
    if (nativeDelayNode && player && player.context) {
      nativeDelayNode.delayTime.setValueAtTime(0, player.context.currentTime);
    }
  }

  function prepareDirect(player, audioEl) {
    ensureGraph(player, audioEl);
    resetDelay(player);
    const now = player.context.currentTime;
    nativeGainNode.gain.cancelScheduledValues(now);
    nativeGainNode.gain.setValueAtTime(1.0, now);
  }

  function cancel(player, audioEl) {
    activeHandoffId++;
    if (isPending && player && player.workletGain && player.context) {
      const now = player.context.currentTime;
      player.workletGain.gain.cancelScheduledValues(now);
      player.workletGain.gain.setValueAtTime(1.0, now);
    }
    isPending = false;
    if (audioEl) clearAsync(audioEl, player);
  }

  function start(opts) {
    const { player, audioEl, objectUrl, format, duration, isPlaying, curPos, isLooping, onComplete } = opts;
    cancel(player, audioEl);
    ensureGraph(player, audioEl);

    const hid = ++activeHandoffId;
    const ctx = player.context;
    const isMp3 = format.toLowerCase() === 'mp3';

    if (!isPlaying) {
      prepareDirect(player, audioEl);
      audioEl.pause();
      audioEl.src = objectUrl;
      audioEl.loop = isLooping;
      audioEl.load();
      safeSeek(audioEl, curPos);
      player.stop();
      onComplete();
      return;
    }

    if (duration - curPos < 0.75 && !isLooping) return;

    isPending = true;
    resetDelay(player);
    nativeGainNode.gain.cancelScheduledValues(ctx.currentTime);
    nativeGainNode.gain.setValueAtTime(0.0, ctx.currentTime);
    audioEl.pause();
    audioEl.src = objectUrl;
    audioEl.loop = isLooping;
    audioEl.load();

    function scheduleCrossfade(delaySec, minFadeStart) {
      if (hid !== activeHandoffId) return;
      const clampedDelay = Math.max(0, Math.min(0.85, delaySec));
      const now = ctx.currentTime;
      const fadeStart = Math.max(now + 0.008, minFadeStart);
      const fadeEnd = fadeStart + 0.015;

      nativeDelayNode.delayTime.setValueAtTime(clampedDelay, now);
      if (player.workletGain) {
        player.workletGain.gain.cancelScheduledValues(now);
        player.workletGain.gain.setValueAtTime(1.0, fadeStart);
        player.workletGain.gain.linearRampToValueAtTime(0.0, fadeEnd);
      }
      nativeGainNode.gain.cancelScheduledValues(now);
      nativeGainNode.gain.setValueAtTime(0.0, fadeStart);
      nativeGainNode.gain.linearRampToValueAtTime(1.0, fadeEnd);

      const waitMs = Math.max(10, Math.ceil((fadeEnd - now) * 1000) + 15);
      activeTimer = setTimeout(() => {
        if (hid !== activeHandoffId) return;
        isPending = false;
        activeNativeDelay = clampedDelay;
        clearAsync(audioEl, player);
        player.stop();
        onComplete();
      }, waitMs);
    }

    function attemptAlign(attempt, leadSec) {
      if (hid !== activeHandoffId) return;
      const nowPos = player.getPosition();
      const targetPos = nowPos + leadSec + 0.100;
      if (duration - targetPos < 0.35 && !isLooping) {
        cancel(player, audioEl);
        return;
      }

      safeSeek(audioEl, targetPos);
      addAudioOnce(audioEl, 'seeked', () => {
        if (hid !== activeHandoffId) return;
        const rem = targetPos - player.getPosition();
        const waitMs = Math.max(0, (rem - leadSec) * 1000);
        activeTimer = setTimeout(() => {
          if (hid !== activeHandoffId) return;
          if (!isTappedToWorklet && player.workletNode) {
            nativeAudioSource.connect(player.workletNode);
            isTappedToWorklet = true;
          }
          addAudioOnce(audioEl, 'playing', () => {
            if (hid !== activeHandoffId || !player.workletNode) return;
            player.on('onCapture', (msg) => {
              if (hid !== activeHandoffId) return;
              if (msg.type === 'capture-aborted') {
                activeTimer = setTimeout(() => {
                  if (hid === activeHandoffId && player.workletNode) {
                    player.workletNode.port.postMessage({ type: 'start-capture' });
                  }
                }, 60);
                return;
              }
              if (msg.type !== 'capture-complete') return;
              player.on('onCapture', null);
              const res = findSampleLag(new Float32Array(msg.nBuf), new Float32Array(msg.wBuf), msg.histLen);
              if (res.confident && res.lagSamples >= 0) {
                const lagSec = res.lagSamples / msg.sampleRate;
                if (lagSec <= 0.85) {
                  scheduleCrossfade(lagSec, msg.firstSignalTime + lagSec + 0.015);
                  return;
                }
              }
              if (res.confident && res.lagSamples < 0 && attempt < 3) {
                disconnectTap(player);
                audioEl.pause();
                const extra = (-res.lagSamples / msg.sampleRate) + 0.140;
                attemptAlign(attempt + 1, Math.min(0.45, leadSec + extra));
                return;
              }
              const clockLag = (audioEl.currentTime - (isMp3 ? 0.023 : 0)) - player.getPosition();
              if (clockLag < -0.020 && attempt < 3) {
                disconnectTap(player);
                audioEl.pause();
                attemptAlign(attempt + 1, Math.min(0.45, leadSec - clockLag + 0.140));
                return;
              }
              const safeLag = Math.max(0, Math.min(0.85, clockLag));
              scheduleCrossfade(safeLag, msg.firstSignalTime + safeLag + 0.015);
            });
            player.workletNode.port.postMessage({ type: 'start-capture' });
          });
          audioEl.play().catch((err) => {
            if (hid !== activeHandoffId || (err && err.name === 'AbortError')) return;
            console.error('[XMHandoff] Native play error:', err);
            cancel(player, audioEl);
          });
        }, waitMs);
      });
    }

    if (audioEl.readyState >= 1) attemptAlign(1, 0.150);
    else addAudioOnce(audioEl, 'loadedmetadata', () => attemptAlign(1, 0.150));
  }

  window.XMHandoff = {
    start,
    cancel,
    prepareDirect,
    resetDelay,
    getActiveDelay: () => activeNativeDelay,
    get isPending() { return isPending; }
  };
})(window);