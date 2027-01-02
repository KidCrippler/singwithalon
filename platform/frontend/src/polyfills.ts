// Small fallbacks for older tablet browsers. Must stay the FIRST import in main.tsx.
// (Newer *syntax* is handled by `build.target` in vite.config.ts; this covers missing APIs.)

// Chrome < 92, Safari < 15.4
if (typeof crypto !== 'undefined' && !crypto.randomUUID) {
  crypto.randomUUID = () => {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40; // version 4
    b[8] = (b[8] & 0x3f) | 0x80; // variant
    const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  };
}

// Chrome < 66, Firefox < 61
if (!String.prototype.trimStart) {
  String.prototype.trimStart = function () {
    return this.replace(/^\s+/, '');
  };
  String.prototype.trimEnd = function () {
    return this.replace(/\s+$/, '');
  };
}

// Safari < 13.1. Reports once on observe, then on window resize - which is when our
// full-screen containers change size.
if (typeof window.ResizeObserver === 'undefined') {
  window.ResizeObserver = class implements ResizeObserver {
    private readonly notify: () => void;

    constructor(callback: ResizeObserverCallback) {
      this.notify = () => callback([], this);
    }
    observe() {
      window.addEventListener('resize', this.notify);
      requestAnimationFrame(this.notify);
    }
    unobserve() {
      this.disconnect();
    }
    disconnect() {
      window.removeEventListener('resize', this.notify);
    }
  };
}

export {};
