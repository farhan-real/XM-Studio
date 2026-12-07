/**
 * js/data/playlist/playlistui.js - Playlist detail view, item rendering, and modal collection picker.
 */
(function(window) {
  let currentPlaylistId = null;

  const playlistItemsWrap = document.getElementById('playlistItemsWrap');
  const playlistCreateRow = document.getElementById('playlistCreateRow');
  const playlistDetailToolbar = document.getElementById('playlistDetailToolbar');
  const playlistDetailTitle = document.getElementById('playlistDetailTitle');
  const btnBackPlaylists = document.getElementById('btnBackPlaylists');
  const btnPlayAllPlaylist = document.getElementById('btnPlayAllPlaylist');
  const btnShufflePlaylist = document.getElementById('btnShufflePlaylist');
  const btnAddFromCollection = document.getElementById('btnAddFromCollection');
  const btnExportCurPlaylist = document.getElementById('btnExportCurPlaylist');
  const btnModifyPlaylist = document.getElementById('btnModifyPlaylist');
  const btnDeletePlaylist = document.getElementById('btnDeletePlaylist');
  const inputNewPlaylist = document.getElementById('inputNewPlaylist');
  const btnCreatePlaylist = document.getElementById('btnCreatePlaylist');
  const btnImportPlaylist = document.getElementById('btnImportPlaylist');
  const inputImportPlaylist = document.getElementById('inputImportPlaylist');
  const countBadge = document.getElementById('leftCountBadge');

  const ICON_EXPORT = [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['polyline', { points: '7 10 12 15 17 10' }],
    ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }]
  ];
  const ICON_EDIT = [
    ['path', { d: 'M12 20h9' }],
    ['path', { d: 'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z' }]
  ];
  const ICON_DELETE = [
    ['polyline', { points: '3 6 5 6 21 6' }],
    ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
  ];
  const ICON_CLOSE = [
    ['line', { x1: '18', y1: '6', x2: '6', y2: '18' }],
    ['line', { x1: '6', y1: '6', x2: '18', y2: '18' }]
  ];

  function makeBtn(className, label, onClick) {
    const btn = window.XMModal.el('button', className);
    btn.type = 'button';
    btn.appendChild(window.XMModal.el('span', null, label));
    if (onClick) btn.addEventListener('click', onClick);
    return btn;
  }

  function makeIconBtn(action, titleText, shapes) {
    const btn = window.XMModal.el('button', 'km-btn-icon');
    btn.type = 'button';
    btn.setAttribute('data-action', action);
    btn.title = titleText;
    btn.setAttribute('aria-label', titleText);
    btn.appendChild(window.XMModal.createIcon('t-icon-xs', shapes));
    return btn;
  }

  function closeModal() {
    window.XMModal.close();
  }

  function showPrompt(title, defaultVal, placeholder, onConfirm) {
    const { bodyEl, footerEl, el } = window.XMModal;
    window.XMModal.clearContent();
    const input = el('input', 'modal-input');
    input.type = 'text';
    input.id = 'modalInputBox';
    input.value = defaultVal ? defaultVal : '';
    input.placeholder = placeholder ? placeholder : '';
    input.setAttribute('aria-label', title);
    input.autofocus = true;

    const submit = () => {
      const val = input.value.trim();
      if (val) { closeModal(); onConfirm(val); }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!e.isComposing && e.keyCode !== 229) submit();
      }
    });

    bodyEl.replaceChildren(input);
    footerEl.replaceChildren(
      makeBtn('action-btn action-btn-secondary', 'Cancel', closeModal),
      makeBtn('action-btn', 'Confirm', submit)
    );
    window.XMModal.open(title);
    input.focus();
    input.select();
  }

  function showConfirm(title, message, onConfirm) {
    const { bodyEl, footerEl, el } = window.XMModal;
    window.XMModal.clearContent();
    const msgEl = el('p', 'modal-message', message);
    const cancelBtn = makeBtn('action-btn action-btn-secondary', 'Cancel', closeModal);
    cancelBtn.autofocus = true;
    const confirmBtn = makeBtn('action-btn btn-danger-text', 'Delete', () => {
      closeModal();
      onConfirm();
    });
    bodyEl.replaceChildren(msgEl);
    footerEl.replaceChildren(cancelBtn, confirmBtn);
    window.XMModal.open(title);
  }

  function renderPlaylists() {
    const { el } = window.XMModal;
    playlistCreateRow.classList.remove('hide');
    playlistDetailToolbar.classList.add('hide');
    const playlists = window.XMPlaylist.getPlaylists();
    if (countBadge) countBadge.textContent = `${playlists.length} PLAYLISTS`;
    if (playlists.length === 0) {
      playlistItemsWrap.replaceChildren(el('div', 'library-empty-msg', 'No playlists created yet. Enter a name above to create one.'));
      return;
    }
    const nodes = playlists.map((pl, idx) => {
      const card = el('div', 'playlist-card');
      card.setAttribute('data-pl-idx', String(idx));
      const info = el('div', 'pl-card-info');
      info.append(
        el('span', 'pl-card-title', pl.name),
        el('span', 'pl-card-meta', `${pl.tracks.length} tracks`)
      );
      const actions = el('div', 'pl-card-actions');
      actions.append(
        makeIconBtn('export', 'Export (.json)', ICON_EXPORT),
        makeIconBtn('modify', 'Rename', ICON_EDIT),
        makeIconBtn('delete', 'Delete', ICON_DELETE)
      );
      card.append(info, actions);
      return card;
    });
    playlistItemsWrap.replaceChildren(...nodes);
  }

  function viewPlaylist(plId) {
    const { el } = window.XMModal;
    currentPlaylistId = plId;
    const pl = window.XMPlaylist.getPlaylists().find((p) => p.id === plId);
    if (!pl) return;
    pl.tracks._playlistId = pl.id;
    playlistCreateRow.classList.add('hide');
    playlistDetailToolbar.classList.remove('hide');
    playlistDetailTitle.textContent = pl.name;
    if (pl.tracks.length === 0) {
      playlistItemsWrap.replaceChildren(el('div', 'library-empty-msg', 'Playlist is empty. Click "+ Add" above.'));
      return;
    }
    const isFavFn = window.XMPlaylist.isFavorited;
    const getBadge = window.XMLibrary.getFormatBadgeClass;
    const nodes = pl.tracks.map((track, idx) => {
      const card = el('div', `track-card${isFavFn(track.id) ? ' is-favorite' : ''}`);
      card.setAttribute('data-pl-track-idx', String(idx));
      card.setAttribute('data-track-id', track.id);
      const content = el('div', 'track-card-content');
      const row1 = el('div', 'track-card-row1');
      row1.append(
        el('span', 'track-card-title', track.title),
        el('span', `fmt-badge ${getBadge(track.ext)}`, track.ext)
      );
      const row2 = el('div', 'track-card-row2');
      const actions = el('div', 'track-card-actions');
      actions.appendChild(makeIconBtn('remove-added', 'Remove', ICON_CLOSE));
      row2.append(el('span', 'track-card-artist', track.artist), actions);
      content.append(row1, row2);
      card.append(el('span', 'track-card-num', String(idx + 1)), content);
      return card;
    });
    playlistItemsWrap.replaceChildren(...nodes);
  }

  playlistItemsWrap.addEventListener('click', (e) => {
    const plCard = e.target.closest('.playlist-card');
    if (plCard) {
      const playlists = window.XMPlaylist.getPlaylists();
      const pl = playlists[parseInt(plCard.getAttribute('data-pl-idx'), 10)];
      if (!pl) return;
      const btn = e.target.closest('.km-btn-icon');
      if (btn) {
        e.stopPropagation();
        const act = btn.getAttribute('data-action');
        if (act === 'export') window.XMPlaylist.exportPlaylist(pl.id);
        else if (act === 'modify') showPrompt('RENAME PLAYLIST', pl.name, 'New name...', (nn) => { pl.name = nn; window.XMPlaylist.savePlaylists(playlists); renderPlaylists(); });
        else if (act === 'delete') showConfirm('DELETE PLAYLIST', `Delete "${pl.name}"?`, () => { window.XMPlaylist.savePlaylists(playlists.filter((p) => p.id !== pl.id)); renderPlaylists(); });
      } else viewPlaylist(pl.id);
      return;
    }

    const trCard = e.target.closest('.track-card');
    if (trCard && currentPlaylistId) {
      const idx = parseInt(trCard.getAttribute('data-pl-track-idx'), 10);
      const pls = window.XMPlaylist.getPlaylists();
      const pl = pls.find((p) => p.id === currentPlaylistId);
      if (!pl || !pl.tracks[idx]) return;
      if (e.target.closest('[data-action="remove-added"]')) {
        e.stopPropagation();
        pl.tracks.splice(idx, 1);
        window.XMPlaylist.savePlaylists(pls);
        viewPlaylist(currentPlaylistId);
      } else if (window.XMLibrary && window.XMLibrary.playTrackDirect) {
        pl.tracks._playlistId = pl.id;
        window.XMLibrary.playTrackDirect(pl.tracks[idx], pl.tracks, idx);
      }
    }
  });

  function openAddFromCollectionModal() {
    if (!currentPlaylistId) return;
    const pl = window.XMPlaylist.getPlaylists().find((p) => p.id === currentPlaylistId);
    if (!pl) return;

    const { bodyEl, footerEl, el } = window.XMModal;
    window.XMModal.clearContent();

    const colSearch = el('input', 'modal-input');
    colSearch.type = 'search';
    colSearch.id = 'modalColSearch';
    colSearch.placeholder = 'Filter collection...';
    colSearch.setAttribute('aria-label', 'Filter collection');
    colSearch.autofocus = true;

    const colList = el('div', 'modal-collection-list');
    colList.id = 'modalColList';

    bodyEl.replaceChildren(colSearch, colList);
    footerEl.replaceChildren(makeBtn('action-btn action-btn-secondary', 'Done', closeModal));
    window.XMModal.open(`ADD TO ${pl.name.toUpperCase()}`);

    const fullCatalog = window.XMLibrary.getFullCatalog();
    let currentModalItems = [];

    function renderModalItems(items) {
      currentModalItems = items.slice(0, 100);
      const nodes = currentModalItems.map((t, i) => {
        const item = el('div', 'modal-collection-item');
        const meta = el('div', 'modal-col-meta');
        meta.append(el('div', 'modal-col-title', t.title), el('div', 'modal-col-artist', t.artist));
        const btn = makeBtn('action-btn modal-col-add', '+ Add');
        btn.setAttribute('data-modal-idx', String(i));
        item.append(meta, btn);
        return item;
      });
      colList.replaceChildren(...nodes);
    }

    colList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-modal-idx]');
      if (!btn) return;
      const t = currentModalItems[parseInt(btn.getAttribute('data-modal-idx'), 10)];
      if (!t) return;
      const allPls = window.XMPlaylist.getPlaylists();
      const target = allPls.find((p) => p.id === currentPlaylistId);
      if (target && !target.tracks.some((tr) => tr.id === t.id)) {
        target.tracks.push(window.XMPlaylist.sanitizeTrackForStorage(t));
        window.XMPlaylist.savePlaylists(allPls);
        btn.querySelector('span').textContent = 'Added';
        viewPlaylist(currentPlaylistId);
      }
    });

    renderModalItems(fullCatalog);
    colSearch.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      renderModalItems(q ? fullCatalog.filter((t) => t._search.includes(q)) : fullCatalog);
    });
  }

  function openPlaylistPicker(track) {
    const { bodyEl, footerEl, el } = window.XMModal;
    window.XMModal.clearContent();
    const pls = window.XMPlaylist.getPlaylists();
    if (pls.length === 0) {
      bodyEl.replaceChildren(el('div', 'library-empty-msg', 'No playlists exist yet. Create one in the Playlists tab.'));
      footerEl.replaceChildren(makeBtn('action-btn', 'Close', closeModal));
      window.XMModal.open('ADD TO PLAYLIST');
      return;
    }
    const listEl = el('div', 'modal-collection-list');
    pls.forEach((p, i) => {
      const btn = el('button', 'action-btn modal-pl-btn');
      btn.type = 'button';
      btn.setAttribute('data-pl-idx', String(i));
      btn.append(el('span', null, p.name), el('span', 'badge modal-pl-count', String(p.tracks.length)));
      listEl.appendChild(btn);
    });
    bodyEl.replaceChildren(listEl);
    footerEl.replaceChildren(makeBtn('action-btn action-btn-secondary', 'Cancel', closeModal));
    window.XMModal.open('ADD TO PLAYLIST');

    bodyEl.onclick = (e) => {
      const btn = e.target.closest('[data-pl-idx]');
      if (!btn) return;
      const idx = parseInt(btn.getAttribute('data-pl-idx'), 10);
      const target = pls[idx];
      if (target && !target.tracks.some((t) => t.id === track.id)) {
        target.tracks.push(window.XMPlaylist.sanitizeTrackForStorage(track));
        window.XMPlaylist.savePlaylists(pls);
      }
      bodyEl.onclick = null;
      closeModal();
    };
  }

  function createPlaylistFromInput() {
    const name = inputNewPlaylist.value.trim();
    if (!name) return;
    const pls = window.XMPlaylist.getPlaylists();
    pls.push({ id: `pl_${Date.now()}`, name, tracks: [] });
    window.XMPlaylist.savePlaylists(pls);
    inputNewPlaylist.value = '';
    renderPlaylists();
  }

  btnAddFromCollection.addEventListener('click', openAddFromCollectionModal);
  if (btnExportCurPlaylist) btnExportCurPlaylist.addEventListener('click', () => { if (currentPlaylistId) window.XMPlaylist.exportPlaylist(currentPlaylistId); });
  btnCreatePlaylist.addEventListener('click', createPlaylistFromInput);
  inputNewPlaylist.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.isComposing && e.keyCode !== 229) createPlaylistFromInput();
    }
  });
  if (btnImportPlaylist && inputImportPlaylist) {
    btnImportPlaylist.addEventListener('click', () => inputImportPlaylist.click());
    inputImportPlaylist.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) { window.XMPlaylist.importPlaylist(e.target.files[0]); inputImportPlaylist.value = ''; }
    });
  }
  btnBackPlaylists.addEventListener('click', renderPlaylists);
  btnPlayAllPlaylist.addEventListener('click', () => {
    if (!currentPlaylistId) return;
    const pl = window.XMPlaylist.getPlaylists().find((p) => p.id === currentPlaylistId);
    if (pl && pl.tracks.length > 0 && window.XMLibrary.playTrackDirect) {
      pl.tracks._playlistId = pl.id;
      window.XMLibrary.playTrackDirect(pl.tracks[0], pl.tracks, 0);
    }
  });
  if (btnShufflePlaylist) {
    btnShufflePlaylist.addEventListener('click', () => {
      if (!currentPlaylistId) return;
      const pl = window.XMPlaylist.getPlaylists().find((p) => p.id === currentPlaylistId);
      if (!pl || pl.tracks.length === 0 || !window.XMLibrary.playTrackDirect) return;
      pl.tracks._playlistId = pl.id;

      const isPlayable = (t) => window.XMMeta && window.XMMeta.isSupportedFormat ? window.XMMeta.isSupportedFormat(t) : true;
      const playableIndices = [];
      for (let i = 0; i < pl.tracks.length; i++) {
        if (isPlayable(pl.tracks[i])) playableIndices.push(i);
      }
      if (playableIndices.length === 0) {
        alert('Playlist Error: No supported playable tracks in this playlist.');
        return;
      }

      if (window.XMQueue && window.XMQueue.playMode !== 'shuffle') {
        window.XMQueue.setPlayMode('shuffle');
      }
      const s = playableIndices[Math.floor(Math.random() * playableIndices.length)];
      window.XMLibrary.playTrackDirect(pl.tracks[s], pl.tracks, s);
    });
  }
  btnModifyPlaylist.addEventListener('click', () => {
    if (currentPlaylistId) {
      const pls = window.XMPlaylist.getPlaylists();
      const pl = pls.find((p) => p.id === currentPlaylistId);
      if (pl) showPrompt('RENAME PLAYLIST', pl.name, 'New name...', (nn) => { pl.name = nn; window.XMPlaylist.savePlaylists(pls); viewPlaylist(currentPlaylistId); });
    }
  });
  btnDeletePlaylist.addEventListener('click', () => {
    if (currentPlaylistId) {
      showConfirm('DELETE PLAYLIST', 'Delete this playlist?', () => {
        window.XMPlaylist.savePlaylists(window.XMPlaylist.getPlaylists().filter((p) => p.id !== currentPlaylistId));
        renderPlaylists();
      });
    }
  });

  window.XMPlaylistUI = {
    renderPlaylists,
    viewPlaylist,
    openPlaylistPicker,
    showPrompt,
    showConfirm,
    closeModal
  };
})(window);
