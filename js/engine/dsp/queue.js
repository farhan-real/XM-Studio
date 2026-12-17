/**
 * js/engine/dsp/queue.js - Dedicated queue navigation, shuffle sequence, and lookahead preview coordinator.
 */
(function(window) {
  let playMode = 'next';
  try {
    const saved = localStorage.getItem('xm_play_mode');
    if (['stop', 'next', 'repeat', 'shuffle'].includes(saved)) {
      playMode = saved;
    }
  } catch (err) {
    console.error('[XMQueue] Corrupted play mode in localStorage:', err);
  }

  const MAX_SHUFFLE_HISTORY = 500;
  let currentQueue = null;
  let currentQueueIdx = -1;
  let currentTrackNum = 0;
  let currentQueueId = null;
  let shuffleSequence = [];
  let shufflePos = 0;
  let shuffleHistory = [];
  let shuffleHistoryPos = -1;
  let pendingNavQueue = null;
  let pendingNavIdx = -1;

  function isTrackPlayable(track) {
    if (!track) return false;
    if (window.XMMeta && typeof window.XMMeta.isSupportedFormat === 'function') {
      return window.XMMeta.isSupportedFormat(track);
    }
    if (!track.ext) return false;
    const e = String(track.ext).replace(/^\.+/, '').trim().toLowerCase();
    const unsupported = new Set(['v2m', 'ahx', 'sid', 'mid', 'midi', 'sap', 'ym', 'nsf', 'spc']);
    return !unsupported.has(e);
  }

  function rebuildShuffleSequence() {
    if (!currentQueue || currentQueue.length === 0) {
      shuffleSequence = [];
      shufflePos = 0;
      return;
    }
    const indices = [];
    for (let i = 0; i < currentQueue.length; i++) {
      if (i !== currentQueueIdx && isTrackPlayable(currentQueue[i])) {
        indices.push(i);
      }
    }
    if (indices.length === 0 && currentQueueIdx >= 0 && isTrackPlayable(currentQueue[currentQueueIdx])) {
      indices.push(currentQueueIdx);
    }
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = indices[i];
      indices[i] = indices[j];
      indices[j] = temp;
    }
    shuffleSequence = indices;
    shufflePos = 0;
  }

  function resetShuffleHistory(initialIdx) {
    if (playMode === 'shuffle' && currentQueue && typeof initialIdx === 'number' && initialIdx >= 0 && initialIdx < currentQueue.length) {
      shuffleHistory = [initialIdx];
      shuffleHistoryPos = 0;
    } else {
      shuffleHistory = [];
      shuffleHistoryPos = -1;
    }
  }

  function recordShuffleHistory(idx) {
    if (playMode !== 'shuffle' || !currentQueue || typeof idx !== 'number' || idx < 0 || idx >= currentQueue.length) return;
    if (shuffleHistoryPos >= 0 && shuffleHistory[shuffleHistoryPos] === idx) return;
    if (shuffleHistoryPos >= 0 && shuffleHistoryPos < shuffleHistory.length - 1) {
      shuffleHistory = shuffleHistory.slice(0, shuffleHistoryPos + 1);
    } else if (shuffleHistoryPos < 0) {
      shuffleHistory = [];
    }
    shuffleHistory.push(idx);
    if (shuffleHistory.length > MAX_SHUFFLE_HISTORY) {
      shuffleHistory.shift();
    }
    shuffleHistoryPos = shuffleHistory.length - 1;
  }

  function removeFromRemainingShufflePool(idx) {
    for (let i = shufflePos; i < shuffleSequence.length; i++) {
      if (shuffleSequence[i] === idx) {
        shuffleSequence.splice(i, 1);
        break;
      }
    }
  }

  function pickRandomPlayableIdxExcluding(excludeIdx) {
    if (!currentQueue || currentQueue.length === 0) return -1;
    const playable = [];
    for (let i = 0; i < currentQueue.length; i++) {
      if (isTrackPlayable(currentQueue[i])) playable.push(i);
    }
    if (playable.length === 0) return -1;
    const candidates = (playable.length > 1 && excludeIdx >= 0)
      ? playable.filter((idx) => idx !== excludeIdx)
      : playable;
    const pool = candidates.length > 0 ? candidates : playable;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function pickNextShuffleIdx() {
    if (!currentQueue || currentQueue.length === 0) return -1;

    while (shufflePos < shuffleSequence.length) {
      const idx = shuffleSequence[shufflePos++];
      if (idx >= 0 && idx < currentQueue.length && isTrackPlayable(currentQueue[idx]) && idx !== currentQueueIdx) {
        return idx;
      }
    }

    rebuildShuffleSequence();
    while (shufflePos < shuffleSequence.length) {
      const idx = shuffleSequence[shufflePos++];
      if (idx >= 0 && idx < currentQueue.length && isTrackPlayable(currentQueue[idx])) {
        return idx;
      }
    }
    return -1;
  }

  function setPlayMode(mode) {
    if (!['stop', 'next', 'repeat', 'shuffle'].includes(mode)) {
      throw new Error(`Unsupported play mode: "${mode}". Valid modes: stop, next, repeat, shuffle.`);
    }
    const prevMode = playMode;
    const wasShuffle = (playMode === 'shuffle');
    playMode = mode;
    const isLooping = (mode === 'repeat');
    const isShuffle = (mode === 'shuffle');
    localStorage.setItem('xm_play_mode', mode);

    if (window.XMAudio) {
      if (window.XMAudio.setLoop) window.XMAudio.setLoop(isLooping);
      else window.XMAudio.audioEl.loop = isLooping;
      window.XMAudio.player.setRepeat(isLooping);
    }
    if (isShuffle && !wasShuffle) {
      resetShuffleHistory(currentQueueIdx);
      rebuildShuffleSequence();
    } else if (!isShuffle && wasShuffle) {
      resetShuffleHistory(-1);
    }
    if (window.XMApp && window.XMApp.syncPlayModeUI) window.XMApp.syncPlayModeUI(playMode);
    if (prevMode !== mode && window.XMPrecompiler) {
      if (mode === 'stop') {
        if (window.XMPrecompiler.cancel) window.XMPrecompiler.cancel();
      } else if (window.XMPrecompiler.onContextChanged) {
        window.XMPrecompiler.onContextChanged(400);
      }
    }
    return playMode;
  }

  function setQueue(queue, idx, queueId) {
    const nextQueue = queue ? queue : null;
    const nextIdx = (idx !== undefined) ? idx : -1;
    const isInternalShuffleNav = (nextQueue !== null && nextQueue === pendingNavQueue && nextIdx === pendingNavIdx);
    const isSameQueue = (nextQueue !== null && nextQueue === currentQueue);

    pendingNavQueue = null;
    pendingNavIdx = -1;

    currentQueue = nextQueue;
    currentQueueIdx = nextIdx;
    currentQueueId = queueId ? queueId : ((nextQueue && nextQueue._playlistId) ? nextQueue._playlistId : null);
    const cur = (nextQueue && typeof nextIdx === 'number' && nextQueue[nextIdx]) ? nextQueue[nextIdx] : null;
    currentTrackNum = (cur && cur.catalogIndex) ? cur.catalogIndex : ((typeof nextIdx === 'number' && nextIdx >= 0) ? (nextIdx + 1) : 0);

    if (isInternalShuffleNav) {
      return;
    }

    if (isSameQueue && playMode === 'shuffle') {
      recordShuffleHistory(nextIdx);
      removeFromRemainingShufflePool(nextIdx);
      return;
    }

    resetShuffleHistory(nextIdx);
    rebuildShuffleSequence();
  }

  function getQueue() { return currentQueue; }
  function getIndex() { return currentQueueIdx; }
  function getTrackNum() { return currentTrackNum; }
  function getQueueId() { return currentQueueId; }

  function getUpcomingTracks(count = 2) {
    if (playMode === 'stop' || !currentQueue || currentQueue.length <= 1) return [];
    const upcoming = [];
    if (playMode === 'shuffle') {
      const seenIndices = new Set();
      if (currentQueueIdx >= 0) seenIndices.add(currentQueueIdx);
      for (let i = shuffleHistoryPos + 1; i < shuffleHistory.length && upcoming.length < count; i++) {
        const idx = shuffleHistory[i];
        const t = currentQueue[idx];
        if (t && isTrackPlayable(t)) {
          upcoming.push(t);
          seenIndices.add(idx);
        }
      }
      if (upcoming.length < count) {
        if (shuffleSequence.length === 0 || shufflePos >= shuffleSequence.length) {
          rebuildShuffleSequence();
        }
        const lastDecidedIdx = (shuffleHistory.length > 0 && shuffleHistoryPos >= 0)
          ? shuffleHistory[shuffleHistory.length - 1]
          : currentQueueIdx;
        const collectFromPool = (startIdx) => {
          let added = 0;
          for (let i = startIdx; i < shuffleSequence.length && upcoming.length < count; i++) {
            const idx = shuffleSequence[i];
            if (i === startIdx && idx === lastDecidedIdx && shuffleSequence.length > 1) continue;
            if (seenIndices.has(idx)) continue;
            const t = currentQueue[idx];
            if (t && isTrackPlayable(t) && !upcoming.includes(t)) {
              upcoming.push(t);
              seenIndices.add(idx);
              added++;
            }
          }
          return added;
        };
        const added = collectFromPool(shufflePos);
        if (added === 0 && shufflePos > 0) {
          rebuildShuffleSequence();
          collectFromPool(0);
        }
      }
    } else {
      for (let i = 1; i < currentQueue.length && upcoming.length < count; i++) {
        const idx = (currentQueueIdx + i) % currentQueue.length;
        const t = currentQueue[idx];
        if (t && isTrackPlayable(t)) upcoming.push(t);
      }
    }
    return upcoming;
  }

  function resolveTrackUrl(item) {
    if (item.url) return item.url;
    if (item.path) {
      if (item.path.startsWith('http://') || item.path.startsWith('https://')) return item.path;
      return 'https://farhan-real.github.io/XM-Music/' + encodeURI(item.path.replace(/^\/+/, ''));
    }
    throw new Error(`Track "${item.title ? item.title : item.id}" has no valid url or path defined.`);
  }

  async function playTrackAt(idx, fromShuffleNav = false) {
    if (!currentQueue || idx < 0 || idx >= currentQueue.length) {
      throw new Error(`Cannot play track: index ${idx} out of queue bounds.`);
    }
    if (window.XMAudio && window.XMAudio.player) window.XMAudio.player.unlock();
    const targetQueue = currentQueue;
    const item = targetQueue[idx];
    currentTrackNum = item.catalogIndex ? item.catalogIndex : (idx + 1);
    const loadWithNavGuard = (src) => {
      if (fromShuffleNav) {
        pendingNavQueue = targetQueue;
        pendingNavIdx = idx;
      }
      try {
        window.XMAudio.loadTrack(src, `${item.artist} - ${item.title}.${(item.ext ? item.ext : 'xm').toLowerCase()}`, item, targetQueue, idx);
      } finally {
        pendingNavQueue = null;
        pendingNavIdx = -1;
      }
    };
    if (item.isCustom || item.isFolderTrack) {
      let blob = item.blob;
      if (!blob && window.XMCustom) blob = await window.XMCustom.getTrackBlob(item.id);
      if (!blob) throw new Error(`Custom track blob not found in IndexedDB: "${item.title}"`);
      loadWithNavGuard(blob);
      return;
    }
    const targetUrl = resolveTrackUrl(item);
    loadWithNavGuard(targetUrl);
  }

  function ensureQueue() {
    if (!currentQueue || currentQueue.length === 0) {
      if (!window.XMLibrary || !window.XMLibrary.getDisplayCatalog) {
        throw new Error('No active queue and XMLibrary display catalog is not available.');
      }
      const cat = window.XMLibrary.getDisplayCatalog();
      if (!cat || cat.length === 0) {
        throw new Error('Cannot navigate queue: Catalog is empty.');
      }
      currentQueue = cat;
      currentQueueIdx = -1;
      currentQueueId = cat._playlistId ? cat._playlistId : null;
      resetShuffleHistory(-1);
      rebuildShuffleSequence();
    }
  }

  function playNextTrack(force) {
    if (playMode === 'repeat' && !force) {
      if (window.XMAudio) {
        window.XMAudio.seekTo(0);
        window.XMAudio.setPaused(false);
      }
      return;
    }
    if (playMode === 'stop' && !force) {
      if (window.XMAudio) window.XMAudio.stopPlayback();
      return;
    }
    ensureQueue();
    if (currentQueue && currentQueue.length > 0) {
      if (playMode === 'shuffle') {
        let nextHistoryPos = shuffleHistoryPos + 1;
        while (nextHistoryPos < shuffleHistory.length) {
          const decidedIdx = shuffleHistory[nextHistoryPos];
          if (decidedIdx >= 0 && decidedIdx < currentQueue.length && isTrackPlayable(currentQueue[decidedIdx])) {
            shuffleHistoryPos = nextHistoryPos;
            playTrackAt(decidedIdx, true);
            return;
          }
          shuffleHistory.splice(nextHistoryPos, 1);
        }

        if (shuffleHistory.length === 0 && currentQueueIdx >= 0 && currentQueueIdx < currentQueue.length && isTrackPlayable(currentQueue[currentQueueIdx])) {
          shuffleHistory = [currentQueueIdx];
          shuffleHistoryPos = 0;
        }

        const nextIdx = pickNextShuffleIdx();
        if (nextIdx >= 0) {
          recordShuffleHistory(nextIdx);
          playTrackAt(nextIdx, true);
          return;
        }
      } else {
        let nextIdx = (currentQueueIdx >= 0 && currentQueueIdx + 1 < currentQueue.length) ? currentQueueIdx + 1 : 0;
        let count = 0;
        while (count < currentQueue.length && !isTrackPlayable(currentQueue[nextIdx])) {
          nextIdx = (nextIdx + 1) % currentQueue.length;
          count++;
        }
        if (count < currentQueue.length) {
          playTrackAt(nextIdx);
          return;
        }
      }
    }
    const err = new Error('Cannot play next track: No supported playable tracks in queue.');
    console.error('[XMQueue]', err);
    alert('Queue Error: ' + err.message);
  }

  function playPrevTrack() {
    ensureQueue();
    if (!currentQueue || currentQueue.length === 0) {
      const err = new Error('Cannot play previous track: Queue is empty.');
      console.error('[XMQueue]', err);
      alert('Queue Error: ' + err.message);
      return;
    }
    if (playMode === 'shuffle') {
      let prevHistoryPos = shuffleHistoryPos - 1;
      while (prevHistoryPos >= 0) {
        const prevIdx = shuffleHistory[prevHistoryPos];
        if (prevIdx >= 0 && prevIdx < currentQueue.length && isTrackPlayable(currentQueue[prevIdx])) {
          shuffleHistoryPos = prevHistoryPos;
          playTrackAt(prevIdx, true);
          return;
        }
        shuffleHistory.splice(prevHistoryPos, 1);
        shuffleHistoryPos--;
        prevHistoryPos--;
      }

      const fallbackIdx = pickRandomPlayableIdxExcluding(currentQueueIdx);
      if (fallbackIdx >= 0) {
        if (shuffleHistory.length === 0 && currentQueueIdx >= 0 && currentQueueIdx < currentQueue.length && isTrackPlayable(currentQueue[currentQueueIdx])) {
          shuffleHistory = [fallbackIdx, currentQueueIdx];
        } else {
          shuffleHistory.unshift(fallbackIdx);
          if (shuffleHistory.length > MAX_SHUFFLE_HISTORY) shuffleHistory.pop();
        }
        shuffleHistoryPos = 0;
        playTrackAt(fallbackIdx, true);
        return;
      }
    } else {
      let prevIdx = currentQueueIdx > 0 ? currentQueueIdx - 1 : currentQueue.length - 1;
      let count = 0;
      while (count < currentQueue.length && !isTrackPlayable(currentQueue[prevIdx])) {
        prevIdx = prevIdx > 0 ? prevIdx - 1 : currentQueue.length - 1;
        count++;
      }
      if (count < currentQueue.length) {
        playTrackAt(prevIdx);
        return;
      }
    }
    const err = new Error('Cannot play previous track: No supported playable tracks in queue.');
    console.error('[XMQueue]', err);
    alert('Queue Error: ' + err.message);
  }

  function playRandomTrack() {
    ensureQueue();
    if (!currentQueue || currentQueue.length === 0) {
      const err = new Error('No tracks available in queue or catalog to select randomly.');
      console.error('[XMQueue]', err);
      alert('Random Play Error: ' + err.message);
      return false;
    }

    const chosenIdx = pickRandomPlayableIdxExcluding(currentQueueIdx);
    if (chosenIdx < 0) {
      const err = new Error('No supported playable tracks available to select randomly.');
      console.error('[XMQueue]', err);
      alert('Random Play Error: ' + err.message);
      return false;
    }

    playTrackAt(chosenIdx);
    return true;
  }

  function toggleLoop() {
    return setPlayMode(playMode === 'repeat' ? 'next' : 'repeat') === 'repeat';
  }

  function toggleShuffle() {
    return setPlayMode(playMode === 'shuffle' ? 'next' : 'shuffle') === 'shuffle';
  }

  window.XMQueue = {
    setQueue,
    getQueue,
    getIndex,
    getTrackNum,
    getQueueId,
    getUpcomingTracks,
    playTrackAt,
    playNextTrack,
    playPrevTrack,
    playRandomTrack,
    setPlayMode,
    toggleLoop,
    toggleShuffle,
    isTrackPlayable,
    get playMode() { return playMode; },
    get isLooping() { return playMode === 'repeat'; },
    get isShuffle() { return playMode === 'shuffle'; }
  };
})(window);