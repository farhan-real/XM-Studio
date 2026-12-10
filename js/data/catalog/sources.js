/**
 * js/data/catalog/sources.js - Multi-repository aggregator and local folder directory manager without silent fallbacks.
 */
(function(window) {
  const DEFAULT_REPO = { id: 'repo_default', name: 'Default Repository', url: 'https://farhan-real.github.io/XM-Music/', enabled: true, isDefault: true, trackCount: 0 };
  const getSupportedExts = () => window.XMMeta ? Array.from(window.XMMeta.SUPPORTED_EXTS, (e) => '.' + e) : ['.xm', '.mod', '.it', '.s3m'];

  function getRepos() {
    const raw = localStorage.getItem('xm_remote_repos');
    if (raw) {
      const saved = JSON.parse(raw);
      if (Array.isArray(saved) && saved.length > 0) return saved;
      throw new Error('Corrupted remote repositories list stored in localStorage.');
    }
    return [DEFAULT_REPO];
  }

  function saveRepos(repos) { localStorage.setItem('xm_remote_repos', JSON.stringify(repos)); }

  function getFolderSources() {
    const raw = localStorage.getItem('xm_local_folder_sources');
    if (!raw) return [];
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved)) throw new Error('Corrupted local folder sources in localStorage.');
    return saved.map(f => ({ ...f, enabled: f.enabled !== false }));
  }

  function saveFolderSources(sources) { localStorage.setItem('xm_local_folder_sources', JSON.stringify(sources)); }

  function normalizeUrl(url) {
    if (!url || typeof url !== 'string') throw new Error('Repository URL is required.');
    let clean = url.trim();
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) clean = 'https://' + clean;
    if (!clean.endsWith('/')) clean += '/';
    return clean;
  }

  const inputNewRepoUrl = document.getElementById('inputNewRepoUrl');
  const btnAddRepo = document.getElementById('btnAddRepo');
  const btnSyncAllRepos = document.getElementById('btnSyncAllRepos');
  const btnResetRepos = document.getElementById('btnResetRepos');
  const remoteReposList = document.getElementById('remoteReposList');
  const reposCountBadge = document.getElementById('reposCountBadge');
  const repoStatusMsg = document.getElementById('repoStatusMsg');
  const inputLocalFolder = document.getElementById('inputLocalFolder');
  const btnAddFolderSource = document.getElementById('btnAddFolderSource');
  const btnClearFolders = document.getElementById('btnClearFolders');
  const folderSourcesList = document.getElementById('folderSourcesList');
  const folderCountBadge = document.getElementById('folderCountBadge');
  const folderStatusMsg = document.getElementById('folderStatusMsg');

  const ICON_TRASH = [
    ['polyline', { points: '3 6 5 6 21 6' }],
    ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }]
  ];

  function renderRemoteReposList() {
    if (!remoteReposList) return;
    const { el, createIcon } = window.XMModal;
    const repos = getRepos();
    if (reposCountBadge) reposCountBadge.textContent = `${repos.filter(r => r.enabled).length} ACTIVE`;
    const rows = repos.map((repo) => {
      const row = el('div', 'source-item-row');
      const label = el('label', 'source-item-info source-item-label');
      const title = el('div', 'source-item-title', repo.name);
      if (repo.isDefault) {
        title.append(' ', el('span', 'badge badge-inline-tag', 'DEFAULT'));
      }
      label.append(title, el('div', 'source-item-sub', repo.url));

      const actions = el('div', 'source-item-actions');
      const toggle = el('input', 'source-toggle');
      toggle.type = 'checkbox';
      toggle.setAttribute('data-toggle-repo', repo.id);
      toggle.checked = Boolean(repo.enabled);
      toggle.title = 'Toggle active status';
      toggle.setAttribute('aria-label', `Enable ${repo.name}`);
      actions.appendChild(toggle);

      if (!repo.isDefault) {
        const delBtn = el('button', 'km-btn-icon btn-danger-text');
        delBtn.type = 'button';
        delBtn.setAttribute('data-del-repo', repo.id);
        delBtn.title = 'Remove repository';
        delBtn.setAttribute('aria-label', `Remove ${repo.name}`);
        delBtn.appendChild(createIcon('t-icon-xs', ICON_TRASH));
        actions.appendChild(delBtn);
      }

      row.append(label, actions);
      return row;
    });
    remoteReposList.replaceChildren(...rows);
  }

  if (remoteReposList) {
    remoteReposList.addEventListener('change', (e) => {
      const toggle = e.target.closest('[data-toggle-repo]');
      if (!toggle) return;
      const repos = getRepos();
      const target = repos.find(r => r.id === toggle.getAttribute('data-toggle-repo'));
      if (target) {
        target.enabled = toggle.checked;
        saveRepos(repos);
        renderRemoteReposList();
        if (window.XMLibrary) window.XMLibrary.refreshArchive();
      }
    });
    remoteReposList.addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-del-repo]');
      if (!delBtn) return;
      e.stopPropagation();
      const id = delBtn.getAttribute('data-del-repo');
      saveRepos(getRepos().filter(r => r.id !== id));
      renderRemoteReposList();
      if (window.XMLibrary) window.XMLibrary.refreshArchive();
    });
  }

  function renderFolderSourcesList() {
    if (!folderSourcesList) return;
    const { el, createIcon } = window.XMModal;
    const folders = getFolderSources();
    if (folderCountBadge) folderCountBadge.textContent = `${folders.filter(f => f.enabled !== false).length} ACTIVE`;
    if (folders.length === 0) {
      folderSourcesList.replaceChildren(el('div', 'library-empty-msg library-empty-msg--compact', 'No local folders mounted. Click "+ Add Local Folder" to select a folder.'));
      return;
    }
    const rows = folders.map((folder) => {
      const row = el('div', 'source-item-row');
      const label = el('label', 'source-item-info source-item-label');
      label.append(
        el('div', 'source-item-title', folder.name),
        el('div', 'source-item-sub', `${folder.trackCount} tracks • ${new Date(folder.dateAdded).toLocaleDateString()}`)
      );
      const actions = el('div', 'source-item-actions');
      const toggle = el('input', 'source-toggle');
      toggle.type = 'checkbox';
      toggle.setAttribute('data-toggle-folder', folder.id);
      toggle.checked = folder.enabled !== false;
      toggle.title = 'Toggle folder active status';
      toggle.setAttribute('aria-label', `Enable folder ${folder.name}`);

      const delBtn = el('button', 'km-btn-icon btn-danger-text');
      delBtn.type = 'button';
      delBtn.setAttribute('data-del-folder', folder.id);
      delBtn.title = 'Unmount local folder';
      delBtn.setAttribute('aria-label', `Unmount folder ${folder.name}`);
      delBtn.appendChild(createIcon('t-icon-xs', ICON_TRASH));

      actions.append(toggle, delBtn);
      row.append(label, actions);
      return row;
    });
    folderSourcesList.replaceChildren(...rows);
  }

  if (folderSourcesList) {
    folderSourcesList.addEventListener('change', (e) => {
      const toggle = e.target.closest('[data-toggle-folder]');
      if (!toggle) return;
      const folders = getFolderSources();
      const target = folders.find(f => f.id === toggle.getAttribute('data-toggle-folder'));
      if (target) {
        target.enabled = toggle.checked;
        saveFolderSources(folders);
        renderFolderSourcesList();
        if (window.XMLibrary) window.XMLibrary.refreshArchive();
      }
    });
    folderSourcesList.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-del-folder]');
      if (!btn) return;
      e.stopPropagation();
      const folderId = btn.getAttribute('data-del-folder');
      if (window.XMCustom && window.XMCustom.deleteTracksByFolder) {
        await window.XMCustom.deleteTracksByFolder(folderId);
      }
      saveFolderSources(getFolderSources().filter(f => f.id !== folderId));
      renderFolderSourcesList();
      if (window.XMLibrary) window.XMLibrary.refreshArchive();
    });
  }

  async function fetchRemoteCatalogs() {
    const repos = getRepos().filter(r => r.enabled);
    const allTracks = [];
    const syncErrors = [];

    await Promise.all(repos.map(async (repo) => {
      try {
        const url = `${repo.url.replace(/\/+$/, '')}/tracks.json`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status} retrieving tracks.json`);
        const data = await res.json();
        if (!Array.isArray(data)) throw new Error('Repository catalog tracks.json is not an array.');
        const cleanBase = repo.url.replace(/\/+$/, '') + '/';

        for (let i = 0; i < data.length; i++) {
          const t = data[i];
          if (!t.path) throw new Error(`Track index ${i} in "${repo.name}" is missing "path".`);
          const cleanPath = t.path.replace(/^\/+/, '');
          const extMatch = cleanPath.match(/\.([a-z0-9]+)$/i);
          const ext = t.ext ? t.ext.toUpperCase() : (extMatch ? extMatch[1].toUpperCase() : null);
          if (!ext) throw new Error(`Track "${cleanPath}" in "${repo.name}" has no identifiable extension.`);

          let title = t.title ? t.title.trim() : (t.name ? t.name.trim() : '');
          let artist = t.artist ? t.artist.trim() : (t.author ? t.author.trim() : '');
          if (!title || !artist) {
            const parsed = window.XMMeta.parseTrackInfo(cleanPath.split('/').pop(), {});
            if (!title) title = parsed.title;
            if (!artist) artist = parsed.artist;
          }
          if (!title) throw new Error(`Track index ${i} in "${repo.name}" is missing title.`);
          if (!artist) throw new Error(`Track "${title}" in "${repo.name}" is missing artist.`);

          const folder = t.folder ? t.folder : (cleanPath.includes('/') ? cleanPath.split('/')[0] : 'Root');
          allTracks.push({
            id: `${repo.id}_${cleanPath}`,
            title,
            artist,
            ext,
            path: cleanPath,
            url: cleanPath.startsWith('http://') || cleanPath.startsWith('https://') ? cleanPath : cleanBase + encodeURI(cleanPath),
            repoId: repo.id,
            repoName: repo.name,
            folder
          });
        }
        repo.trackCount = data.length;
      } catch (err) {
        repo.trackCount = 0;
        console.error(`[XMSources] Failed to sync repo ${repo.name}:`, err);
        syncErrors.push(`${repo.name}: ${err.message}`);
      }
    }));

    if (syncErrors.length > 0) {
      const errMsg = `Repository sync failures:\n${syncErrors.join('\n')}`;
      if (repoStatusMsg) repoStatusMsg.textContent = errMsg;
      alert(errMsg);
    } else if (repoStatusMsg) {
      repoStatusMsg.textContent = `Synced ${repos.length} active repos (${allTracks.length} tracks).`;
      setTimeout(() => { if (repoStatusMsg) repoStatusMsg.textContent = ''; }, 4000);
    }
    return allTracks;
  }

  function parseFilename(filename) {
    if (!filename) throw new Error('Filename is required for parsing.');
    const extMatch = filename.match(/\.([a-z0-9]+)$/i);
    if (!extMatch) throw new Error(`File "${filename}" has no extension.`);
    const ext = extMatch[1].toUpperCase();

    let base = filename.replace(/\.[a-z0-9]+$/i, '').trim();
    if (base.includes('_-_')) base = base.replace(/_-_/g, ' - ').replace(/_/g, ' ');
    else if (!base.includes(' ') && base.includes('_')) base = base.replace(/_/g, ' ');

    const match = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (!match) {
      throw new Error(`File "${filename}" must follow "Artist - Title.${ext}" naming convention.`);
    }
    return { artist: match[1].trim(), title: match[2].trim(), ext };
  }

  async function handleFolderSelection(fileList) {
    const files = Array.from(fileList ? fileList : []);
    const valid = files.filter(f => getSupportedExts().some(ext => f.name.toLowerCase().endsWith(ext)));
    if (valid.length === 0) {
      const msg = 'No supported tracker or audio files found in selected directory.';
      if (folderStatusMsg) folderStatusMsg.textContent = msg;
      alert(msg);
      return;
    }

    const firstRelative = valid[0].webkitRelativePath;
    const rootName = firstRelative ? firstRelative.split('/')[0] : 'Local Directory';
    const folderId = `fld_${Date.now()}`;
    if (folderStatusMsg) folderStatusMsg.textContent = `Importing ${valid.length} tracks from ${rootName}...`;

    const now = Date.now();
    const batch = valid.map((file, i) => {
      const meta = parseFilename(file.name);
      let subfolder = rootName;
      if (file.webkitRelativePath) {
        const parts = file.webkitRelativePath.split('/');
        if (parts.length > 2) subfolder = parts.slice(0, -1).join('/');
      }
      return { id: `fld_${folderId}_${i}`, title: meta.title, artist: meta.artist, ext: meta.ext, blob: file, folder: subfolder, folderSourceId: folderId, dateAdded: now, isCustom: true, isFolderTrack: true };
    });

    await window.XMCustom.saveTracksBatch(batch);
    const currentFolders = getFolderSources();
    currentFolders.push({ id: folderId, name: rootName, trackCount: valid.length, dateAdded: now, enabled: true });
    saveFolderSources(currentFolders);
    renderFolderSourcesList();

    if (folderStatusMsg) {
      folderStatusMsg.textContent = `Mounted ${valid.length} tracks from "${rootName}"!`;
      setTimeout(() => { if (folderStatusMsg) folderStatusMsg.textContent = ''; }, 4000);
    }
    if (window.XMLibrary) window.XMLibrary.refreshArchive();
  }

  if (btnAddRepo && inputNewRepoUrl) {
    const addRepo = () => {
      const url = normalizeUrl(inputNewRepoUrl.value);
      const repos = getRepos();
      const hostname = new URL(url).hostname;
      if (!hostname) throw new Error(`Invalid repository URL: "${url}"`);
      repos.push({ id: `repo_${Date.now()}`, name: hostname, url, enabled: true, isDefault: false, trackCount: 0 });
      saveRepos(repos);
      inputNewRepoUrl.value = '';
      renderRemoteReposList();
      if (window.XMLibrary) window.XMLibrary.refreshArchive();
    };
    btnAddRepo.addEventListener('click', addRepo);
    inputNewRepoUrl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (!e.isComposing && e.keyCode !== 229) addRepo();
      }
    });
  }

  if (btnSyncAllRepos) btnSyncAllRepos.addEventListener('click', () => { if (window.XMLibrary) window.XMLibrary.refreshArchive(); });
  if (btnResetRepos) {
    btnResetRepos.addEventListener('click', () => {
      saveRepos([DEFAULT_REPO]);
      renderRemoteReposList();
      if (window.XMLibrary) window.XMLibrary.refreshArchive();
    });
  }

  if (btnAddFolderSource && inputLocalFolder) {
    btnAddFolderSource.addEventListener('click', () => inputLocalFolder.click());
    inputLocalFolder.addEventListener('change', async (e) => {
      try {
        await handleFolderSelection(e.target.files);
      } catch (err) {
        console.error('[XMSources] Folder selection error:', err);
        alert('Folder Import Error: ' + err.message);
      }
      inputLocalFolder.value = '';
    });
  }

  if (btnClearFolders) {
    btnClearFolders.addEventListener('click', () => {
      if (!window.XMPlaylistUI) return;
      window.XMPlaylistUI.showConfirm('CLEAR ALL FOLDERS', 'Unmount and remove all local directory tracks from the Archive?', async () => {
        if (window.XMCustom && window.XMCustom.clearAllFolderTracks) {
          await window.XMCustom.clearAllFolderTracks();
        }
        saveFolderSources([]);
        renderFolderSourcesList();
        if (window.XMLibrary) window.XMLibrary.refreshArchive();
      });
    });
  }

  renderRemoteReposList();
  renderFolderSourcesList();

  window.XMSources = {
    getRepos,
    saveRepos,
    getFolderSources,
    saveFolderSources,
    fetchRemoteCatalogs,
    renderLists: function() { renderRemoteReposList(); renderFolderSourcesList(); }
  };
})(window);