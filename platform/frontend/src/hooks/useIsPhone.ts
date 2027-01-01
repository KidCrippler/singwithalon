import { useSyncExternalStore } from 'react';

// Decided by the physical SCREEN, not the window: a tablet must never get the phone
// layout (players can't scroll mid-song), even in split view or with its keyboard open.
// Shortest side, in CSS px: phones are up to ~450, the smallest (7") tablets ~600.
const MAX_PHONE_SHORT_SIDE = 500;

const isPhone = () => Math.min(screen.width, screen.height) < MAX_PHONE_SHORT_SIDE;

// The PHONE LAYOUT rules in App.css hang off this class.
const syncClass = () => document.documentElement.classList.toggle('phone', isPhone());
syncClass();
window.addEventListener('resize', syncClass); // foldables

function subscribe(cb: () => void): () => void {
  window.addEventListener('resize', cb);
  return () => window.removeEventListener('resize', cb);
}

/** True on phones, where a whole song can't fit on screen at a readable size. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, isPhone, () => false);
}
