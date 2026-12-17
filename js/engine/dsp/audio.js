/**
 * js/engine/dsp/audio.js - Master playback coordinator with latency-aligned native handoff.
 */
(function(window) {
  const player = new ChiptuneJsPlayer();
  const audioEl = document.getElementById('nativeAudio');
  const handoffEl = document.getElementById('handoffAudio') || audioEl;
  const compiledCache = new Map();

  let activeMediaEl = audioEl;
  let currentRawBuffer = null, currentAudioBlob = null, currentAudioSrc = '';
  let activeObjectUrl = null, currentExt = '', isNativeStream = false;
  let activeTitle = 'No Module Loaded', activeArtist = '', activeDuration = 0;
  let activeEngine = 'NONE', activeChannels = '--';
  let currentTrackItem = null, currentLoadId = 0, compileStartTimer = null;
  let pendingNativeReady = null, isSwitchingMedia = false;

  function clearCompileTimer() {
    if (compileStartTimer) {
      clearTimeout(compileStartTimer);
      compileStartTimer = null;
    }
  }

  function clearPendingNativeReady() {
    if (pendingNativeReady) {
      audioEl.removeEventListener('loadedmetadata', pendingNativeReady);
      pendingNativeReady = null;
    }
  }

  function setVolume(vol) {
    const v = Math.max(0, Math.min(1, Number(vol)));
    audioEl.volume = v;
    if (handoffEl && handoffEl !== audioEl) handoffEl.volume = 1.0;
    player.setVolume(v);
  }

  function setLoop(loop) {
    const flag = Boolean(loop);
    if (!window.XMBackground || !window.XMBackground.isCarrierActive || !window.XMBackground.isCarrierActive()) {
      audioEl.loop = flag;
    }
    if (handoffEl && handoffEl !== audioEl) handoffEl.loop = flag;
  }

  function clearHandoffElement() {
    if (!handoffEl || handoffEl === audioEl) return;
    handoffEl.pause();
    if (handoffEl.getAttribute('src')) {
      handoffEl.removeAttribute('src');
      handoffEl.load();
    }
  }

  function unlockOnGesture() {
    if (player && player.unlock) player.unlock();
    document.removeEventListener('touchstart', unlockOnGesture);
    document.removeEventListener('click', unlockOnGesture);
  }
  document.addEventListener('touchstart', unlockOnGesture, { passive: true, once: true });
  document.addEventListener('click', unlockOnGesture, { passive: true, once: true });

  function revokeActiveObjectUrl() {
    if (activeObjectUrl) {
      URL.revokeObjectURL(activeObjectUrl);
      activeObjectUrl = null;
    }
  }

  function swapObjectUrl(nextUrl) {
    const prevUrl = activeObjectUrl;
    activeObjectUrl = nextUrl;
    if (prevUrl) URL.revokeObjectURL(prevUrl);
  }

  function prepareHandoffNative() {
    if (!window.XMHandoff) throw new Error('XMHandoff module is not loaded.');
    window.XMHandoff.prepareDirect(player, handoffEl);
  }

  function updateDocumentTitle(playing) {
    if (playing && activeTitle && activeTitle !== 'No Module Loaded') {
      document.title = `▶ ${activeTitle} - ${activeArtist}`;
    } else if (activeTitle && activeTitle !== 'No Module Loaded') {
      document.title = `${activeTitle} - ${activeArtist} | XM-Studio`;
    } else {
      document.title = 'XM-Studio';
    }
  }

  function getDuration() {
    if (isNativeStream) {
      const d = activeMediaEl.duration;
      return (d && !isNaN(d) && isFinite(d) && d > 0) ? d : (activeDuration > 0 ? activeDuration : 0);
    }
    const d = player.duration ? player.duration() : 0;
    return d > 0 ? d : (activeDuration > 0 ? activeDuration : 0);
  }

  function getPosition() {
    if (isNativeStream) {
      const ct = activeMediaEl.currentTime;
      const delay = (activeMediaEl === handoffEl && window.XMHandoff) ? window.XMHandoff.getActiveDelay() : 0;
      return (ct && !isNaN(ct) && isFinite(ct)) ? Math.max(0, ct - delay) : 0;
    }
    const p = player.getPosition ? player.getPosition() : 0;
    return (isFinite(p) && p >= 0) ? p : 0;
  }

  function isPlaying() {
    return isNativeStream ? !activeMediaEl.paused : Boolean(player.currentPlayingNode && !player.currentPlayingNode.paused);
  }

  function notifyPlayState(playing) {
    if (window.XMApp && window.XMApp.setPlayingState) window.XMApp.setPlayingState(playing);
    if (window.XMBackground && window.XMBackground.setPlaybackState) window.XMBackground.setPlaybackState(playing);
    updateDocumentTitle(playing);
  }

  function safeSeekAudio(element, time) {
    if (typeof time !== 'number' || !isFinite(time) || time < 0) throw new Error(`Invalid seek time: ${time}`);
    if (element.seekable && element.seekable.length > 0) {
      element.currentTime = Math.max(0, Math.min(time, element.seekable.end(element.seekable.length - 1)));
    } else if (isFinite(element.duration) && element.duration > 0) {
      element.currentTime = Math.min(time, element.duration);
    } else {
      element.currentTime = time;
    }
  }

  function playNativeElement(errorPrefix, expectedLoadId, targetEl) {
    const el = targetEl || activeMediaEl;
    if (el === handoffEl) player.unlock();
    else if (isNativeStream && player.suspend) player.suspend();
    el.play().then(() => {
      if (expectedLoadId !== undefined && expectedLoadId !== currentLoadId) return;
      if (el === audioEl && isNativeStream && player.suspend) player.suspend();
      notifyPlayState(true);
    }).catch((err) => {
      if (expectedLoadId !== undefined && expectedLoadId !== currentLoadId) return;
      if (err && err.name === 'AbortError') return;
      console.error('[XMAudio]', err);
      notifyPlayState(false);
      if (window.XMApp && window.XMApp.setStatus) window.XMApp.setStatus('error');
      alert(`${errorPrefix}: ${err.message}`);
    });
  }

  function setPaused(wantPaused) {
    if (wantPaused) {
      if (window.XMHandoff && window.XMHandoff.isPending) window.XMHandoff.cancel(player, handoffEl);
      isSwitchingMedia = true;
      audioEl.pause();
      if (handoffEl !== audioEl) handoffEl.pause();
      isSwitchingMedia = false;
      if (!isNativeStream && player.currentPlayingNode && !player.currentPlayingNode.paused) player.togglePause();
      if (player.suspend) player.suspend();
      notifyPlayState(false);
    } else if (isNativeStream) {
      if (activeMediaEl.ended || (activeMediaEl.duration > 0 && activeMediaEl.currentTime >= activeMediaEl.duration - 0.1)) {
        safeSeekAudio(activeMediaEl, 0);
      }
      playNativeElement('Audio Playback Error', currentLoadId, activeMediaEl);
    } else {
      player.unlock();
      if (!player.currentPlayingNode && !currentRawBuffer) {
        if (!currentAudioSrc && window.XMQueue && window.XMQueue.playNextTrack) {
          window.XMQueue.playNextTrack(true);
        }
        return;
      }
      if (!player.currentPlayingNode && currentRawBuffer) {
        player.play(currentRawBuffer);
      } else if (player.currentPlayingNode && player.currentPlayingNode.paused) {
        if (activeDuration > 0 && player.getPosition() >= activeDuration - 0.1) player.seek(0);
        player.togglePause();
      }
      notifyPlayState(true);
    }
  }

  function togglePlayPause() { setPaused(isPlaying()); }

  function stopPlayback() {
    clearPendingNativeReady();
    if (window.XMHandoff) window.XMHandoff.cancel(player, handoffEl);
    isSwitchingMedia = true;
    audioEl.pause();
    if (handoffEl !== audioEl) handoffEl.pause();
    isSwitchingMedia = false;
    if (isNativeStream) safeSeekAudio(activeMediaEl, 0);
    player.stop();
    if (player.suspend) player.suspend();
    notifyPlayState(false);
    if (window.XMVisualizer && window.XMVisualizer.clear) window.XMVisualizer.clear();
    if (window.XMApp && window.XMApp.onTrackEnded) window.XMApp.onTrackEnded();
  }

  function seekTo(targetSec) {
    const s = Math.max(0, Number(targetSec));
    if (window.XMHandoff && window.XMHandoff.isPending) {
      window.XMHandoff.cancel(player, handoffEl);
      if (currentAudioBlob && activeObjectUrl) {
        const seekLoadId = currentLoadId;
        clearPendingNativeReady();
        clearHandoffElement();
        if (window.XMBackground && window.XMBackground.releaseCarrier) window.XMBackground.releaseCarrier();
        activeMediaEl = audioEl;
        isNativeStream = true;
        player.stop();
        if (player.suspend) player.suspend();
        audioEl.src = activeObjectUrl;
        audioEl.loop = window.XMQueue ? window.XMQueue.isLooping : false;
        const finishSeek = () => {
          pendingNativeReady = null;
          if (seekLoadId !== currentLoadId) return;
          safeSeekAudio(audioEl, s);
          playNativeElement('Seek Playback Error', seekLoadId, audioEl);
          if (window.XMApp && window.XMApp.setPlaybackStatus) window.XMApp.setPlaybackStatus('loaded');
          if (window.XMBackground && window.XMBackground.updatePositionState) window.XMBackground.updatePositionState();
        };
        if (audioEl.readyState >= 1) finishSeek();
        else {
          pendingNativeReady = finishSeek;
          audioEl.addEventListener('loadedmetadata', finishSeek, { once: true });
        }
        return;
      }
    }
    if (isNativeStream) {
      if (activeMediaEl === handoffEl && window.XMHandoff) window.XMHandoff.resetDelay(player);
      safeSeekAudio(activeMediaEl, s);
    } else {
      player.seek(s);
    }
    if (window.XMBackground && window.XMBackground.updatePositionState) window.XMBackground.updatePositionState();
  }

  function handleUnsupported(title, ext, filename) {
    unload();
    const displayExt = ext ? ext.toUpperCase() : 'UNKNOWN';
    const err = new Error(`Format .${displayExt} is not supported by workstation.`);
    console.error('[XMAudio]', err);
    if (window.XMApp) {
      window.XMApp.updateTrackUI(`${title ? title : filename} (Unsupported)`, err.message, 'UNSUPPORTED', '--', false, 0);
    }
    alert(err.message);
  }

  function handleLoadError(title, filename, err) {
    unload();
    const msg = (err && err.message) ? err.message : 'Unable to load audio module.';
    console.error('[XMAudio] Track load error:', err);
    if (window.XMApp) {
      window.XMApp.updateTrackUI(`${title ? title : filename} (Load Error)`, msg, 'ERROR', '--', false, 0);
    }
    alert(`Track Load Error: ${msg}`);
  }

  function unload() {
    currentLoadId++;
    clearCompileTimer();
    clearPendingNativeReady();
    if (window.XMHandoff) window.XMHandoff.cancel(player, handoffEl);
    try {
      if (window.AudioCompiler && window.AudioCompiler.cancel) window.AudioCompiler.cancel();
      if (window.XMExport && window.XMExport.cancelExport) window.XMExport.cancelExport();
      player.unload ? player.unload() : player.stop();
      isSwitchingMedia = true;
      audioEl.pause();
      audioEl.removeAttribute('src');
      audioEl.load();
      clearHandoffElement();
      isSwitchingMedia = false;
      activeMediaEl = audioEl;
      if (window.XMHandoff) window.XMHandoff.resetDelay(player);
      if (player.workletGain && player.context) player.workletGain.gain.setValueAtTime(1.0, player.context.currentTime);
      if (player.suspend) player.suspend();
      if (window.XMBackground && window.XMBackground.releaseCarrier) window.XMBackground.releaseCarrier();
      if (window.XMBackground && window.XMBackground.clearMetadata) window.XMBackground.clearMetadata();
      if (window.XMVisualizer && window.XMVisualizer.clearVisualizerCache) window.XMVisualizer.clearVisualizerCache();
    } catch (err) {
      console.error('[XMAudio]', err);
    } finally {
      isSwitchingMedia = false;
      revokeActiveObjectUrl();
      isNativeStream = false;
      currentRawBuffer = null;
      currentAudioBlob = null;
      currentAudioSrc = '';
      currentTrackItem = null;
      currentExt = '';
      activeTitle = 'No Module Loaded';
      activeArtist = '';
      activeDuration = 0;
      activeEngine = 'NONE';
      activeChannels = '--';
      if (window.XMQueue && window.XMQueue.setQueue) window.XMQueue.setQueue(null, -1);
      notifyPlayState(false);
    }
  }

  function getCachedCompiled(trackId, format) {
    if (!trackId) throw new Error('getCachedCompiled: trackId is required.');
    if (!format) throw new Error('getCachedCompiled: format is required.');
    if (window.XMCache) {
      return window.XMCache.get(trackId, format);
    }
    return compiledCache.get(`${trackId}_${format.toLowerCase()}`);
  }

  function setCachedCompiled(trackId, format, blob, visData, visFps, duration, engine, channels) {
    if (!trackId) throw new Error('setCachedCompiled: trackId is required.');
    if (!format) throw new Error('setCachedCompiled: format is required.');
    if (!blob) throw new Error('setCachedCompiled: blob is required.');
    if (!engine) throw new Error('setCachedCompiled: engine is required.');
    if (!channels) throw new Error('setCachedCompiled: channels is required.');
    if (typeof duration !== 'number' || duration <= 0) throw new Error('setCachedCompiled: valid duration is required.');
    const fmt = format.toLowerCase();
    const qId = window.XMQueue && window.XMQueue.getQueueId ? window.XMQueue.getQueueId() : null;
    if (window.XMCache) {
      window.XMCache.set(trackId, fmt, blob, visData, visFps, duration, qId, engine, channels);
      return;
    }
    const key = `${trackId}_${fmt}`;
    compiledCache.delete(key);
    compiledCache.set(key, { blob, ext: fmt, visData, visFps, duration, playlistId: qId, engine, channels });
    while (compiledCache.size > 4) compiledCache.delete(compiledCache.keys().next().value);
  }

  function promoteToPureNative() {
    if (!isNativeStream || activeMediaEl === audioEl || handoffEl === audioEl) {
      if (!isPlaying() && !(window.XMHandoff && window.XMHandoff.isPending) && player.suspend) {
        player.suspend();
      }
      return;
    }
    const src = activeObjectUrl || currentAudioSrc;
    if (!src) return;
    const promoLoadId = currentLoadId;
    const wasPlaying = !handoffEl.paused;
    const isLooping = handoffEl.loop;

    clearPendingNativeReady();
    if (window.XMBackground && window.XMBackground.releaseCarrier) window.XMBackground.releaseCarrier();
    isSwitchingMedia = true;
    audioEl.src = src;
    audioEl.loop = isLooping;
    isSwitchingMedia = false;

    const finishPromote = () => {
      pendingNativeReady = null;
      if (promoLoadId !== currentLoadId || !isNativeStream || activeMediaEl !== handoffEl) return;
      const livePos = getPosition();
      if (livePos > 0) safeSeekAudio(audioEl, livePos);
      const finalize = () => {
        if (promoLoadId !== currentLoadId) return;
        isSwitchingMedia = true;
        clearHandoffElement();
        activeMediaEl = audioEl;
        isSwitchingMedia = false;
        if (window.XMHandoff) window.XMHandoff.resetDelay(player);
        if (player.suspend) player.suspend();
        if (window.XMBackground && window.XMBackground.updatePositionState) window.XMBackground.updatePositionState();
      };
      if (wasPlaying) {
        audioEl.play().then(finalize).catch((err) => {
          if (err && err.name === 'AbortError') return;
          console.error('[XMAudio] Background native promotion failed:', err);
        });
      } else {
        finalize();
      }
    };

    if (audioEl.readyState >= 1) finishPromote();
    else {
      pendingNativeReady = finishPromote;
      audioEl.addEventListener('loadedmetadata', finishPromote, { once: true });
    }
  }

  function finishCompiledUI(wasPlaying) {
    notifyPlayState(wasPlaying);
    if (window.XMApp) {
      if (window.XMApp.setPlaybackStatus) window.XMApp.setPlaybackStatus('loaded');
      if (window.XMApp.setCompileStatus) window.XMApp.setCompileStatus('ready');
      if (activeDuration > 0) window.XMApp.updateDuration(activeDuration);
      const trackNum = window.XMQueue ? window.XMQueue.getTrackNum() : 1;
      if (window.XMApp.updateTrackUI) window.XMApp.updateTrackUI(activeTitle, activeArtist, activeEngine, activeChannels, true, trackNum);
    }
    if (wasPlaying && window.XMBackground) {
      window.XMBackground.updateMetadata(activeTitle, activeArtist);
      window.XMBackground.updatePositionState();
    }
  }

  function handoffToCompiled(blob, format, targetTrackId, visData, visFps, duration, engine, channels) {
    if (!blob) throw new Error('Handoff error: Compiled blob is missing.');
    if (!format) throw new Error('Handoff error: Format parameter is missing.');
    if (!targetTrackId) throw new Error('Handoff error: Target track ID is missing.');
    if (typeof duration !== 'number' || duration <= 0) throw new Error(`Handoff error: Invalid duration: ${duration}`);
    if (!engine && (!activeEngine || activeEngine === 'NONE')) throw new Error('Handoff error: Engine string is missing.');
    if (!channels && (!activeChannels || activeChannels === '--')) throw new Error('Handoff error: Channel count missing.');

    const isTracker = !window.XMMeta.NATIVE_STREAM_EXTS.has(`.${currentExt}`);
    const resolvedEngine = isTracker
      ? window.XMMeta.getDetailedTrackerEngine(engine, activeEngine, currentExt)
      : window.XMMeta.resolveTrackerEngine(engine ? engine : activeEngine, currentExt);

    const resolvedChannels = (activeChannels && activeChannels !== '--') ? activeChannels : channels;
    setCachedCompiled(targetTrackId, format, blob, visData, visFps, duration, resolvedEngine, resolvedChannels);
    const currentId = currentTrackItem ? currentTrackItem.id : (currentAudioSrc ? currentAudioSrc : activeTitle);
    if (targetTrackId !== currentId) return;

    activeDuration = duration;
    activeEngine = resolvedEngine;
    activeChannels = resolvedChannels;
    currentAudioBlob = blob;
    if (visData && window.XMVisualizer && window.XMVisualizer.setVisualizerCache) window.XMVisualizer.setVisualizerCache(visData, visFps);

    const wasPlaying = isPlaying(), curPos = getPosition(), handoffLoadId = currentLoadId;
    const isLooping = window.XMQueue ? window.XMQueue.isLooping : false;
    const nextUrl = URL.createObjectURL(blob);

    // When paused or backgrounded/asleep, bypass Web Audio handoff and play directly on pure native <audio>.
    if (!wasPlaying || document.hidden || handoffEl === audioEl) {
      clearPendingNativeReady();
      if (window.XMHandoff) window.XMHandoff.cancel(player, handoffEl);
      if (window.XMBackground && window.XMBackground.releaseCarrier) window.XMBackground.releaseCarrier();
      clearHandoffElement();
      activeMediaEl = audioEl;
      isNativeStream = true;
      isSwitchingMedia = true;
      audioEl.src = nextUrl;
      swapObjectUrl(nextUrl);
      audioEl.loop = isLooping;
      isSwitchingMedia = false;

      const finishDirect = () => {
        pendingNativeReady = null;
        if (handoffLoadId !== currentLoadId) return;
        const seekPos = Math.max(curPos, player.getPosition ? player.getPosition() : curPos);
        if (seekPos > 0) safeSeekAudio(audioEl, seekPos);
        player.stop();
        if (player.suspend) player.suspend();
        if (wasPlaying) {
          playNativeElement('Handoff Playback Error', handoffLoadId, audioEl);
        }
        finishCompiledUI(wasPlaying);
      };
      if (audioEl.readyState >= 1) finishDirect();
      else {
        pendingNativeReady = finishDirect;
        audioEl.addEventListener('loadedmetadata', finishDirect, { once: true });
      }
      return;
    }

    swapObjectUrl(nextUrl);
    window.XMHandoff.start({
      player,
      audioEl: handoffEl,
      objectUrl: activeObjectUrl,
      format,
      duration: activeDuration,
      isPlaying: wasPlaying,
      curPos,
      isLooping,
      onComplete: () => {
        if (handoffLoadId !== currentLoadId) return;
        if (window.XMBackground && window.XMBackground.releaseCarrier) window.XMBackground.releaseCarrier();
        activeMediaEl = handoffEl;
        isNativeStream = true;
        finishCompiledUI(wasPlaying);
        if (document.hidden) promoteToPureNative();
      }
    });
  }

  function loadTrack(fileOrUrl, fallbackName, trackItemRef, queue, queueIdx) {
    const loadId = ++currentLoadId;
    clearCompileTimer();
    clearPendingNativeReady();
    if (window.XMHandoff) window.XMHandoff.cancel(player, handoffEl);
    if (window.XMExport && window.XMExport.cancelExport) window.XMExport.cancelExport();
    const extMatch = fallbackName ? fallbackName.toLowerCase().match(/\.[a-z0-9]+$/) : null;
    const parsedExt = extMatch ? extMatch[0].replace('.', '').toLowerCase() : '';
    const itemExt = trackItemRef && trackItemRef.ext ? String(trackItemRef.ext).replace(/^\./, '').toLowerCase() : '';
    currentExt = itemExt ? itemExt : parsedExt;

    if (!currentExt) throw new Error(`loadTrack error: Missing extension for "${fallbackName}".`);
    if (!window.XMMeta.isSupportedFormat(currentExt)) {
      handleUnsupported(trackItemRef ? trackItemRef.title : fallbackName, currentExt, fallbackName);
      return;
    }

    let targetTitle = trackItemRef && trackItemRef.title ? trackItemRef.title.trim() : '';
    let targetArtist = trackItemRef && trackItemRef.artist ? trackItemRef.artist.trim() : '';
    if (!targetTitle || !targetArtist) {
      const parsed = window.XMMeta.parseTrackInfo(fallbackName, {});
      if (!targetTitle) targetTitle = parsed.title;
      if (!targetArtist) targetArtist = parsed.artist;
    }
    if (!targetTitle || !targetArtist) throw new Error('loadTrack error: Incomplete track metadata.');

    const isDirectNativeAudio = window.XMMeta.NATIVE_STREAM_EXTS.has(`.${currentExt}`);
    player.stop();
    isSwitchingMedia = true;
    audioEl.pause();
    clearHandoffElement();
    isSwitchingMedia = false;
    activeMediaEl = audioEl;
    isNativeStream = false;

    activeTitle = targetTitle;
    activeArtist = targetArtist;
    activeDuration = 0;
    activeEngine = isDirectNativeAudio ? currentExt.toUpperCase() : window.XMMeta.getDetailedTrackerEngine('', '', currentExt);
    activeChannels = isDirectNativeAudio ? '2CH' : '--';
    currentRawBuffer = null;
    currentAudioBlob = null;
    currentAudioSrc = (typeof fileOrUrl === 'string') ? fileOrUrl : '';
    currentTrackItem = trackItemRef ? trackItemRef : null;
    if (window.XMQueue) window.XMQueue.setQueue(queue, queueIdx);

    const trackNum = window.XMQueue ? window.XMQueue.getTrackNum() : 1;
    if (window.XMVisualizer && window.XMVisualizer.clearVisualizerCache) window.XMVisualizer.clearVisualizerCache();
    const activeTrackId = trackItemRef ? trackItemRef.id : (currentAudioSrc ? currentAudioSrc : targetTitle);
    if (window.XMLibrary) window.XMLibrary.notifyPlaying(activeTrackId, true);
    if (window.XMApp) {
      window.XMApp.resetTimeline();
      window.XMApp.updateTrackUI(targetTitle, targetArtist, activeEngine, activeChannels, false, trackNum);
    }

    if (!window.XMExport) throw new Error('loadTrack error: XMExport module is not available.');
    const activeFmt = window.XMExport.getActiveFormat();
    const cacheFmt = (activeFmt === 'wav') ? 'wav' : 'mp3';
    const cacheKey = trackItemRef ? trackItemRef.id : (currentAudioSrc ? currentAudioSrc : targetTitle);

    const startCachedPlayback = (cached) => {
      isNativeStream = true;
      activeMediaEl = audioEl;
      currentAudioBlob = cached.blob;
      activeDuration = cached.duration;
      activeEngine = window.XMMeta.getDetailedTrackerEngine(cached.engine, '', currentExt);
      activeChannels = cached.channels;

      const nextUrl = URL.createObjectURL(cached.blob);
      if (window.XMBackground && window.XMBackground.releaseCarrier) window.XMBackground.releaseCarrier();
      isSwitchingMedia = true;
      audioEl.src = nextUrl;
      swapObjectUrl(nextUrl);
      audioEl.loop = window.XMQueue ? window.XMQueue.isLooping : false;
      isSwitchingMedia = false;
      if (player.suspend) player.suspend();
      if (cached.visData && window.XMVisualizer && window.XMVisualizer.setVisualizerCache) window.XMVisualizer.setVisualizerCache(cached.visData, cached.visFps);
      if (window.XMBackground) window.XMBackground.updateMetadata(targetTitle, targetArtist);
      playNativeElement('Playback Error', loadId, audioEl);
      if (window.XMApp) {
        window.XMApp.updateTrackUI(targetTitle, targetArtist, activeEngine, activeChannels, true, trackNum);
        if (activeDuration > 0) window.XMApp.updateDuration(activeDuration);
        if (window.XMApp.setPlaybackStatus) window.XMApp.setPlaybackStatus('loaded');
        if (window.XMApp.setCompileStatus) window.XMApp.setCompileStatus('ready');
      }
      if (window.XMPrecompiler && window.XMPrecompiler.onTrackLoaded) window.XMPrecompiler.onTrackLoaded();
    };

    const startLiveTrackerLoad = () => {
      if (loadId !== currentLoadId) return;
      player.unlock();
      isNativeStream = false;
      activeMediaEl = audioEl;
      if (window.XMBackground) {
        window.XMBackground.mountCarrier(10, 0, true);
        window.XMBackground.updateMetadata(targetTitle, targetArtist);
      }
      revokeActiveObjectUrl();

      player.load(fileOrUrl, (buf) => {
        if (loadId !== currentLoadId) return;
        currentRawBuffer = buf;
        player.setRepeat(window.XMQueue ? window.XMQueue.isLooping : false);
        const node = player.play(buf);
        if (!node) {
          handleLoadError(targetTitle, fallbackName, new Error('DSP pipeline failed to start playback.'));
          return;
        }
        const meta = player.currentMetadata;
        if (!meta) throw new Error('Tracker playback error: Metadata was not extracted by engine.');
        activeEngine = window.XMMeta.getDetailedTrackerEngine(meta.tracker, meta.type_long, currentExt);
        if (typeof meta.channels !== 'number' || meta.channels <= 0) throw new Error(`Invalid channel count: ${meta.channels}`);
        activeChannels = `${meta.channels}CH`;
        activeDuration = meta.duration;

        if (window.XMBackground) {
          window.XMBackground.updateMetadata(targetTitle, targetArtist);
          window.XMBackground.updatePositionState();
        }
        notifyPlayState(true);
        if (window.XMApp) {
          window.XMApp.updateTrackUI(targetTitle, targetArtist, activeEngine, activeChannels, false, trackNum);
          if (activeDuration > 0) window.XMApp.updateDuration(activeDuration);
          if (window.XMApp.setCompileStatus) window.XMApp.setCompileStatus('compiling');
        }
        if (window.XMExport && window.XMExport.startInitialCompile) {
          const trackId = trackItemRef ? trackItemRef.id : (currentAudioSrc ? currentAudioSrc : targetTitle);
          // Defer compilation briefly so dspworker fills the opening jitter buffer uncontested.
          compileStartTimer = setTimeout(() => {
            compileStartTimer = null;
            if (loadId !== currentLoadId || (window.AudioCompiler && window.AudioCompiler.isCompilingActive)) return;
            window.XMExport.startInitialCompile(buf, trackId);
          }, 150);
        }
      }, (err) => {
        if (loadId !== currentLoadId) return;
        handleLoadError(targetTitle, fallbackName, err);
      });
    };

    const cached = !isDirectNativeAudio ? getCachedCompiled(cacheKey, cacheFmt) : null;
    if (cached && cached.blob) {
      const hasStaleEngine = window.XMCache && window.XMCache.isStaleEngine
        ? window.XMCache.isStaleEngine(cached.engine, currentExt)
        : (cached.engine === currentExt.toUpperCase() || cached.engine === 'TRACKER');

      if (hasStaleEngine) {
        if (window.XMCache && window.XMCache.clearKey) window.XMCache.clearKey(cacheKey, cacheFmt);
        compiledCache.delete(`${cacheKey}_${cacheFmt}`);
      } else {
        startCachedPlayback(cached);
        return;
      }
    } else if (!isDirectNativeAudio && window.XMCache && window.XMCache.has(cacheKey, cacheFmt) && window.XMCache.getAsync) {
      window.XMCache.getAsync(cacheKey, cacheFmt).then((dbCached) => {
        if (loadId !== currentLoadId) return;
        if (dbCached && dbCached.blob) {
          const hasStaleEngine = window.XMCache.isStaleEngine(dbCached.engine, currentExt);
          if (!hasStaleEngine) {
            startCachedPlayback(dbCached);
            return;
          }
          window.XMCache.clearKey(cacheKey, cacheFmt);
        }
        startLiveTrackerLoad();
      });
      return;
    }

    if (isDirectNativeAudio) {
      const usePureNative = document.hidden || handoffEl === audioEl;
      const targetEl = usePureNative ? audioEl : handoffEl;
      isNativeStream = true;
      activeMediaEl = targetEl;
      currentAudioBlob = (fileOrUrl instanceof File || fileOrUrl instanceof Blob) ? fileOrUrl : null;
      const nextUrl = currentAudioBlob ? URL.createObjectURL(currentAudioBlob) : null;
      if (window.XMBackground && window.XMBackground.releaseCarrier) window.XMBackground.releaseCarrier();
      isSwitchingMedia = true;
      targetEl.src = nextUrl ? nextUrl : fileOrUrl;
      swapObjectUrl(nextUrl);
      targetEl.loop = window.XMQueue ? window.XMQueue.isLooping : false;
      isSwitchingMedia = false;
      if (usePureNative) {
        if (player.suspend) player.suspend();
      } else {
        player.unlock();
        prepareHandoffNative();
      }
      if (window.XMBackground) window.XMBackground.updateMetadata(targetTitle, targetArtist);
      playNativeElement('Playback Error', loadId, targetEl);
      if (window.XMApp) {
        window.XMApp.updateTrackUI(targetTitle, targetArtist, activeEngine, '2CH', true, trackNum);
        if (window.XMApp.setCompileStatus) window.XMApp.setCompileStatus('ready');
      }
      if (window.XMPrecompiler && window.XMPrecompiler.onTrackLoaded) window.XMPrecompiler.onTrackLoaded();
      return;
    }

    startLiveTrackerLoad();
  }

  function bindMediaEvents(el) {
    el.addEventListener('loadedmetadata', () => {
      if (!isNativeStream || el !== activeMediaEl) return;
      const d = el.duration;
      if (d && !isNaN(d) && isFinite(d) && d > 0) activeDuration = d;
      if (window.XMApp && activeDuration > 0) window.XMApp.updateDuration(activeDuration);
      if (window.XMBackground && window.XMBackground.updatePositionState) window.XMBackground.updatePositionState();
    });
    el.addEventListener('durationchange', () => {
      if (!isNativeStream || el !== activeMediaEl) return;
      const d = el.duration;
      if (d && !isNaN(d) && isFinite(d) && d > 0) {
        activeDuration = d;
        if (window.XMApp) window.XMApp.updateDuration(activeDuration);
      }
    });
    el.addEventListener('ended', () => {
      if (!isNativeStream || el !== activeMediaEl) return;
      if (window.XMQueue && window.XMQueue.playMode === 'stop') { stopPlayback(); return; }
      if (window.XMQueue) window.XMQueue.playNextTrack(false);
    });
    el.addEventListener('pause', () => {
      if (isSwitchingMedia || !isNativeStream || el !== activeMediaEl || !el.paused || el.ended) return;
      if (player.suspend) player.suspend();
      notifyPlayState(false);
    });
    el.addEventListener('play', () => {
      if (isSwitchingMedia || !isNativeStream || el !== activeMediaEl || el.paused) return;
      notifyPlayState(true);
    });
  }

  bindMediaEvents(audioEl);
  if (handoffEl && handoffEl !== audioEl) bindMediaEvents(handoffEl);

  player.on('onEnded', () => {
    if (window.XMQueue && window.XMQueue.playMode === 'stop') { stopPlayback(); return; }
    if (!isNativeStream && window.XMQueue) window.XMQueue.playNextTrack(false);
  });

  window.XMAudio = {
    player, audioEl, handoffEl, unload, setPaused, togglePlayPause, stopPlayback, seekTo,
    setVolume, setLoop, onBackground: promoteToPureNative,
    getDuration, getPosition, isPlaying, notifyPlayState,
    get activeMediaEl() { return activeMediaEl; },
    get isUsingPureNative() { return isNativeStream && activeMediaEl === audioEl; },
    get isNativeStream() { return isNativeStream; },
    get currentRawBuffer() { return currentRawBuffer; },
    get currentAudioBlob() { return currentAudioBlob; },
    get currentAudioSrc() { return currentAudioSrc; },
    get currentTrackItem() { return currentTrackItem; },
    getCurrentExtension: () => currentExt,
    loadTrack, handoffToCompiled, getCachedCompiled, setCachedCompiled,
    playNextTrack: (f) => window.XMQueue && window.XMQueue.playNextTrack(f),
    playPrevTrack: () => window.XMQueue && window.XMQueue.playPrevTrack(),
    playRandomTrack: () => window.XMQueue && window.XMQueue.playRandomTrack(),
    toggleLoop: () => window.XMQueue && window.XMQueue.toggleLoop(),
    toggleShuffle: () => window.XMQueue && window.XMQueue.toggleShuffle(),
    get isLooping() { return window.XMQueue ? window.XMQueue.isLooping : false; },
    get isShuffle() { return window.XMQueue ? window.XMQueue.isShuffle : false; },
    getCurrentInfo: () => ({ title: activeTitle, artist: activeArtist, trackNum: window.XMQueue ? window.XMQueue.getTrackNum() : 1 })
  };
})(window);