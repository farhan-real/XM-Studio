/**
 * js/data/view/library.js - Pooled DOM virtual list, custom scroller binding, and archive navigation without fallbacks.
 */
(function(window) {
  const POOL_SIZE = 32;
  let activeTab = 'archive', renderedTab = null, currentlyPlayingId = null;
  let activeRenderQueue = [], searchDebounceTimer = null, scroller = null, cardPool = [], emptyMsgEl = null;

  const tableBody = document.getElementById('kmTableBody'), countBadge = document.getElementById('leftCountBadge');
  const searchInput = document.getElementById('leftSearchInput'), searchBarWrap = document.getElementById('searchBarWrap');
  const tabArchive = document.getElementById('tabArchive'), tabPlaylists = document.getElementById('tabPlaylists');
  const tabFavs = document.getElementById('tabFavorites'), tabSource = document.getElementById('tabSource');
  const paneTable = document.getElementById('paneTable'), panePlaylists = document.getElementById('panePlaylists'), paneSource = document.getElementById('paneSource');

  function ensureDomPool() {
    if (cardPool.length > 0) return;
    tableBody.replaceChildren();
    emptyMsgEl = document.createElement('div');
    emptyMsgEl.className = 'library-empty-msg';
    emptyMsgEl.style.display = 'none';
    tableBody.appendChild(emptyMsgEl);

    const frag = document.createDocumentFragment();
    for (let i = 0; i < POOL_SIZE; i++) {
      const el = document.createElement('div');
      el.className = 'track-card';
      el.style.display = 'none';
      el.innerHTML =
        '<span class="track-card-num"></span>' +
        '<div class="track-card-content">' +
          '<div class="track-card-row1"><span class="track-card-title"></span><span class="fmt-badge"></span></div>' +
          '<div class="track-card-row2"><span class="track-card-artist"></span><div class="track-card-actions">' +
            '<button type="button" class="km-btn-icon" data-action="fav" title="Favorite" aria-label="Add to favorites" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24" class="t-icon-xs" fill="none" stroke="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg></button>' +
            '<button type="button" class="km-btn-icon" data-action="add-pl" title="Add to playlist" aria-label="Add to playlist"><svg aria-hidden="true" viewBox="0 0 24 24" class="t-icon-xs"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>' +
          '</div></div>' +
        '</div>';

      el._num = el.querySelector('.track-card-num');
      el._title = el.querySelector('.track-card-title');
      el._fmt = el.querySelector('.fmt-badge');
      el._artist = el.querySelector('.track-card-artist');
      el._favBtn = el.querySelector('[data-action="fav"]');
      el._renderedIdx = -1;
      el._trackId = '';
      el._isFav = false;
      el._fmtStr = '';
      cardPool.push(el);
      frag.appendChild(el);
    }
    tableBody.appendChild(frag);
  }

  function updatePoolSlot(el, track, idx, isPlaying, isFav) {
    el._renderedIdx = idx;
    el._trackId = track.id;
    el.dataset.idx = idx;
    el.dataset.trackId = track.id;
    el.style.display = 'flex';
    el.style.transform = `translate3d(0,${idx * 54}px,0)`;

    const targetClass = `track-card ${(idx & 1) ? 'track-even' : ''} ${isPlaying ? 'active-playing' : ''} ${isFav ? 'is-favorite' : ''}`;
    if (el.className !== targetClass) el.className = targetClass;

    const numVal = track.catalogIndex ? track.catalogIndex : (idx + 1);
    const numStr = String(numVal);
    if (el._num.textContent !== numStr) el._num.textContent = numStr;
    if (el._title.textContent !== track.title) el._title.textContent = track.title;

    const fmt = track.ext;
    if (el._fmtStr !== fmt) {
      el._fmtStr = fmt;
      el._fmt.className = `fmt-badge ${window.XMCatalog.getFormatBadgeClass(fmt)}`;
      el._fmt.textContent = fmt;
    }
    if (el._artist.textContent !== track.artist) el._artist.textContent = track.artist;
    if (el._isFav !== isFav) {
      el._isFav = isFav;
      el._favBtn.classList.toggle('active', isFav);
      el._favBtn.setAttribute('aria-pressed', String(isFav));
      el._favBtn.setAttribute('aria-label', isFav ? 'Remove from favorites' : 'Add to favorites');
    }
  }

  function initScroller() {
    ensureDomPool();
    scroller = window.XMScroller.create({
      viewport: document.getElementById('trackViewport'),
      track: document.getElementById('customScrollbarTrack'),
      thumb: document.getElementById('customScrollbarThumb'),
      itemHeight: 54,
      buffer: 6,
      onRender: (start, end, st, forceRebuild) => {
        ensureDomPool();
        if (!activeRenderQueue || activeRenderQueue.length === 0) {
          tableBody.style.transform = 'translate3d(0,0,0)';
          for (let i = 0; i < POOL_SIZE; i++) {
            cardPool[i].style.display = 'none';
            cardPool[i]._renderedIdx = -1;
          }
          emptyMsgEl.textContent = 'No tracks available in this view.';
          emptyMsgEl.style.display = 'block';
          return;
        }
        emptyMsgEl.style.display = 'none';
        tableBody.style.transform = `translate3d(0,${-st}px,0)`;

        const isFavFn = window.XMPlaylist ? window.XMPlaylist.isFavorited : () => false;
        for (let idx = start; idx < end; idx++) {
          const slot = cardPool[idx % POOL_SIZE], track = activeRenderQueue[idx];
          if (forceRebuild || slot._renderedIdx !== idx || slot._trackId !== track.id) {
            updatePoolSlot(slot, track, idx, currentlyPlayingId === track.id, isFavFn(track.id));
          }
        }
        for (let i = 0; i < POOL_SIZE; i++) {
          const slot = cardPool[i];
          if (slot._renderedIdx !== -1 && (slot._renderedIdx < start || slot._renderedIdx >= end)) {
            slot.style.display = 'none';
            slot._renderedIdx = -1;
          }
        }
      }
    });
  }

  function renderTrackList(tracks, forceReset = false) {
    activeRenderQueue = tracks;
    countBadge.textContent = `${tracks.length} TRACKS`;
    if (!scroller) initScroller();
    scroller.setTotal(tracks.length, forceReset);
  }

  tableBody.addEventListener('click', (e) => {
    const card = e.target.closest('.track-card');
    if (!card) return;
    const idx = parseInt(card.dataset.idx, 10), track = activeRenderQueue[idx];
    if (!track) return;
    const actionBtn = e.target.closest('.km-btn-icon');
    if (actionBtn) {
      e.stopPropagation();
      const action = actionBtn.getAttribute('data-action');
      if (action === 'fav') {
        window.XMPlaylist.toggleFavorite(track);
        if (window.XMApp && window.XMApp.updateDeckFav) window.XMApp.updateDeckFav();
        if (activeTab === 'favorites') {
          renderTrackList(window.XMCatalog.sortAlphabetical([...window.XMPlaylist.getFavorites()]), false);
        } else {
          updatePoolSlot(card, track, idx, currentlyPlayingId === track.id, window.XMPlaylist.isFavorited(track.id));
        }
      } else if (action === 'add-pl') {
        window.XMPlaylistUI.openPlaylistPicker(track);
      }
    } else {
      playTrack(track, activeRenderQueue, idx, false);
    }
  });

  async function playTrack(track, queue, idx, shouldScroll = true) {
    if (!track) throw new Error('Cannot play track: null track provided to playTrack.');
    if (window.XMAudio && window.XMAudio.player) window.XMAudio.player.unlock();
    currentlyPlayingId = track.id;
    updateActiveCards();
    if (shouldScroll) scrollToTrack(track.id);
    if (track.isCustom || track.isFolderTrack) {
      let blob = track.blob;
      if (!blob && window.XMCustom) blob = await window.XMCustom.getTrackBlob(track.id);
      if (!blob) throw new Error(`Failed to load audio data for custom track: ${track.title}`);
      window.XMAudio.loadTrack(blob, `${track.artist} - ${track.title}.${track.ext.toLowerCase()}`, track, queue, idx);
      return;
    }
    const resolvedUrl = track.url ? track.url : (track.path ? (track.path.startsWith('http') ? track.path : 'https://farhan-real.github.io/XM-Music/' + encodeURI(track.path.replace(/^\/+/, ''))) : '');
    if (!resolvedUrl) throw new Error(`No audio URL or path defined for track: ${track.title}`);
    window.XMAudio.loadTrack(resolvedUrl, `${track.artist} - ${track.title}.${track.ext.toLowerCase()}`, track, queue, idx);
  }

  function updateActiveCards() {
    for (let i = 0; i < cardPool.length; i++) {
      const slot = cardPool[i];
      if (slot._renderedIdx !== -1) {
        slot.classList.toggle('active-playing', slot._trackId === currentlyPlayingId);
      }
    }
  }

  function scrollToTrack(trackId) {
    if (!trackId) return;
    if (activeTab === 'archive' || activeTab === 'favorites') {
      const idx = activeRenderQueue.findIndex((t) => t.id === trackId);
      if (idx >= 0 && scroller) {
        requestAnimationFrame(() => { if (scroller) scroller.scrollToIndex(idx); });
      }
    } else if (activeTab === 'playlists') {
      const el = document.querySelector(`.playlist-items-wrap [data-track-id="${trackId}"]`);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }

  function jumpToArchiveTrack(trackId) {
    if (!trackId) return;
    if (activeTab !== 'archive') switchTab('archive');
    if (searchInput && searchInput.value) {
      searchInput.value = '';
      const full = window.XMCatalog.getFullCatalog();
      window.XMCatalog.setDisplayCatalog(full);
      renderTrackList(full, false);
    }
    scrollToTrack(trackId);
  }

  function playRandomArchiveTrack() {
    if (!activeRenderQueue || activeRenderQueue.length === 0) {
      const err = new Error('No tracks available in current view to play.');
      console.error('[XMLibrary]', err);
      alert('Error: ' + err.message);
      return false;
    }

    const isPlayable = (t) => window.XMMeta && window.XMMeta.isSupportedFormat ? window.XMMeta.isSupportedFormat(t) : true;
    const playableIndices = [];
    for (let i = 0; i < activeRenderQueue.length; i++) {
      if (isPlayable(activeRenderQueue[i])) playableIndices.push(i);
    }

    if (playableIndices.length === 0) {
      const err = new Error('No supported playable tracks available in current view.');
      console.error('[XMLibrary]', err);
      alert('Random Play Error: ' + err.message);
      return false;
    }

    let candidates = playableIndices;
    if (playableIndices.length > 1 && currentlyPlayingId) {
      const withoutCurrent = playableIndices.filter((idx) => activeRenderQueue[idx].id !== currentlyPlayingId);
      if (withoutCurrent.length > 0) candidates = withoutCurrent;
    }

    const randIdx = candidates[Math.floor(Math.random() * candidates.length)];
    const track = activeRenderQueue[randIdx];
    playTrack(track, activeRenderQueue, randIdx, true);
    return track;
  }

  function syncTabSelection(selectedTab) {
    [tabArchive, tabPlaylists, tabFavs, tabSource].forEach((t) => {
      const isSelected = (t === selectedTab);
      t.classList.toggle('active', isSelected);
      t.setAttribute('aria-selected', String(isSelected));
      t.tabIndex = isSelected ? 0 : -1;
    });
  }

  function switchTab(tabId) {
    activeTab = tabId;
    [paneTable, panePlaylists, paneSource].forEach((p) => p.classList.add('hide'));

    if (tabId === 'archive') {
      syncTabSelection(tabArchive);
      paneTable.setAttribute('aria-labelledby', 'tabArchive');
      searchBarWrap.classList.remove('hide');
      paneTable.classList.remove('hide');
      searchInput.placeholder = 'Filter #, artist (A-Z), title, or folder...';
      const disp = window.XMCatalog.getDisplayCatalog();
      if (renderedTab !== 'archive') {
        renderTrackList(disp, true);
        renderedTab = 'archive';
      } else {
        countBadge.textContent = `${disp.length} TRACKS`;
        updateActiveCards();
        if (scroller) scroller.refresh();
      }
      if (currentlyPlayingId) scrollToTrack(currentlyPlayingId);
    } else if (tabId === 'favorites') {
      syncTabSelection(tabFavs);
      paneTable.setAttribute('aria-labelledby', 'tabFavorites');
      searchBarWrap.classList.remove('hide');
      paneTable.classList.remove('hide');
      searchInput.placeholder = 'Filter favorites by #, artist, title...';
      renderTrackList(window.XMCatalog.sortAlphabetical([...window.XMPlaylist.getFavorites()]), true);
      renderedTab = 'favorites';
      if (currentlyPlayingId) scrollToTrack(currentlyPlayingId);
    } else if (tabId === 'playlists') {
      syncTabSelection(tabPlaylists);
      searchBarWrap.classList.add('hide');
      panePlaylists.classList.remove('hide');
      if (window.XMPlaylistUI) window.XMPlaylistUI.renderPlaylists();
      renderedTab = 'playlists';
    } else if (tabId === 'source') {
      syncTabSelection(tabSource);
      searchBarWrap.classList.add('hide');
      paneSource.classList.remove('hide');
      countBadge.textContent = 'SOURCES';
      renderedTab = 'source';
      if (window.XMSources) window.XMSources.renderLists();
    }
  }

  const TAB_ORDER = [
    [tabArchive, 'archive'],
    [tabPlaylists, 'playlists'],
    [tabFavs, 'favorites'],
    [tabSource, 'source']
  ];
  const tabListEl = tabArchive ? tabArchive.closest('[role="tablist"]') : null;
  if (tabListEl) {
    tabListEl.addEventListener('keydown', (e) => {
      const idx = TAB_ORDER.findIndex(([el]) => el === e.target);
      if (idx < 0) return;
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TAB_ORDER.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        const [nextEl, nextId] = TAB_ORDER[nextIdx];
        switchTab(nextId);
        nextEl.focus();
      }
    });
  }

  tabArchive.addEventListener('click', () => switchTab('archive'));
  tabFavs.addEventListener('click', () => switchTab('favorites'));
  tabPlaylists.addEventListener('click', () => switchTab('playlists'));
  tabSource.addEventListener('click', () => switchTab('source'));

  searchInput.addEventListener('input', (e) => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      const q = e.target.value.toLowerCase().trim();
      if (activeTab === 'archive') {
        renderTrackList(window.XMCatalog.filter(q), true);
      } else if (activeTab === 'favorites') {
        const favs = window.XMCatalog.sortAlphabetical([...window.XMPlaylist.getFavorites()]);
        let numTarget = null;
        const numMatch = q.match(/^#?\s*(\d+)$/);
        if (numMatch) numTarget = parseInt(numMatch[1], 10);

        const filtered = q ? favs.filter((t, idx) => {
          if (numTarget !== null && (t.catalogIndex === numTarget || (idx + 1) === numTarget)) return true;
          return t._search.includes(q);
        }) : favs;

        if (numTarget !== null && filtered.length > 1) {
          filtered.sort((a, b) => {
            if (a.catalogIndex === numTarget) return -1;
            if (b.catalogIndex === numTarget) return 1;
            return 0;
          });
        }
        renderTrackList(filtered, true);
      }
    }, 60);
  });

  async function loadAllCatalogs() {
    try {
      ensureDomPool();
      emptyMsgEl.textContent = 'Syncing active repository catalogs...';
      emptyMsgEl.style.display = 'block';
      await window.XMCatalog.fetchRemoteCatalogs();
      const disp = await window.XMCatalog.syncFullCatalog();
      if (window.XMPlaylist && window.XMPlaylist.syncSavedTrackMetadata) {
        window.XMPlaylist.syncSavedTrackMetadata();
      }
      renderedTab = 'archive';
      if (activeTab === 'archive') renderTrackList(disp, true);
    } catch (err) {
      console.error('[XMLibrary]', err);
      emptyMsgEl.textContent = 'Failed to load catalogs: ' + err.message;
      emptyMsgEl.style.display = 'block';
      alert('Catalog Sync Failed: ' + err.message);
    }
  }

  loadAllCatalogs();

  window.XMLibrary = {
    notifyPlaying: (trackId, shouldScroll = true) => {
      currentlyPlayingId = trackId;
      updateActiveCards();
      if (shouldScroll && trackId) scrollToTrack(trackId);
    },
    scrollToPlayingTrack: () => { if (currentlyPlayingId) scrollToTrack(currentlyPlayingId); },
    renderCurrentTab: () => switchTab(activeTab),
    refreshScroller: () => { if (scroller) scroller.refresh(); },
    refreshArchive: async () => {
      await window.XMCatalog.fetchRemoteCatalogs();
      const disp = await window.XMCatalog.syncFullCatalog();
      if (window.XMPlaylist && window.XMPlaylist.syncSavedTrackMetadata) {
        window.XMPlaylist.syncSavedTrackMetadata();
      }
      if (activeTab === 'archive') renderTrackList(disp, true);
    },
    getDisplayCatalog: () => (activeRenderQueue && activeRenderQueue.length > 0) ? activeRenderQueue : window.XMCatalog.getDisplayCatalog(),
    getFullCatalog: () => window.XMCatalog.getFullCatalog(),
    playTrackDirect: playTrack,
    playRandomArchiveTrack,
    jumpToArchiveTrack,
    getFormatBadgeClass: (ext) => window.XMCatalog.getFormatBadgeClass(ext)
  };
})(window);