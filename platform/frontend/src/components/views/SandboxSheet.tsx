import { useMemo, useRef, type CSSProperties } from 'react';
import { LineDisplay } from '../common/LineDisplay';
import { ChordSheetAutoFit } from './ChordSheetAutoFit';
import { ChordSheetBig } from './ChordSheetBig';
import { groupIntoSections } from '../../utils/songDisplay';
import { useDynamicFontSize } from '../../hooks/useDynamicFontSize';
import type { ChordRenderer } from '../../hooks/useChordRenderer';
import type { ParsedSong } from '../../types';

/** What the sandbox preview shows. Plain data: it is also posted to the tablet frame. */
export interface SandboxSheetData {
  song: ParsedSong;
  displayMode: 'lyrics' | 'chords';
  keyOffset: number;
  renderer: ChordRenderer;
  highlightedLine: number | null;
  background: string | null;
}

interface SandboxSheetProps extends SandboxSheetData {
  onLineClick: (lineIndex: number) => void;
  /** Same look as the app's fullscreen chord screen, which has a title strip on top. */
  isFullscreen?: boolean;
  /** Anything that changes the size of the preview without resizing the window. */
  sizeKey?: unknown;
}

/** The rendered song of the sandbox, in any of the app's display styles. */
export function SandboxSheet({
  song,
  displayMode,
  keyOffset,
  renderer,
  highlightedLine,
  background,
  onLineClick,
  isFullscreen = false,
  sizeKey,
}: SandboxSheetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const isRtl = song.metadata.direction === 'rtl';
  const showChords = displayMode === 'chords';
  const sections = useMemo(() => groupIntoSections(song.lines, showChords), [song, showChords]);
  const indexOf = useMemo(() => new Map(song.lines.map((line, i) => [line, i])), [song]);

  useDynamicFontSize(containerRef, [sections, displayMode, renderer, isFullscreen, sizeKey]);

  const sheetProps = {
    song,
    keyOffset,
    onLineClick,
    // These draw chords and the lyric under them as one block, known by its chord line.
    isLineHighlighted: (i: number) =>
      highlightedLine === i ||
      (highlightedLine === i + 1 &&
        song.lines[i].type === 'chords' &&
        song.lines[i + 1]?.type === 'lyric'),
  };

  return (
    <div
      className={`sandbox-preview-container ${isRtl ? 'rtl' : 'ltr'}`}
      style={
        !showChords && background
          ? ({ '--viewer-bg': `url('${background}')` } as CSSProperties)
          : undefined
      }
    >
      {showChords && renderer === 'new' ? (
        <ChordSheetAutoFit {...sheetProps} />
      ) : showChords && renderer === 'big' ? (
        <ChordSheetBig {...sheetProps} />
      ) : (
        <div
          ref={containerRef}
          className={`lyrics-container ${displayMode} ${isRtl ? 'rtl' : 'ltr'} ${
            showChords && isFullscreen ? 'in-fullscreen' : ''
          }`}
        >
          {sections.map((section, sectionIndex) => (
            <div key={sectionIndex} className="lyrics-section">
              {section.map((line, lineIndex) => {
                const originalIndex = indexOf.get(line) ?? -1;
                return (
                  <LineDisplay
                    key={lineIndex}
                    line={line}
                    showChords={showChords}
                    lineIndex={originalIndex}
                    keyOffset={keyOffset}
                    onClick={originalIndex >= 0 ? onLineClick : undefined}
                    isHighlighted={originalIndex >= 0 && highlightedLine === originalIndex}
                    highlightClassName="sandbox-highlighted"
                  />
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
