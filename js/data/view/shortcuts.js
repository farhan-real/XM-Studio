/**
 * js/data/view/shortcuts.js - Workstation keyboard navigation and shortcut coordinator.
 */
(function(window) {
  const SHORTCUT_ITEMS = [
    ['Play / Pause', 'Space / K', ''],
    ['Seek Backward / Forward (5s)', '← / →', ''],
    ['Volume Up / Down (5%)', '↑ / ↓', 'shortcut-key--gold'],
    ['Next Track', 'Shift + → / N / ]', 'shortcut-key--purple'],
    ['Previous Track', 'Shift + ← / P / [', 'shortcut-key--purple'],
    ['Mute / Unmute', 'M', ''],
    ['Favorite Track', 'F', 'shortcut-key--gold'],
    ['Random Track', 'R', 'shortcut-key--light'],
    ['Cycle Mode (Next, Loop, Rand, Stop)', 'S', 'shortcut-key--rose'],
    ['Focus Archive Search', '/', 'shortcut-key--light'],
    ['Shortcut Guide / Help', 'H / F1', ''],
    ['Close Modal / Cancel', 'Esc', 'shortcut-key--muted']
  ];

  function isInputActive(e) {
    const t = e.target;
    if (!t) return false;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  function adjustVolume(delta) {
    const slider = document.getElementById('volSlider');
    if (!slider) return;
    const cur = parseFloat(slider.value);
    const target = Math.max(0, Math.min(1, Math.round((cur + delta) * 100) / 100));
    slider.value = target;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function seekRelative(seconds) {
    if (!window.XMAudio) return;
    const dur = window.XMAudio.getDuration();
    const cur = window.XMAudio.getPosition();
    const maxTime = dur > 0 ? dur : Infinity;
    const target = Math.max(0, Math.min(maxTime, cur + seconds));
    window.XMAudio.seekTo(target);
  }

  function cyclePlaybackMode() {
    if (!window.XMQueue) return;
    const modes = ['next', 'repeat', 'shuffle', 'stop'];
    const cur = window.XMQueue.playMode;
    const nextIdx = (modes.indexOf(cur) + 1) % modes.length;
    window.XMQueue.setPlayMode(modes[nextIdx]);
  }

  function openHelpModal() {
    if (!window.XMModal) return;
    const { bodyEl, footerEl, el } = window.XMModal;
    window.XMModal.clearContent();

    const list = el('div', 'shortcuts-list');
    for (let i = 0; i < SHORTCUT_ITEMS.length; i++) {
      const [label, key, variant] = SHORTCUT_ITEMS[i];
      const row = el('div', 'shortcut-row');
      row.append(
        el('span', 'shortcut-label', label),
        el('span', variant ? `shortcut-key ${variant}` : 'shortcut-key', key)
      );
      list.appendChild(row);
    }

    const doneBtn = el('button', 'action-btn modal-btn-compact');
    doneBtn.type = 'button';
    doneBtn.id = 'btnShortcutsDone';
    doneBtn.autofocus = true;
    doneBtn.appendChild(el('span', null, 'Done'));
    doneBtn.addEventListener('click', () => window.XMModal.close());

    bodyEl.replaceChildren(list);
    footerEl.replaceChildren(doneBtn);
    window.XMModal.open('KEYBOARD SHORTCUTS');
  }

  function handleKeyDown(e) {
    if (window.XMModal && window.XMModal.isOpen()) return;
    const isInput = isInputActive(e);

    if (e.key === 'Escape') {
      if (isInput && e.target && typeof e.target.blur === 'function') {
        e.target.blur();
      }
      return;
    }

    if (isInput) return;

    if (e.key === 'h' || e.key === 'H' || e.key === 'F1') {
      e.preventDefault();
      openHelpModal();
      return;
    }

    if (e.key === '/') {
      const search = document.getElementById('leftSearchInput');
      if (search) {
        e.preventDefault();
        search.focus();
        search.select();
      }
      return;
    }

    if (e.code === 'Space' || e.key === ' ' || e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      if (window.XMAudio) window.XMAudio.togglePlayPause();
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) {
        if (window.XMAudio) window.XMAudio.playNextTrack(true);
      } else {
        seekRelative(5);
      }
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) {
        if (window.XMAudio) window.XMAudio.playPrevTrack();
      } else {
        seekRelative(-5);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      adjustVolume(0.05);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      adjustVolume(-0.05);
      return;
    }

    if (e.key === 'n' || e.key === 'N' || e.key === ']') {
      e.preventDefault();
      if (window.XMAudio) window.XMAudio.playNextTrack(true);
      return;
    }

    if (e.key === 'p' || e.key === 'P' || e.key === '[') {
      e.preventDefault();
      if (window.XMAudio) window.XMAudio.playPrevTrack();
      return;
    }

    if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      const muteBtn = document.getElementById('btnMute');
      if (muteBtn) muteBtn.click();
      return;
    }

    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      const favBtn = document.getElementById('btnDeckFav');
      if (favBtn && !favBtn.disabled) favBtn.click();
      return;
    }

    if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      const randBtn = document.getElementById('btnPlayRandom');
      if (randBtn) randBtn.click();
      return;
    }

    if (e.key === 's' || e.key === 'S') {
      e.preventDefault();
      cyclePlaybackMode();
      return;
    }

    if (e.key === 'l' || e.key === 'L') {
      e.preventDefault();
      if (window.XMQueue) window.XMQueue.toggleLoop();
    }
  }

  function setKeyboardModality(active) {
    document.documentElement.classList.toggle('keyboard-nav', active);
  }

  window.addEventListener('pointerdown', () => {
    setKeyboardModality(false);
  }, true);

  window.addEventListener('click', (e) => {
    if (document.documentElement.classList.contains('keyboard-nav')) return;
    if (e.detail === 0) return;
    const target = e.target && e.target.closest ? e.target.closest('button, input[type="range"]') : null;
    if (target && typeof target.blur === 'function') target.blur();
  }, true);

  window.addEventListener('change', (e) => {
    if (document.documentElement.classList.contains('keyboard-nav')) return;
    const target = e.target;
    if (target && target.tagName === 'INPUT' && target.type === 'range' && typeof target.blur === 'function') {
      target.blur();
    }
  }, true);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      setKeyboardModality(true);
    } else if (
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End') &&
      e.target && e.target.closest && e.target.closest('[role="tablist"], [role="radiogroup"], dialog[open]')
    ) {
      setKeyboardModality(true);
    }
    handleKeyDown(e);
  });

  window.XMShortcuts = {
    openHelp: openHelpModal,
    seekRelative,
    adjustVolume,
    cyclePlaybackMode
  };
})(window);
