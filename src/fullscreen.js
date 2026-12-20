// Cross-browser Fullscreen helper with graceful CSS full-bleed fallback
// (supports standard Fullscreen API, WebKit prefix, and iOS Safari / iframe fallback).

export function getNativeFullscreenElement(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return null;
  return doc.fullscreenElement || doc.webkitFullscreenElement || doc.msFullscreenElement || null;
}

export function isNativeFullscreen(doc = typeof document !== 'undefined' ? document : null) {
  return Boolean(getNativeFullscreenElement(doc));
}

export function getRequestFullscreenFn(el) {
  if (!el) return null;
  return el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen || null;
}

export function getExitFullscreenFn(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return null;
  return doc.exitFullscreen || doc.webkitExitFullscreen || doc.msExitFullscreen || null;
}

/**
 * Manages native Fullscreen API plus a CSS `.is-fullscreen` fallback so
 * toggling fullscreen works reliably across desktop, Chromebook, Android, and iOS Safari.
 */
const NATIVE_ABORT_GRACE_MS = 450;

export function createFullscreenController(
  targetEl,
  { doc = document, onChange = null, now = () => Date.now() } = {}
) {
  let fallbackActive = false;
  let observedNative = false;
  let lastEnterAt = 0;
  let exitRequested = false;

  const isActive = () => isNativeFullscreen(doc) || fallbackActive;

  const syncClassAndNotify = () => {
    const active = isActive();
    if (targetEl && targetEl.classList) {
      targetEl.classList.toggle('is-fullscreen', active);
    }
    if (typeof onChange === 'function') {
      onChange(active);
    }
  };

  // Must be called synchronously inside a user click/tap gesture for native fullscreen to succeed.
  const enter = ({ native = true } = {}) => {
    if (!targetEl) return false;
    if (isActive()) {
      syncClassAndNotify();
      return true;
    }

    lastEnterAt = now();
    exitRequested = false;

    const reqFn = native ? getRequestFullscreenFn(targetEl) : null;
    if (reqFn && doc.fullscreenEnabled !== false) {
      // Optimistically apply full-bleed styling immediately; native event or promise finalizes state.
      fallbackActive = true;
      observedNative = false;
      syncClassAndNotify();
      try {
        const maybePromise = reqFn.call(targetEl, { navigationUI: 'hide' });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(
            () => {
              if (exitRequested) return;
              if (isNativeFullscreen(doc)) {
                observedNative = true;
                fallbackActive = false;
              } else {
                // Browser resolved without entering native fullscreen (e.g. headless/embedded view):
                // keep CSS full-bleed fallback active.
                observedNative = false;
                fallbackActive = true;
              }
              syncClassAndNotify();
            },
            () => {
              if (exitRequested) return;
              // Browser denied native fullscreen (e.g. non-gesture or sandbox); keep CSS full-bleed active.
              observedNative = false;
              fallbackActive = true;
              syncClassAndNotify();
            }
          );
        } else if (isNativeFullscreen(doc)) {
          observedNative = true;
          fallbackActive = false;
          syncClassAndNotify();
        }
        return true;
      } catch {
        observedNative = false;
        fallbackActive = true;
        syncClassAndNotify();
        return true;
      }
    }

    // No native Fullscreen API (e.g. iOS Safari) -> use CSS full-bleed fallback.
    observedNative = false;
    fallbackActive = true;
    syncClassAndNotify();
    return true;
  };

  const exit = () => {
    exitRequested = true;
    const wasFallback = fallbackActive;
    fallbackActive = false;

    if (isNativeFullscreen(doc)) {
      observedNative = false;
      const exitFn = getExitFullscreenFn(doc);
      if (exitFn) {
        try {
          const maybePromise = exitFn.call(doc);
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => syncClassAndNotify());
          }
        } catch {
          syncClassAndNotify();
        }
      }
      syncClassAndNotify();
      return true;
    }

    observedNative = false;
    if (wasFallback) {
      syncClassAndNotify();
      return true;
    }
    return false;
  };

  const toggle = () => {
    if (isActive()) {
      exit();
      return false;
    }
    enter();
    return true;
  };

  const handleNativeChange = () => {
    if (isNativeFullscreen(doc)) {
      observedNative = true;
      fallbackActive = false;
    } else if (observedNative) {
      observedNative = false;
      // If the browser/window-manager immediately drops native fullscreen within the grace window
      // without the user requesting exit, keep CSS full-bleed mode active instead of flickering off.
      if (!exitRequested && now() - lastEnterAt < NATIVE_ABORT_GRACE_MS) {
        fallbackActive = true;
      } else {
        fallbackActive = false;
      }
    }
    syncClassAndNotify();
  };

  if (doc && typeof doc.addEventListener === 'function') {
    doc.addEventListener('fullscreenchange', handleNativeChange);
    doc.addEventListener('webkitfullscreenchange', handleNativeChange);
  }

  return {
    isActive,
    isNative: () => isNativeFullscreen(doc),
    enter,
    exit,
    toggle,
    destroy() {
      if (doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('fullscreenchange', handleNativeChange);
        doc.removeEventListener('webkitfullscreenchange', handleNativeChange);
      }
    },
  };
}
