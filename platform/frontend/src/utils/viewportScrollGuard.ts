/**
 * Keeps the PAGE itself (html/body) pinned at scroll offset 0.
 *
 * All real scrolling happens inside `.app`; html and body are `overflow: hidden`.
 * But "hidden" only blocks the user - the browser can still scroll the page on its
 * own (revealing a focused input above the on-screen keyboard, leaving fullscreen,
 * rotating). The user then has no way to scroll back, so the top of every screen
 * stays tucked under the fixed header until a reload.
 */

const NON_TEXT_INPUTS = ['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'file', 'color'];

// While the user types, the browser's own scroll keeps the input visible - leave it.
function isEditingText(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !NON_TEXT_INPUTS.includes(el.type);
}

export function resetPageScroll(): void {
  if (isEditingText()) return;
  for (const el of [document.documentElement, document.body]) {
    if (el.scrollTop !== 0) el.scrollTop = 0;
    if (el.scrollLeft !== 0) el.scrollLeft = 0;
  }
}

/** Install the listeners; returns a cleanup function. */
export function installViewportScrollGuard(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The keyboard / fullscreen transition is animated: reset now and once it settles.
  const resetSoon = () => {
    resetPageScroll();
    clearTimeout(timer);
    timer = setTimeout(resetPageScroll, 300);
  };

  // `scroll` doesn't bubble from <body>, hence capture.
  window.addEventListener('scroll', resetPageScroll, { capture: true, passive: true });
  window.addEventListener('resize', resetSoon);
  document.addEventListener('focusout', resetSoon);
  document.addEventListener('fullscreenchange', resetSoon);
  document.addEventListener('webkitfullscreenchange', resetSoon);
  window.visualViewport?.addEventListener('resize', resetSoon);

  return () => {
    clearTimeout(timer);
    window.removeEventListener('scroll', resetPageScroll, { capture: true });
    window.removeEventListener('resize', resetSoon);
    document.removeEventListener('focusout', resetSoon);
    document.removeEventListener('fullscreenchange', resetSoon);
    document.removeEventListener('webkitfullscreenchange', resetSoon);
    window.visualViewport?.removeEventListener('resize', resetSoon);
  };
}
