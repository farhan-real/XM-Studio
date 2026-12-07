/**
 * js/data/view/modal.js - Native <dialog> coordinator with top-layer exit animation and safe DOM helpers.
 */
(function(window) {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const dialog = document.getElementById('studioModalBackdrop');
  const titleEl = document.getElementById('studioModalTitle');
  const bodyEl = document.getElementById('studioModalBody');
  const footerEl = document.getElementById('studioModalFooter');
  const closeBtn = document.getElementById('btnStudioModalClose');

  let supportsDisplayTransition;
  let isClosing = false;

  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
      return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = 'none';
    supportsDisplayTransition = getComputedStyle(probe).display === 'block';
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
  }

  function clearContent() {
    if (bodyEl) {
      bodyEl.onclick = null;
      bodyEl.replaceChildren();
    }
    if (footerEl) footerEl.replaceChildren();
  }

  async function closeModal() {
    if (!dialog || !dialog.open || isClosing) return;
    isClosing = true;
    try {
      if (!supportsTopLayerExit()) {
        dialog.setAttribute('data-closing', '');
        const animations = dialog.getAnimations({ subtree: true });
        if (animations.length > 0) {
          await Promise.race([
            Promise.allSettled(animations.map((a) => a.finished)),
            new Promise((resolve) => setTimeout(resolve, 400))
          ]);
        }
        if (!dialog.hasAttribute('data-closing')) return;
        dialog.removeAttribute('data-closing');
      }
      if (dialog.open) dialog.close();
    } finally {
      isClosing = false;
    }
  }

  function openModal(titleText) {
    if (!dialog) return;
    dialog.removeAttribute('data-closing');
    isClosing = false;
    if (titleEl) titleEl.textContent = titleText;
    if (!dialog.open) dialog.showModal();
  }

  function isOpen() {
    return Boolean(dialog && dialog.open);
  }

  if (dialog) {
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeModal();
    });

    dialog.addEventListener('close', () => {
      dialog.removeAttribute('data-closing');
      dialog.returnValue = '';
      clearContent();
    });

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = dialog.open && isOutside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && dialog.open && isOutside(e)) closeModal();
        pressedOutside = false;
      });
    }
  }

  if (closeBtn) closeBtn.addEventListener('click', closeModal);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function createIcon(className, shapes) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    for (let i = 0; i < shapes.length; i++) {
      const [tag, attrs] = shapes[i];
      const child = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, v);
      svg.appendChild(child);
    }
    return svg;
  }

  window.XMModal = {
    dialog,
    titleEl,
    bodyEl,
    footerEl,
    open: openModal,
    close: closeModal,
    clearContent,
    isOpen,
    el,
    createIcon
  };
})(window);
