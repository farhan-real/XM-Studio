/**
 * js/engine/background.js - Mobile background audio keep-alive and Chrome MediaSession coordinator.
 */
(function(window) {
  let activeCarrierUrl = null;
  let cachedCarrierBlob = null;
  let cachedPngUrl = null;
  let isActive = false;
  let pendingReadyHandler = null;

  function clearPendingReady(audioEl) {
    if (pendingReadyHandler && audioEl) {
      audioEl.removeEventListener('loadedmetadata', pendingReadyHandler);
      pendingReadyHandler = null;
    }
  }

  function getCarrierBlob(durationSec) {
    const dur = Math.max(5, Math.min(10, Math.ceil(durationSec || 10)));
    if (cachedCarrierBlob && cachedCarrierBlob._dur >= dur) return cachedCarrierBlob;

    const sampleRate = 8000;
    const numSamples = dur * sampleRate;
    const dataBytes = numSamples * 2;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);

    function writeStr(offset, str) {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    }

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataBytes, true);

    // Sub-audible ~-76 dBFS dither keeps Chromium's AudioStreamMonitor marking the carrier audible
    // so Android retains Chrome's MediaSession foreground service during live DSP playback.
    const pcm = new Int16Array(buffer, 44, numSamples);
    for (let i = 0; i < numSamples; i++) {
      pcm[i] = (i & 1) ? 5 : -5;
    }

    cachedCarrierBlob = new Blob([buffer], { type: 'audio/wav' });
    cachedCarrierBlob._dur = dur;
    return cachedCarrierBlob;
  }

  function getAudioElement() {
    return document.getElementById('nativeAudio');
  }

  function getIconPngUrl() {
    if (cachedPngUrl) return cachedPngUrl;
    try {
      const c = document.createElement('canvas');
      c.width = 192;
      c.height = 192;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#080b09';
      ctx.fillRect(0, 0, 192, 192);
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(96, 96, 60, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.moveTo(82, 68);
      ctx.lineTo(130, 96);
      ctx.lineTo(82, 124);
      ctx.closePath();
      ctx.fill();
      cachedPngUrl = c.toDataURL('image/png');
      return cachedPngUrl;
    } catch (e) {
      return null;
    }
  }

  function mountCarrier(durationSec, positionSec, shouldPlay) {
    const audioEl = getAudioElement();
    if (!audioEl) return;
    clearPendingReady(audioEl);

    if (!activeCarrierUrl) {
      const blob = getCarrierBlob(durationSec || 10);
      activeCarrierUrl = URL.createObjectURL(blob);
    }

    if (audioEl.src !== activeCarrierUrl) {
      audioEl.src = activeCarrierUrl;
      audioEl.loop = true;
    }

    const startCarrierPlayback = () => {
      if (!shouldPlay || !audioEl.paused || audioEl.src !== activeCarrierUrl) return;
      audioEl.play().then(() => {
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
        updatePositionState();
      }).catch(() => {});
    };

    const onReady = () => {
      pendingReadyHandler = null;
      if (audioEl.src !== activeCarrierUrl) return;
      if (positionSec > 0 && isFinite(positionSec)) {
        try { audioEl.currentTime = Math.min(positionSec, audioEl.duration || positionSec); } catch (e) {}
      }
      startCarrierPlayback();
    };

    if (audioEl.readyState >= 1) onReady();
    else {
      pendingReadyHandler = onReady;
      audioEl.addEventListener('loadedmetadata', onReady, { once: true });
    }
  }

  function isCarrierActive() {
    const audioEl = getAudioElement();
    return Boolean(audioEl && activeCarrierUrl && audioEl.src === activeCarrierUrl);
  }

  function releaseCarrier() {
    const audioEl = getAudioElement();
    clearPendingReady(audioEl);
    if (audioEl && activeCarrierUrl && audioEl.src === activeCarrierUrl) {
      audioEl.pause();
    }
  }

  function clearMetadata() {
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = 'none';
      } catch (e) {}
    }
  }

  function unlock() {
    const audioEl = getAudioElement();
    const isUsingNative = window.XMAudio ? window.XMAudio.isUsingPureNative : false;
    if (isActive && audioEl && audioEl.paused && audioEl.src && (isUsingNative || isCarrierActive())) {
      audioEl.play().catch(() => {});
    }
    if (!isUsingNative && window.XMAudio && window.XMAudio.player) {
      window.XMAudio.player.unlock();
    }
  }

  function setPlaybackState(playing) {
    isActive = Boolean(playing);
    const audioEl = getAudioElement();
    const isUsingNative = window.XMAudio ? window.XMAudio.isUsingPureNative : false;

    if (isActive) {
      if (audioEl && audioEl.paused && audioEl.src && (isUsingNative || isCarrierActive())) {
        audioEl.play().catch(() => {});
      }
      if (!isUsingNative && window.XMAudio && window.XMAudio.player) {
        window.XMAudio.player.unlock();
      }
    } else if (audioEl && !audioEl.paused && (isUsingNative || isCarrierActive())) {
      audioEl.pause();
    }

    if ('mediaSession' in navigator) {
      try { navigator.mediaSession.playbackState = isActive ? 'playing' : 'paused'; } catch (e) {}
    }
    updatePositionState();
  }

  function updateMetadata(title, artist) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    try {
      const iconSvg = new URL('icon.svg', window.location.href).href;
      const pngUrl = getIconPngUrl();
      const artwork = [];
      if (pngUrl) {
        artwork.push({ src: pngUrl, sizes: '192x192', type: 'image/png' });
        artwork.push({ src: pngUrl, sizes: '512x512', type: 'image/png' });
      }
      artwork.push({ src: iconSvg, sizes: '512x512', type: 'image/svg+xml' });

      navigator.mediaSession.metadata = new MediaMetadata({
        title: title || 'Untitled Track',
        artist: artist || 'XM-Studio',
        album: 'XM-Studio DSP Workstation',
        artwork: artwork
      });
    } catch (e) {}
  }

  function updatePositionState() {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState || !window.XMAudio) return;
    try {
      const dur = window.XMAudio.getDuration();
      const pos = window.XMAudio.getPosition();
      if (dur > 0 && isFinite(dur)) {
        navigator.mediaSession.setPositionState({
          duration: dur,
          playbackRate: 1.0,
          position: Math.max(0, Math.min(dur, Number(pos) || 0))
        });
      }
    } catch (e) {}
  }

  function bindMediaSessionHandlers() {
    if (!('mediaSession' in navigator)) return;
    const actions = [
      ['play', () => { if (window.XMAudio) window.XMAudio.setPaused(false); }],
      ['pause', () => { if (window.XMAudio) window.XMAudio.setPaused(true); }],
      ['previoustrack', () => { if (window.XMAudio) window.XMAudio.playPrevTrack(); }],
      ['nexttrack', () => { if (window.XMAudio) window.XMAudio.playNextTrack(true); }],
      ['stop', () => { if (window.XMAudio) window.XMAudio.stopPlayback(); }],
      ['seekto', (d) => {
        if (window.XMAudio && d && typeof d.seekTime === 'number') {
          window.XMAudio.seekTo(d.seekTime);
          updatePositionState();
        }
      }],
      ['seekbackward', (d) => {
        if (window.XMAudio) {
          window.XMAudio.seekTo(Math.max(0, window.XMAudio.getPosition() - ((d && d.seekOffset) || 10)));
          updatePositionState();
        }
      }],
      ['seekforward', (d) => {
        if (window.XMAudio) {
          const dur = window.XMAudio.getDuration();
          window.XMAudio.seekTo(Math.min(dur || 0, window.XMAudio.getPosition() + ((d && d.seekOffset) || 10)));
          updatePositionState();
        }
      }]
    ];

    for (let i = 0; i < actions.length; i++) {
      try { navigator.mediaSession.setActionHandler(actions[i][0], actions[i][1]); } catch (e) {}
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (window.XMAudio && window.XMAudio.onBackground) window.XMAudio.onBackground();
      if (window.AudioCompiler && window.AudioCompiler.releaseIdleWorker) window.AudioCompiler.releaseIdleWorker();
      if (window.XMCache && window.XMCache.trimRam) {
        const cur = window.XMAudio && window.XMAudio.currentTrackItem ? window.XMAudio.currentTrackItem.id : null;
        window.XMCache.trimRam(cur);
      }
    } else {
      if (window.XMAudio && window.XMAudio.isPlaying()) unlock();
      if (window.XMApp && window.XMApp.onForegroundResume) {
        window.XMApp.onForegroundResume();
      }
    }
  });

  bindMediaSessionHandlers();

  window.XMBackground = {
    unlock,
    mountCarrier,
    releaseCarrier,
    isCarrierActive,
    clearMetadata,
    setPlaybackState,
    updateMetadata,
    updatePositionState
  };
})(window);