import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChordsFullscreenHeader } from '../common/ChordsFullscreenHeader';
import { SandboxSheet, type SandboxSheetData } from './SandboxSheet';
import './SandboxView.css';

// ---------------------------------------------------------------------------
// Tablet-size preview for the sandbox. The chord displays size themselves from the
// window, so the only way to see what a tablet really shows is to give them a window of
// that size: an iframe, scaled down to fit the panel. The song is posted into it, and
// clicks on lines are posted back.
// ---------------------------------------------------------------------------

/** A common 10" tablet, held upright. CSS pixels. */
const TABLET = { width: 800, height: 1280 };
const MARGIN = 20;

type ToFrame = { type: 'sandbox-sheet'; sheet: SandboxSheetData };
type FromFrame = { type: 'sandbox-ready' } | { type: 'sandbox-line-click'; lineIndex: number };

interface TabletFrameProps {
  sheet: SandboxSheetData;
  onLineClick: (lineIndex: number) => void;
}

/** The sandbox's side: the frame, kept up to date with what should be shown. */
export function TabletFrame({ sheet, onLineClick }: TabletFrameProps) {
  const areaRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [area, setArea] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const update = () => setArea({ width: el.clientWidth, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const post = useCallback(() => {
    const message: ToFrame = { type: 'sandbox-sheet', sheet };
    frameRef.current?.contentWindow?.postMessage(message, window.location.origin);
  }, [sheet]);

  useEffect(() => {
    post();
    const onMessage = (e: MessageEvent<FromFrame>) => {
      if (e.origin !== window.location.origin) return;
      if (e.source !== frameRef.current?.contentWindow) return;
      if (e.data.type === 'sandbox-ready') post();
      if (e.data.type === 'sandbox-line-click') onLineClick(e.data.lineIndex);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [post, onLineClick]);

  const scale = Math.max(
    0.1,
    Math.min(
      1,
      (area.width - 2 * MARGIN) / TABLET.width,
      (area.height - 2 * MARGIN) / TABLET.height
    )
  );
  const x = (area.width - TABLET.width * scale) / 2;
  const y = (area.height - TABLET.height * scale) / 2;

  return (
    <div ref={areaRef} className="sandbox-tablet-area">
      <iframe
        ref={frameRef}
        title="תצוגת טאבלט"
        src="/tools/sandbox/tablet"
        style={{ ...TABLET, transform: `translate(${x}px, ${y}px) scale(${scale})` }}
      />
      <span className="sandbox-tablet-note" dir="ltr">
        {TABLET.width}×{TABLET.height} · {Math.round(scale * 100)}%
      </span>
    </div>
  );
}

/** The page inside the frame: the app's fullscreen chord screen with the posted song. */
export function SandboxTabletPage() {
  const [sheet, setSheet] = useState<SandboxSheetData | null>(null);

  useEffect(() => {
    const onMessage = (e: MessageEvent<ToFrame>) => {
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      if (e.data.type !== 'sandbox-sheet') return;
      const next = e.data.sheet;
      // Every message carries a copy of the song. Keep the old object while the text is the
      // same, so moving the cursor in the editor doesn't size the sheet all over again.
      setSheet((prev) =>
        prev && JSON.stringify(prev.song) === JSON.stringify(next.song)
          ? { ...next, song: prev.song }
          : next
      );
    };
    window.addEventListener('message', onMessage);
    const ready: FromFrame = { type: 'sandbox-ready' };
    window.parent.postMessage(ready, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const onLineClick = useCallback((lineIndex: number) => {
    const message: FromFrame = { type: 'sandbox-line-click', lineIndex };
    window.parent.postMessage(message, window.location.origin);
  }, []);

  if (!sheet) return null;
  const { title, artist, direction } = sheet.song.metadata;
  return (
    <div className="chords-fullscreen-container is-fullscreen sandbox-tablet-page">
      {sheet.displayMode === 'chords' && (
        <ChordsFullscreenHeader title={title} artist={artist} isRtl={direction === 'rtl'} />
      )}
      <SandboxSheet {...sheet} onLineClick={onLineClick} isFullscreen />
    </div>
  );
}
