/**
 * js/data/storage/cache.js - Persistent IndexedDB cache with automatic stale record eviction.
 */
(function(window) {
  const DB_NAME = 'xm_studio_cache_db';
  const DB_VERSION = 8;
  const STORE_NAME = 'compiled_songs';
  const META_STORE = 'compiled_meta';
  const MAX_GLOBAL_ITEMS = 35;
  const MAX_PER_PLAYLIST = 10;
  const MAX_ACTIVE_PLAYLISTS = 3;
  const MAX_RAM_ITEMS = 4;
  const CURRENT_VIS_FPS = 15;

  const metaCache = new Map();
  const ramCache = new Map();
  let dbPromise = null;

  function setRamEntry(key, entry) {
    ramCache.delete(key);
    ramCache.set(key, entry);
    while (ramCache.size > MAX_RAM_ITEMS) {
      const oldestKey = ramCache.keys().next().value;
      ramCache.delete(oldestKey);
    }
  }

  function isStaleEngine(engine, ext) {
    if (!engine) return true;
    const e = engine.trim().toUpperCase();
    const cleanExt = (ext ? ext : '').replace(/^\./, '').toUpperCase();
    return e === cleanExt || e === 'NONE' || e === 'AUDIO' || e === 'MP3' || e === 'WAV' || e === 'TRACKER';
  }

  function getRecentPlaylists() {
    try {
      const list = JSON.parse(localStorage.getItem('xm_recent_playlists'));
      return Array.isArray(list) ? list : [];
    } catch (err) {
      console.error('[XMCache] Corrupted recent playlists storage:', err);
      return [];
    }
  }

  function touchRecentPlaylist(playlistId) {
    if (!playlistId || playlistId === 'catalog' || playlistId === 'queue') return;
    let list = getRecentPlaylists().filter((id) => id !== playlistId);
    list.unshift(playlistId);
    if (list.length > MAX_ACTIVE_PLAYLISTS) {
      list = list.slice(0, MAX_ACTIVE_PLAYLISTS);
    }
    localStorage.setItem('xm_recent_playlists', JSON.stringify(list));
  }

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        const err = new Error('IndexedDB is not available in current environment.');
        console.error('[XMCache]', err);
        return reject(err);
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (e.oldVersion < e.newVersion) {
          if (db.objectStoreNames.contains(STORE_NAME)) db.deleteObjectStore(STORE_NAME);
          if (db.objectStoreNames.contains(META_STORE)) db.deleteObjectStore(META_STORE);
        }
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(META_STORE)) {
          const meta = db.createObjectStore(META_STORE, { keyPath: 'id' });
          meta.createIndex('timestamp', 'timestamp', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        console.error('[XMCache] Failed to open IndexedDB:', req.error);
        dbPromise = null;
        reject(req.error);
      };
    });
    return dbPromise;
  }

  function enforceQuotas(db) {
    if (!db) return;
    try {
      const tx = db.transaction([META_STORE, STORE_NAME], 'readwrite');
      const metaStore = tx.objectStore(META_STORE);
      const blobStore = tx.objectStore(STORE_NAME);
      const req = metaStore.getAll();
      req.onsuccess = () => {
        const records = req.result ? req.result : [];
        if (records.length === 0) return;

        const activePlaylists = new Set(getRecentPlaylists());
        const toDelete = new Set();

        if (activePlaylists.size > 0) {
          for (let i = 0; i < records.length; i++) {
            const r = records[i];
            if (r.playlistId && !activePlaylists.has(r.playlistId) && r.playlistId !== 'favorites' && r.playlistId !== 'archive') {
              toDelete.add(r.id);
            }
          }
        }

        const byPlaylist = new Map();
        for (let i = 0; i < records.length; i++) {
          const r = records[i];
          if (toDelete.has(r.id)) continue;
          const pid = r.playlistId ? r.playlistId : '__general__';
          if (!byPlaylist.has(pid)) byPlaylist.set(pid, []);
          byPlaylist.get(pid).push(r);
        }

        for (const [pid, list] of byPlaylist.entries()) {
          if (pid !== '__general__' && list.length > MAX_PER_PLAYLIST) {
            list.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
            const excess = list.length - MAX_PER_PLAYLIST;
            for (let j = 0; j < excess; j++) toDelete.add(list[j].id);
          }
        }

        const remaining = records.filter((r) => !toDelete.has(r.id));
        if (remaining.length > MAX_GLOBAL_ITEMS) {
          remaining.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
          const excess = remaining.length - MAX_GLOBAL_ITEMS;
          for (let j = 0; j < excess; j++) toDelete.add(remaining[j].id);
        }

        toDelete.forEach((id) => {
          metaCache.delete(id);
          ramCache.delete(id);
          metaStore.delete(id);
          blobStore.delete(id);
        });
      };
      req.onerror = () => console.error('[XMCache] Enforce quotas transaction failed:', req.error);
    } catch (err) {
      console.error('[XMCache] Failed during quota enforcement:', err);
    }
  }

  async function init() {
    try {
      const db = await openDB();
      if (!db) return;
      const tx = db.transaction([META_STORE, STORE_NAME], 'readwrite');
      const metaStore = tx.objectStore(META_STORE);
      const blobStore = tx.objectStore(STORE_NAME);
      const req = metaStore.getAll();
      req.onsuccess = () => {
        const items = req.result ? req.result : [];
        items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
        metaCache.clear();
        ramCache.clear();

        const validMeta = [];
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.visFps === CURRENT_VIS_FPS && !isStaleEngine(item.engine, item.format) && validMeta.length < MAX_GLOBAL_ITEMS) {
            validMeta.push(item);
            metaCache.set(item.id, item);
          } else {
            metaStore.delete(item.id);
            blobStore.delete(item.id);
          }
        }
        if (validMeta.length === 0) return;

        // Only hydrate the most recent entries into RAM to keep Android RSS low and avoid lmkd eviction.
        const preloadCount = Math.min(MAX_RAM_ITEMS, validMeta.length);
        const rTx = db.transaction(STORE_NAME, 'readonly');
        const rStore = rTx.objectStore(STORE_NAME);
        for (let i = 0; i < preloadCount; i++) {
          const meta = validMeta[i];
          const bReq = rStore.get(meta.id);
          bReq.onsuccess = () => {
            const payload = bReq.result;
            if (!payload || !payload.blob || !payload.visData) return;
            setRamEntry(meta.id, {
              blob: payload.blob,
              ext: meta.format,
              visData: payload.visData,
              visFps: meta.visFps,
              duration: meta.duration,
              playlistId: meta.playlistId,
              engine: meta.engine,
              channels: meta.channels
            });
          };
        }
      };
      req.onerror = () => console.error('[XMCache] Error loading cache entries on init:', req.error);
    } catch (err) {
      console.error('[XMCache] Init failed:', err);
    }
  }

  function has(trackId, format) {
    const key = `${trackId}_${format.toLowerCase()}`;
    return ramCache.has(key) || metaCache.has(key);
  }

  function touchLru(key) {
    openDB().then((db) => {
      if (!db) return;
      const tx = db.transaction(META_STORE, 'readwrite');
      const metaStore = tx.objectStore(META_STORE);
      const getReq = metaStore.get(key);
      getReq.onsuccess = () => {
        const record = getReq.result;
        if (record) {
          record.timestamp = Date.now();
          metaStore.put(record);
        }
      };
    }).catch((err) => console.error('[XMCache] Error updating LRU timestamp:', err));
  }

  function get(trackId, format) {
    const key = `${trackId}_${format.toLowerCase()}`;
    const item = ramCache.get(key);
    if (item) {
      if (item.visFps !== CURRENT_VIS_FPS || isStaleEngine(item.engine, item.ext)) {
        clearKey(trackId, format);
        return null;
      }
      setRamEntry(key, item);
      touchLru(key);
      return item;
    }
    return null;
  }

  async function getAsync(trackId, format) {
    const syncHit = get(trackId, format);
    if (syncHit) return syncHit;
    const key = `${trackId}_${format.toLowerCase()}`;
    const meta = metaCache.get(key);
    if (!meta) return null;
    if (meta.visFps !== CURRENT_VIS_FPS || isStaleEngine(meta.engine, meta.format)) {
      clearKey(trackId, format);
      return null;
    }
    try {
      const db = await openDB();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => {
          const payload = req.result;
          if (!payload || !payload.blob || !payload.visData) {
            clearKey(trackId, format);
            resolve(null);
            return;
          }
          const entry = {
            blob: payload.blob,
            ext: meta.format,
            visData: payload.visData,
            visFps: meta.visFps,
            duration: meta.duration,
            playlistId: meta.playlistId,
            engine: meta.engine,
            channels: meta.channels
          };
          setRamEntry(key, entry);
          touchLru(key);
          resolve(entry);
        };
        req.onerror = () => resolve(null);
      });
    } catch (err) {
      console.error('[XMCache] Async read failed:', err);
      return null;
    }
  }

  function trimRam(keepTrackId) {
    for (const key of Array.from(ramCache.keys())) {
      if (!keepTrackId || !key.startsWith(`${keepTrackId}_`)) {
        ramCache.delete(key);
      }
    }
  }

  function clearKey(trackId, format) {
    const key = `${trackId}_${format.toLowerCase()}`;
    metaCache.delete(key);
    ramCache.delete(key);
    openDB().then((db) => {
      if (!db) return;
      const tx = db.transaction([META_STORE, STORE_NAME], 'readwrite');
      tx.objectStore(META_STORE).delete(key);
      tx.objectStore(STORE_NAME).delete(key);
    }).catch((err) => console.error('[XMCache] Clear key error:', err));
  }

  async function set(trackId, format, blob, visData, visFps, duration, playlistId, engine, channels) {
    if (!trackId || !blob) throw new Error(`Invalid cache set parameters: trackId="${trackId}".`);
    const fmt = format.toLowerCase();
    const key = `${trackId}_${fmt}`;
    if (playlistId) touchRecentPlaylist(playlistId);

    const entry = {
      blob,
      ext: fmt,
      visData: visData instanceof Uint8Array ? visData : new Uint8Array(visData),
      visFps: visFps,
      duration: duration,
      playlistId: playlistId ? playlistId : null,
      engine: engine,
      channels: channels
    };

    setRamEntry(key, entry);
    const metaRecord = {
      id: key,
      trackId,
      format: fmt,
      visFps: entry.visFps,
      duration: entry.duration,
      playlistId: entry.playlistId,
      engine: entry.engine,
      channels: entry.channels,
      timestamp: Date.now()
    };
    metaCache.set(key, metaRecord);

    try {
      const db = await openDB();
      if (!db) return;
      const tx = db.transaction([STORE_NAME, META_STORE], 'readwrite');
      tx.objectStore(STORE_NAME).put({ id: key, blob, visData: entry.visData });
      tx.objectStore(META_STORE).put(metaRecord);
      tx.oncomplete = () => enforceQuotas(db);
      tx.onerror = () => console.error('[XMCache] Error persisting record to IndexedDB:', tx.error);
    } catch (err) {
      console.error('[XMCache] Set transaction failure:', err);
    }
  }

  function clear() {
    metaCache.clear();
    ramCache.clear();
    openDB().then((db) => {
      if (!db) return;
      const tx = db.transaction([META_STORE, STORE_NAME], 'readwrite');
      tx.objectStore(META_STORE).clear();
      tx.objectStore(STORE_NAME).clear();
    }).catch((err) => console.error('[XMCache] Clear cache error:', err));
  }

  window.XMCache = { init, get, getAsync, has, set, clear, clearKey, trimRam, isStaleEngine, MAX_PER_PLAYLIST, MAX_GLOBAL_ITEMS };
})(window);