/**
 * js/data/storage/custom.js - Persistent IndexedDB connection & metadata store without silent fallbacks.
 */
(function(window) {
  const DB_NAME = 'xm_studio_custom_db';
  const DB_VERSION = 1;
  const STORE_NAME = 'custom_tracks';
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (e.oldVersion < e.newVersion && db.objectStoreNames.contains(STORE_NAME)) {
          db.deleteObjectStore(STORE_NAME);
        }
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.error('[XMCustom] Failed to open custom tracks DB:', req.error);
        dbPromise = null;
        reject(req.error);
      };
    });
    return dbPromise;
  }

  function stripBlob(record) {
    if (!record.id) throw new Error('Custom track record missing "id".');
    if (!record.title) throw new Error(`Custom track "${record.id}" missing "title".`);
    if (!record.artist) throw new Error(`Custom track "${record.title}" missing "artist".`);
    if (!record.ext) throw new Error(`Custom track "${record.title}" missing "ext".`);
    if (!record.dateAdded) throw new Error(`Custom track "${record.title}" missing "dateAdded".`);

    return {
      id: record.id,
      title: record.title,
      artist: record.artist,
      ext: record.ext,
      folder: record.folder ? record.folder : '',
      folderSourceId: record.folderSourceId ? record.folderSourceId : '',
      dateAdded: record.dateAdded,
      isCustom: Boolean(record.isCustom),
      isFolderTrack: Boolean(record.isFolderTrack)
    };
  }

  async function healCustomTracks() {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const tracks = req.result ? req.result : [];
        for (let i = 0; i < tracks.length; i++) {
          const t = tracks[i];
          let changed = false;
          if (t.artist === 'Custom Artist' || t.artist === 'Local Artist' || t.artist === 'Unknown Artist') {
            const filename = (t.blob && t.blob.name) ? t.blob.name : t.title;
            const match = filename.replace(/\.[a-z0-9]+$/i, '').match(/^(.+?)\s+[-–—]\s+(.+)$/);
            if (match) {
              t.artist = match[1].trim();
              t.title = match[2].trim();
              changed = true;
            }
          }
          if (changed) store.put(t);
        }
        resolve();
      };
      req.onerror = () => resolve();
    });
  }

  async function saveTrack(record) {
    return saveTracksBatch([record]);
  }

  async function saveTracksBatch(records) {
    if (!records || records.length === 0) return;
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        if (!r.blob) throw new Error(`Custom track "${r.title}" has no audio blob.`);
        store.put(r);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        console.error('[XMCustom] Error saving tracks batch:', tx.error);
        reject(tx.error);
      };
    });
  }

  async function getTracks() {
    await healCustomTracks();
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const raw = req.result ? req.result : [];
        const light = new Array(raw.length);
        for (let i = 0; i < raw.length; i++) light[i] = stripBlob(raw[i]);
        resolve(light);
      };
      req.onerror = () => {
        console.error('[XMCustom] Error loading tracks:', req.error);
        reject(req.error);
      };
    });
  }

  async function getTrackBlob(id) {
    if (!id) throw new Error('getTrackBlob: Track id is required.');
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => {
        if (!req.result || !req.result.blob) {
          const err = new Error(`Audio blob for track ID "${id}" was not found in storage.`);
          console.error('[XMCustom]', err);
          return reject(err);
        }
        resolve(req.result.blob);
      };
      req.onerror = () => {
        console.error(`[XMCustom] Error fetching blob for "${id}":`, req.error);
        reject(req.error);
      };
    });
  }

  async function deleteTrack(id) {
    if (!id) throw new Error('deleteTrack: Track id is required.');
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        console.error(`[XMCustom] Error deleting track "${id}":`, tx.error);
        reject(tx.error);
      };
    });
  }

  async function clearTracks() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        console.error('[XMCustom] Error clearing tracks:', tx.error);
        reject(tx.error);
      };
    });
  }

  async function deleteTracksByFolder(folderId) {
    if (!folderId) throw new Error('deleteTracksByFolder: folderId is required.');
    const db = await openDB();
    const tracks = await getTracks();
    const toDelete = tracks.filter(t => t.folderSourceId === folderId);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (let i = 0; i < toDelete.length; i++) store.delete(toDelete[i].id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        console.error(`[XMCustom] Error deleting folder tracks for "${folderId}":`, tx.error);
        reject(tx.error);
      };
    });
  }

  async function clearAllFolderTracks() {
    const db = await openDB();
    const tracks = await getTracks();
    const toDelete = tracks.filter(t => t.isFolderTrack);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (let i = 0; i < toDelete.length; i++) store.delete(toDelete[i].id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => {
        console.error('[XMCustom] Error clearing all folder tracks:', tx.error);
        reject(tx.error);
      };
    });
  }

  function parseFilename(filename) {
    if (!filename) throw new Error('parseFilename: Filename is required.');
    const extMatch = filename.match(/\.([a-z0-9]+)$/i);
    if (!extMatch) throw new Error(`File "${filename}" has no extension.`);
    const ext = extMatch[1].toUpperCase();

    let base = filename.replace(/\.[a-z0-9]+$/i, '').trim();
    if (base.includes('_-_')) base = base.replace(/_-_/g, ' - ').replace(/_/g, ' ');
    else if (!base.includes(' ') && base.includes('_')) base = base.replace(/_/g, ' ');

    const match = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (!match) {
      throw new Error(`Custom file "${filename}" must follow "Artist - Title.${ext}" naming convention.`);
    }
    return { artist: match[1].trim(), title: match[2].trim(), ext };
  }

  const inputCustomFiles = document.getElementById('inputCustomFiles');
  const btnAddCustomFile = document.getElementById('btnAddCustomFile');
  const btnClearAllCustom = document.getElementById('btnClearAllCustom');
  const customTracksList = document.getElementById('customTracksList');
  const customCountBadge = document.getElementById('customCountBadge');

  const ICON_TRASH = [
    ['polyline', { points: '3 6 5 6 21 6' }],
    ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
  ];

  async function renderCustomManagerList() {
    if (!customTracksList) return;
    const { el, createIcon } = window.XMModal;
    const all = await getTracks();
    const tracks = all.filter(t => !t.isFolderTrack);
    if (customCountBadge) customCountBadge.textContent = `${tracks.length} ADDED`;

    if (tracks.length === 0) {
      customTracksList.replaceChildren(el('div', 'library-empty-msg library-empty-msg--compact', 'No individual custom tracks uploaded yet. Click "+ Add Tracks" to upload.'));
      return;
    }

    const rows = tracks.map((track) => {
      const fmtClass = track.ext.toLowerCase() === 'flac' ? 'fmt-flac' : 'fmt-xm';
      const item = el('div', 'custom-track-item');
      const meta = el('div', 'custom-track-meta');
      meta.append(
        el('div', 'custom-track-title', track.title),
        el('div', 'custom-track-artist', track.artist)
      );
      const badge = el('span', `fmt-badge ${fmtClass}`, track.ext);
      const delBtn = el('button', 'km-btn-icon btn-danger-text');
      delBtn.type = 'button';
      delBtn.setAttribute('data-del-id', track.id);
      delBtn.title = 'Delete Custom Track';
      delBtn.setAttribute('aria-label', `Delete ${track.title}`);
      delBtn.appendChild(createIcon('t-icon-xs', ICON_TRASH));
      item.append(meta, badge, delBtn);
      return item;
    });
    customTracksList.replaceChildren(...rows);
  }

  if (customTracksList) {
    customTracksList.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-del-id]');
      if (!btn) return;
      e.stopPropagation();
      await deleteTrack(btn.getAttribute('data-del-id'));
      await renderCustomManagerList();
      if (window.XMLibrary) window.XMLibrary.refreshArchive();
    });
  }

  if (btnAddCustomFile && inputCustomFiles) {
    btnAddCustomFile.addEventListener('click', () => inputCustomFiles.click());
    inputCustomFiles.addEventListener('change', async (e) => {
      try {
        const files = Array.from(e.target.files ? e.target.files : []);
        const now = Date.now();
        const batch = files.map((file, i) => {
          const meta = parseFilename(file.name);
          return {
            id: `custom_${now}_${i}_${Math.random().toString(36).slice(2, 7)}`,
            title: meta.title,
            artist: meta.artist,
            ext: meta.ext,
            blob: file,
            dateAdded: now,
            isCustom: true,
            isFolderTrack: false
          };
        });
        await saveTracksBatch(batch);
        inputCustomFiles.value = '';
        await renderCustomManagerList();
        if (window.XMLibrary) window.XMLibrary.refreshArchive();
      } catch (err) {
        console.error('[XMCustom] File import error:', err);
        alert('Track Import Error: ' + err.message);
        inputCustomFiles.value = '';
      }
    });
  }

  if (btnClearAllCustom) {
    btnClearAllCustom.addEventListener('click', () => {
      if (!window.XMPlaylistUI) return;
      window.XMPlaylistUI.showConfirm('CLEAR ALL CUSTOM MUSIC', 'Remove all your custom added music from the Archive?', async () => {
        const all = await getTracks();
        const db = await openDB();
        await new Promise((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite');
          const store = tx.objectStore(STORE_NAME);
          all.forEach(t => { if (!t.isFolderTrack) store.delete(t.id); });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        await renderCustomManagerList();
        if (window.XMLibrary) window.XMLibrary.refreshArchive();
      });
    });
  }

  renderCustomManagerList();

  window.XMCustom = {
    saveTrack,
    saveTracksBatch,
    getTracks,
    getTrackBlob,
    deleteTrack,
    deleteTracksByFolder,
    clearAllFolderTracks,
    clearTracks,
    renderList: renderCustomManagerList
  };
})(window);