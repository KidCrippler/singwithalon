import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { transposeChordLine } from '../../services/transpose';
import { formatChordLineForDisplay, segmentChordLine } from '../../services/chordDisplay';
import { foldChordLine } from '../../utils/foldChordLines';
import type { ParsedLine, ParsedSong } from '../../types';

// ---------------------------------------------------------------------------
// Chord sheet for phones. Tablets fit the whole song on one screen; on a phone that
// means ~9px text. Here the song is one column that scrolls vertically, at a readable
// size, with long lines folded (chords and lyric together) instead of shrunk.
// Used on phones regardless of the classic/new renderer choice.
// ---------------------------------------------------------------------------

const MIN_FONT = 15;
const MAX_FONT = 19;
/** Advance width of a Cousine / Courier New glyph, in em (rounded up). */
const CHAR_EM = 0.602;

interface PhoneChordSheetProps {
  song: ParsedSong;
  keyOffset?: number;
  isFullscreen?: boolean;
  isLineHighlighted?: (lineIndex: number) => boolean;
  onLineClick?: (lineIndex: number) => void;
}

const displayChords = (line: ParsedLine, keyOffset: number) =>
  formatChordLineForDisplay(transposeChordLine(line.raw || line.text, keyOffset));

export function PhoneChordSheet({
  song,
  keyOffset = 0,
  isFullscreen = false,
  isLineHighlighted,
  onLineClick,
}: PhoneChordSheetProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const isRtl = song.metadata.direction !== 'ltr';
  const { lines } = song;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      setWidth(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Largest size at which the longest line fits; below MIN_FONT we fold instead.
  const { fontSize, maxChars } = useMemo(() => {
    const longest = lines.reduce((max, line) => {
      if (line.type === 'chords') return Math.max(max, displayChords(line, keyOffset).length);
      if (line.type === 'lyric') return Math.max(max, line.text.length);
      return max;
    }, 1);
    const fit = Math.floor(width / (longest * CHAR_EM));
    const size = Math.min(MAX_FONT, Math.max(MIN_FONT, fit));
    return { fontSize: size, maxChars: Math.floor(width / (size * CHAR_EM)) };
  }, [lines, keyOffset, width]);

  // Follow the current verse. Scrolls only this container: scrollIntoView would also
  // scroll the page under the fixed header.
  const firstHighlighted = isLineHighlighted
    ? lines.findIndex((line, i) => line.type !== 'empty' && isLineHighlighted(i))
    : -1;
  useEffect(() => {
    const el = ref.current;
    const target = el?.querySelector('.verse-highlighted');
    if (!el || !target || firstHighlighted < 0) return;
    const offset = target.getBoundingClientRect().top - el.getBoundingClientRect().top;
    el.scrollTop += offset - el.clientHeight * 0.2;
  }, [firstHighlighted, fontSize]);

  const blocks: ReactNode[] = [];
  for (let i = 0; width > 0 && i < lines.length; i++) {
    const line = lines[i];
    const start = i;
    let content: ReactNode;

    if (line.type === 'chords') {
      const next = lines[i + 1];
      const lyric = next?.type === 'lyric' ? next.text : '';
      if (next?.type === 'lyric') i++; // consumed as a pair
      content = foldChordLine(displayChords(line, keyOffset), lyric, maxChars, isRtl).map((row, r) => (
        <div key={r}>
          {row.chords.trim() && (
            <div className="line line-chords">
              {segmentChordLine(row.chords).map((segment, s) => (
                <span key={s} className={segment.type === 'directive' ? 'directive' : 'chords'}>
                  {segment.text}
                </span>
              ))}
            </div>
          )}
          {row.lyric.trim() && (
            <div className="line line-lyric"><span className="lyric">{row.lyric}</span></div>
          )}
        </div>
      ));
    } else if (line.type === 'empty') {
      content = <div className="phone-chords-gap" />;
    } else {
      content = (
        <div className={`line line-${line.type}`}>
          <span className={line.type}>{line.text}</span>
        </div>
      );
    }

    blocks.push(
      <div
        key={start}
        className={isLineHighlighted?.(start) ? 'verse-highlighted' : undefined}
        onClick={onLineClick && (() => onLineClick(start))}
      >
        {content}
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className={`lyrics-container chords phone-chords ${isFullscreen ? 'in-fullscreen' : ''}`}
      style={{ fontSize }}
    >
      {blocks}
    </div>
  );
}
