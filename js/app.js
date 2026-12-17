/**
 * js/app.js - Main workstation transport coordinator and deck status manager.
 */
document.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./service-worker.js', { updateViaCache: 'none' })
      .then((reg) => { if (navigator.onLine && reg.update) reg.update().catch(() => {}); })
      .catch((err) => console.error('[App] SW registration failed:', err));
  }

  if (!window.XMAudio) throw new Error('Fatal: XMAudio module is not loaded.');
  const { player, audioEl } = window.XMAudio;
  if (window.XMAudio.setVolume) window.XMAudio.setVolume(0.85);
  if (window.XMVisualizer && window.XMVisualizer.start) window.XMVisualizer.start(player);
  if (window.AudioCompiler && window.AudioCompiler.init) window.AudioCompiler.init();
  if (window.XMCache && window.XMCache.init) window.XMCache.init();
  if (window.XMPrecompiler && window.XMPrecompiler.init) window.XMPrecompiler.init();

  let isSeeking = false, prevVolume = 0.85, lastReportedSec = -1, lastReportedTotalSec = -1, progressTimerId = null, deferredInstallPrompt = null;

  const btnPlayPause = document.getElementById('btnPlayPause'), svgPlay = document.getElementById('svgPlay'), svgPause = document.getElementById('svgPause');
  const btnPrev = document.getElementById('btnPrev'), btnNext = document.getElementById('btnNext'), btnPlayRandom = document.getElementById('btnPlayRandom'), btnLocateTrack = document.getElementById('btnLocateTrack');
  const modeSwitchSlider = document.getElementById('modeSwitchSlider'), btnDeckFav = document.getElementById('btnDeckFav'), btnDeckAddPl = document.getElementById('btnDeckAddPl');
  const btnUnload = document.getElementById('btnUnload'), progressBar = document.getElementById('progressBar'), timeCurrent = document.getElementById('timeCurrent'), timeTotal = document.getElementById('timeTotal');
  const volSlider = document.getElementById('volSlider'), volPercent = document.getElementById('volPercent'), btnMute = document.getElementById('btnMute'), songTitle = document.getElementById('songTitle');
  const songArtist = document.getElementById('songArtist'), modType = document.getElementById('modType'), badgeEngine = document.querySelector('.badge-engine'), channels = document.getElementById('channels');
  const playbackBadge = document.getElementById('playbackBadge'), playbackStatus = document.getElementById('playbackStatus'), compileBadge = document.getElementById('compileBadge'), compileStatus = document.getElementById('compileStatus');
  const miniTrackNum = document.getElementById('miniTrackNum'), btnToggleLeft = document.getElementById('btnToggleLeft'), btnToggleRight = document.getElementById('btnToggleRight');
  const panelLeft = document.getElementById('panelLeft'), dropZone = document.getElementById('dropZone'), readoutPanel = document.getElementById('readoutPanel');
  const btnInstallApp = document.getElementById('btnInstallApp'), mobileInstallRow = document.getElementById('mobileInstallRow');
  const btnShortcutsHelp = document.getElementById('btnShortcutsHelp');

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (isStandalone && mobileInstallRow) mobileInstallRow.classList.add('hide');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (mobileInstallRow && !isStandalone) mobileInstallRow.classList.remove('hide');
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (mobileInstallRow) mobileInstallRow.classList.add('hide');
  });

  if (btnShortcutsHelp) {
    btnShortcutsHelp.addEventListener('click', () => {
      if (window.XMShortcuts && window.XMShortcuts.openHelp) window.XMShortcuts.openHelp();
    });
  }

  if (btnInstallApp) {
    btnInstallApp.addEventListener('click', async () => {
      if (!deferredInstallPrompt) {
        alert('To install XM-Studio:\n\n• On Android Chrome: Tap menu (⋮) and select "Install app".\n• On Desktop Chrome/Edge: Click the install icon in the address bar.\n• On iOS Safari: Tap Share and select "Add to Home Screen".');
        return;
      }
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (choice.outcome === 'accepted' && mobileInstallRow) {
        mobileInstallRow.classList.add('hide');
      }
    });
  }

  function syncPlayModeUI(mode) {
    if (!window.XMQueue) throw new Error('XMQueue module is not available.');
    const active = mode ? mode : window.XMQueue.playMode;
    document.querySelectorAll('.mode-switch-btn').forEach((b) => {
      const isSelected = (b.dataset.mode === active);
      b.classList.toggle('active', isSelected);
      b.setAttribute('aria-checked', String(isSelected));
      b.tabIndex = isSelected ? 0 : -1;
    });
  }
  syncPlayModeUI();

  if (modeSwitchSlider) {
    modeSwitchSlider.addEventListener('click', (e) => {
      const btn = e.target.closest('.mode-switch-btn');
      if (btn && btn.dataset.mode) {
        if (!window.XMQueue) throw new Error('XMQueue module is missing when toggling playback mode.');
        window.XMQueue.setPlayMode(btn.dataset.mode);
      }
    });
    modeSwitchSlider.addEventListener('keydown', (e) => {
      const btns = Array.from(modeSwitchSlider.querySelectorAll('.mode-switch-btn'));
      const idx = btns.indexOf(e.target);
      if (idx < 0) return;
      let nextIdx = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % btns.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (idx - 1 + btns.length) % btns.length;
      if (nextIdx >= 0) {
        e.preventDefault();
        if (!window.XMQueue) throw new Error('XMQueue module is missing when toggling playback mode.');
        window.XMQueue.setPlayMode(btns[nextIdx].dataset.mode);
        btns[nextIdx].focus();
      }
    });
  }

  function showMobileArchiveView() {
    btnToggleLeft.classList.add('active');
    btnToggleLeft.setAttribute('aria-pressed', 'true');
    btnToggleRight.classList.remove('active');
    btnToggleRight.setAttribute('aria-pressed', 'false');
    panelLeft.classList.remove('mobile-hide');
    dropZone.classList.remove('mobile-hide');
    dropZone.classList.add('mobile-mini');
    if (window.XMLibrary) {
      if (window.XMLibrary.refreshScroller) window.XMLibrary.refreshScroller();
      if (window.XMLibrary.scrollToPlayingTrack) window.XMLibrary.scrollToPlayingTrack();
    }
    if (window.XMVisualizer) window.XMVisualizer.sleep();
  }

  function showMobilePlayerView() {
    btnToggleRight.classList.add('active');
    btnToggleRight.setAttribute('aria-pressed', 'true');
    btnToggleLeft.classList.remove('active');
    btnToggleLeft.setAttribute('aria-pressed', 'false');
    panelLeft.classList.add('mobile-hide');
    dropZone.classList.remove('mobile-hide', 'mobile-mini');
    if (window.XMVisualizer) {
      window.XMVisualizer.resize();
      window.XMVisualizer.wake();
    }
  }

  if (btnToggleLeft && btnToggleRight) {
    btnToggleLeft.addEventListener('click', showMobileArchiveView);
    btnToggleRight.addEventListener('click', showMobilePlayerView);
  }
  if (readoutPanel) {
    readoutPanel.addEventListener('click', () => {
      if (window.innerWidth <= 900 && dropZone.classList.contains('mobile-mini')) showMobilePlayerView();
    });
  }

  function formatTime(sec) {
    if (typeof sec !== 'number' || isNaN(sec) || !isFinite(sec) || sec < 0) return '00:00';
    const totalSec = Math.floor(sec), m = Math.floor(totalSec / 60), s = totalSec % 60;
    return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function resetTimeline(keepTotal = false) {
    progressBar.value = 0;
    progressBar.style.setProperty('--progress', '0%');
    timeCurrent.textContent = '00:00';
    lastReportedSec = -1;
    if (!keepTotal) {
      progressBar.disabled = true;
      timeTotal.textContent = '00:00';
      lastReportedTotalSec = -1;
      progressBar.setAttribute('aria-valuetext', '00:00 of 00:00');
    } else {
      if (!window.XMAudio) throw new Error('XMAudio module is missing during resetTimeline.');
      const dur = window.XMAudio.getDuration();
      if (dur > 0 && isFinite(dur)) {
        const totalStr = formatTime(dur);
        timeTotal.textContent = totalStr;
        progressBar.disabled = false;
        progressBar.setAttribute('aria-valuetext', `00:00 of ${totalStr}`);
      }
    }
    const progressTrack = document.getElementById('readoutProgressTrack'), progressBarEl = document.getElementById('readoutProgressBar');
    if (progressTrack) progressTrack.classList.add('hide');
    if (progressBarEl) progressBarEl.style.width = '0%';
  }

  function updateProgress() {
    if (isSeeking || document.hidden) return;
    const dur = window.XMAudio.getDuration(), cur = window.XMAudio.getPosition();
    if (dur > 0 && isFinite(dur)) {
      if (progressBar.disabled) progressBar.disabled = false;
      const safeCur = Math.min(dur, Math.max(0, cur)), pct = (safeCur / dur) * 100;
      progressBar.value = pct;
      progressBar.style.setProperty('--progress', `${pct}%`);
      const curSec = safeCur | 0, totSec = dur | 0;
      if (curSec !== lastReportedSec) {
        lastReportedSec = curSec;
        const curStr = formatTime(safeCur);
        timeCurrent.textContent = curStr;
        progressBar.setAttribute('aria-valuetext', `${curStr} of ${formatTime(dur)}`);
      }
      if (totSec !== lastReportedTotalSec) { lastReportedTotalSec = totSec; timeTotal.textContent = formatTime(dur); }
    } else {
      const curSec = Math.max(0, cur) | 0;
      if (curSec !== lastReportedSec) { lastReportedSec = curSec; timeCurrent.textContent = formatTime(cur); }
    }
  }

  function startProgressLoop() {
    if (!progressTimerId && !document.hidden) {
      updateProgress();
      progressTimerId = setInterval(updateProgress, 100);
    }
  }

  function stopProgressLoop() {
    if (progressTimerId) { clearInterval(progressTimerId); progressTimerId = null; }
  }

  function setPlayingState(isPlaying) {
    if (isPlaying) {
      svgPlay.classList.add('hide');
      svgPause.classList.remove('hide');
      btnPlayPause.setAttribute('aria-label', 'Pause');
      if (!document.hidden) {
        startProgressLoop();
        if (window.XMVisualizer) window.XMVisualizer.wake(player);
      }
    } else {
      svgPlay.classList.remove('hide');
      svgPause.classList.add('hide');
      btnPlayPause.setAttribute('aria-label', 'Play');
      stopProgressLoop();
      updateProgress();
      if (window.XMVisualizer) window.XMVisualizer.sleep();
    }
  }

  const mediaEls = [audioEl, window.XMAudio.handoffEl].filter(Boolean);
  mediaEls.forEach((el) => {
    el.addEventListener('timeupdate', () => {
      if (!window.XMAudio.activeMediaEl || el === window.XMAudio.activeMediaEl) updateProgress();
    });
    el.addEventListener('durationchange', () => {
      if (window.XMAudio.activeMediaEl && el !== window.XMAudio.activeMediaEl) return;
      const d = window.XMAudio.getDuration();
      if (d > 0) window.XMApp.updateDuration(d);
    });
    el.addEventListener('error', () => {
      if (window.XMAudio.activeMediaEl && el !== window.XMAudio.activeMediaEl) return;
      if (!el.getAttribute('src')) return;
      const err = el.error;
      console.error('[Audio Error]', err ? `Code ${err.code}: ${err.message}` : 'Media error');
      setPlaybackStatus('idle');
      setCompileStatus('error');
      setPlayingState(false);
    });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopProgressLoop();
      if (window.XMVisualizer) window.XMVisualizer.sleep();
    } else if (window.XMAudio && window.XMAudio.isPlaying()) {
      startProgressLoop();
      updateProgress();
      if (window.XMVisualizer) window.XMVisualizer.wake(player);
    }
  });

  function setPlaybackStatus(state) {
    if (!playbackBadge || !playbackStatus) return;
    const s = state ? state.toLowerCase() : 'idle';
    playbackBadge.className = `badge badge-playback status-${s}`;
    if (s === 'live' || s === 'engine') {
      playbackBadge.classList.add('status-live', 'status-engine');
      playbackStatus.textContent = 'ENGINE';
    } else if (s === 'loaded' || s === 'mp3') {
      playbackBadge.classList.add('status-loaded', 'status-mp3');
      const fmt = (window.XMExport && window.XMExport.getActiveFormat) ? window.XMExport.getActiveFormat().toUpperCase() : 'MP3';
      playbackStatus.textContent = (fmt === 'WAV') ? 'WAV' : 'MP3';
    } else {
      playbackStatus.textContent = s.toUpperCase();
    }
  }

  function setCompileStatus(state, pct) {
    if (!compileBadge || !compileStatus) return;
    const s = state ? state.toLowerCase() : 'idle';
    compileBadge.className = `badge badge-compile status-${s}`;
    compileStatus.textContent = (s === 'compiling' && typeof pct === 'number' && pct > 0) ? `${Math.round(pct * 100)}%` : s.toUpperCase();
  }

  function getCurrentDeckTrack() {
    let t = window.XMAudio.currentTrackItem;
    if (!t) {
      const info = window.XMAudio.getCurrentInfo();
      if (!info || !info.title || info.title === 'No Module Loaded') return null;
      const ext = window.XMAudio.getCurrentExtension();
      if (!ext) throw new Error('Deck track error: Track extension is missing.');
      if (!window.XMAudio.currentAudioSrc) throw new Error('Deck track error: Track audio source is missing.');
      t = { id: window.XMAudio.currentAudioSrc, title: info.title, artist: info.artist, ext: ext.toUpperCase(), url: window.XMAudio.currentAudioSrc, blob: window.XMAudio.currentAudioBlob };
    }
    return t;
  }

  function updateDeckFavState() {
    const t = getCurrentDeckTrack(), isLoaded = Boolean(t);
    if (btnDeckFav) btnDeckFav.disabled = !isLoaded;
    if (btnDeckAddPl) btnDeckAddPl.disabled = !isLoaded;
    if (btnLocateTrack) btnLocateTrack.disabled = !isLoaded;
    if (!btnDeckFav) return;
    const isFav = isLoaded && window.XMPlaylist ? window.XMPlaylist.isFavorited(t.id) : false;
    btnDeckFav.classList.toggle('active', isFav);
    btnDeckFav.setAttribute('aria-pressed', String(isFav));
    const svg = btnDeckFav.querySelector('svg');
    if (svg) {
      svg.setAttribute('fill', isFav ? 'var(--col-gold)' : 'none');
      svg.setAttribute('stroke', isFav ? 'var(--col-gold)' : 'currentColor');
    }
  }

  if (btnDeckFav) {
    btnDeckFav.addEventListener('click', () => {
      const t = getCurrentDeckTrack();
      if (!t || !window.XMPlaylist) return;
      window.XMPlaylist.toggleFavorite(t);
      updateDeckFavState();
      if (window.XMLibrary && window.XMLibrary.renderCurrentTab) window.XMLibrary.renderCurrentTab();
    });
  }

  if (btnDeckAddPl) {
    btnDeckAddPl.addEventListener('click', () => {
      const t = getCurrentDeckTrack();
      if (t && window.XMPlaylistUI) window.XMPlaylistUI.openPlaylistPicker(t);
    });
  }

  if (btnLocateTrack) {
    btnLocateTrack.addEventListener('click', () => {
      const t = getCurrentDeckTrack();
      if (!t || !t.id) return;
      if (window.innerWidth <= 900) showMobileArchiveView();
      if (window.XMLibrary && window.XMLibrary.jumpToArchiveTrack) window.XMLibrary.jumpToArchiveTrack(t.id);
    });
  }

  btnPlayPause.addEventListener('click', () => window.XMAudio.togglePlayPause());
  if (btnPrev) btnPrev.addEventListener('click', () => window.XMAudio.playPrevTrack());
  if (btnNext) btnNext.addEventListener('click', () => window.XMAudio.playNextTrack(true));

  if (btnPlayRandom) {
    btnPlayRandom.addEventListener('click', () => {
      let played = window.XMLibrary && window.XMLibrary.playRandomArchiveTrack ? Boolean(window.XMLibrary.playRandomArchiveTrack()) : false;
      if (!played && window.XMAudio && window.XMAudio.playRandomTrack) window.XMAudio.playRandomTrack();
    });
  }

  btnUnload.addEventListener('click', () => {
    try {
      if (window.XMExport && window.XMExport.cancelExport) window.XMExport.cancelExport();
      if (window.XMPrecompiler) window.XMPrecompiler.cancel();
      window.XMAudio.unload();
    } catch (err) {
      console.error('[App]', err);
    }
    if (window.XMVisualizer && window.XMVisualizer.clear) window.XMVisualizer.clear();

    songTitle.textContent = 'No Module Loaded';
    songArtist.textContent = 'Ready for FastTracker II / Audio input';
    if (miniTrackNum) miniTrackNum.textContent = '--';
    modType.textContent = 'NONE';
    if (badgeEngine) { badgeEngine.classList.add('engine-none'); badgeEngine.classList.remove('engine-error'); }
    channels.textContent = '--';
    const rateBadge = document.getElementById('rateBadge'), qualityBadge = document.getElementById('qualityBadge');
    if (rateBadge) rateBadge.textContent = '--';
    if (qualityBadge) qualityBadge.textContent = '--';
    resetTimeline(false);
    const btnDownload = document.getElementById('btnDownload');
    if (btnDownload) btnDownload.disabled = true;
    if (btnLocateTrack) btnLocateTrack.disabled = true;
    setPlaybackStatus('idle');
    setCompileStatus('idle');
    setPlayingState(false);
    updateDeckFavState();
    if (window.XMLibrary && window.XMLibrary.notifyPlaying) window.XMLibrary.notifyPlaying(null);
  });

  progressBar.addEventListener('input', () => {
    isSeeking = true;
    const dur = window.XMAudio.getDuration();
    if (dur > 0 && isFinite(dur)) {
      const targetSec = (progressBar.value / 100) * dur;
      timeCurrent.textContent = formatTime(targetSec);
      progressBar.style.setProperty('--progress', `${progressBar.value}%`);
    }
  });

  progressBar.addEventListener('change', () => {
    const dur = window.XMAudio.getDuration();
    if (dur > 0 && isFinite(dur)) {
      const targetSec = (progressBar.value / 100) * dur;
      window.XMAudio.seekTo(targetSec);
      timeCurrent.textContent = formatTime(targetSec);
      lastReportedSec = targetSec | 0;
    }
    setTimeout(() => { isSeeking = false; updateProgress(); }, 120);
  });

  function syncVolumeReadout(v) {
    const pct = `${Math.round(v * 100)}%`;
    volPercent.textContent = pct;
    volSlider.setAttribute('aria-valuetext', pct);
    const isMuted = v <= 0;
    btnMute.setAttribute('aria-pressed', String(isMuted));
    btnMute.setAttribute('aria-label', isMuted ? 'Unmute Audio' : 'Mute Audio');
  }

  volSlider.addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    if (window.XMAudio.setVolume) window.XMAudio.setVolume(v);
    else { audioEl.volume = v; player.setVolume(v); }
    syncVolumeReadout(v);
    if (v > 0) prevVolume = v;
  });

  btnMute.addEventListener('click', () => {
    const curV = parseFloat(volSlider.value);
    const target = curV > 0 ? 0 : (prevVolume ? prevVolume : 0.85);
    if (curV > 0) prevVolume = curV;
    if (window.XMAudio.setVolume) window.XMAudio.setVolume(target);
    else { audioEl.volume = target; player.setVolume(target); }
    volSlider.value = target;
    syncVolumeReadout(target);
  });

  window.XMApp = {
    setPlayingState,
    setStatus: (s) => {
      if (s === 'compiling' || s === 'ready' || s === 'error') setCompileStatus(s);
      else if (s === 'idle') { setPlaybackStatus('idle'); setCompileStatus('idle'); }
    },
    setPlaybackStatus,
    setCompileStatus,
    syncPlayModeUI,
    updateDeckFav: updateDeckFavState,
    showMobileArchiveView,
    showMobilePlayerView,
    resetTimeline,
    refreshPlaybackBadge: () => {
      if (playbackBadge && (playbackBadge.classList.contains('status-loaded') || playbackBadge.classList.contains('status-mp3'))) {
        setPlaybackStatus('loaded');
      }
    },
    updateDuration: (dur) => {
      if (dur > 0 && isFinite(dur)) {
        timeTotal.textContent = formatTime(dur);
        progressBar.disabled = false;
        updateProgress();
      }
    },
    onForegroundResume: () => {
      const playing = window.XMAudio.isPlaying();
      setPlayingState(playing);
      if (playing) {
        startProgressLoop();
        updateProgress();
        if (window.XMVisualizer) window.XMVisualizer.wake(player);
      }
    },
    updateTrackUI: (title, artist, engine, channelCount, isNative, trackNum) => {
      const isError = (engine === 'ERROR' || engine === 'UNSUPPORTED' || engine === 'NONE');
      songTitle.textContent = title;
      songArtist.textContent = artist;
      if (miniTrackNum) {
        miniTrackNum.textContent = (!isError && trackNum > 0) ? (trackNum < 10 ? `0${trackNum}` : `${trackNum}`) : '--';
      }
      modType.textContent = engine;
      if (badgeEngine) {
        badgeEngine.classList.toggle('engine-none', engine === 'NONE');
        badgeEngine.classList.toggle('engine-error', engine === 'ERROR' || engine === 'UNSUPPORTED');
      }
      if (channels) {
        const numOnly = String(channelCount ? channelCount : '').replace(/\s*ch/i, '').trim();
        channels.textContent = (!isError && numOnly && numOnly !== '--') ? `${numOnly}CH` : '--';
      }
      if (!window.XMExport) throw new Error('XMExport module is missing.');
      const fmt = window.XMExport.getActiveFormat(), qualityBadge = document.getElementById('qualityBadge');
      if (qualityBadge) {
        qualityBadge.textContent = isError
          ? '--'
          : (isNative
            ? (fmt === 'wav' ? '16-BIT PCM' : '320 KBPS')
            : (fmt === 'raw' ? 'TRACKER' : (fmt === 'mp3' ? '320 KBPS' : '16-BIT PCM')));
      }
      const rateBadge = document.getElementById('rateBadge');
      if (rateBadge) rateBadge.textContent = isError ? '--' : '48 KHZ';
      const btnDownload = document.getElementById('btnDownload');
      if (btnDownload) btnDownload.disabled = isError;
      if (btnLocateTrack) btnLocateTrack.disabled = isError;
      if (isError) {
        setPlaybackStatus('idle');
        setCompileStatus('error');
      } else {
        setPlaybackStatus(isNative ? 'loaded' : 'live');
        setCompileStatus(isNative ? 'ready' : 'compiling');
      }
      setPlayingState(!isError && (window.XMAudio ? window.XMAudio.isPlaying() : false));
      updateDeckFavState();
    },
    onTrackEnded: () => {
      setPlayingState(false);
      resetTimeline(true);
    }
  };
});