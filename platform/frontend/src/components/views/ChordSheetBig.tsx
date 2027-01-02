import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react';
import type { ParsedSong } from '../../types';
import { computeAutoFit } from '../../utils/autoFitAnalytic';
import {
  CHORD_EM,
  ROW_EM,
  WEIGHT,
  layoutSong,
  type BigLayout,
  type Measure,
  type SheetRow,
} from '../../utils/bigChordLayout';
import { ChordSheetAutoFit } from './ChordSheetAutoFit';

// ---------------------------------------------------------------------------
// The "big" chord display: draws the layout computed by utils/bigChordLayout, which fits
// the whole song on one tablet screen at the largest font it can. All positions are in em
// and come from that engine; nothing here is measured from the DOM except the box.
//
// Falls back to <ChordSheetAutoFit /> if a song can't be laid out, so a show never ends up
// with an empty screen.
// ---------------------------------------------------------------------------

const FONT = "'Heebo', sans-serif";
const SIDE_PADDING = 6;
const COLORS = {
  chord: '#0000ff',
  lyric: '#1a1a1a',
  directive: '#228b22',
  cue: '#dc143c',
  divider: '#ddd',
  highlight: 'rgba(128, 0, 128, 0.12)',
};
const FONT_SAMPLES = ['אבג', 'abcC#', '°'];

/** Canvas text measurement with a cache. Make a new one when fonts load. */
function createMeasure(): Measure {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const cache = new Map<string, number>();
  return (text, weight) => {
    const key = `${weight}|${text}`;
    let w = cache.get(key);
    if (w === undefined) {
      ctx.font = `${weight} 100px ${FONT}`;
      w = ctx.measureText(text).width / 100;
      cache.set(key, w);
    }
    return w;
  };
}

/** Changes identity whenever web fonts finish loading, so widths get re-measured. */
function useMeasure(): Measure {
  const [measure, setMeasure] = useState<Measure>(createMeasure);
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let alive = true;
    const refresh = () => {
      if (alive) setMeasure(createMeasure);
    };
    const wanted = [WEIGHT.lyric, WEIGHT.cue, WEIGHT.chord];
    Promise.all(
      wanted.map((w) => Promise.all(FONT_SAMPLES.map((s) => fonts.load(`${w} 20px Heebo`, s))))
    )
      .then(refresh)
      .catch(() => {});
    fonts.addEventListener?.('loadingdone', refresh);
    return () => {
      alive = false;
      fonts.removeEventListener?.('loadingdone', refresh);
    };
  }, []);
  return measure;
}

interface ChordSheetBigProps {
  song: ParsedSong;
  keyOffset?: number;
  isLineHighlighted?: (lineIndex: number) => boolean;
  onLineClick?: (lineIndex: number) => void;
}

export function ChordSheetBig(props: ChordSheetBigProps) {
  const { song, keyOffset = 0, isLineHighlighted, onLineClick } = props;
  // State, not a ref: the element goes away while the fallback is showing.
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const measure = useMeasure();

  // Visible box: from the container's top to the bottom of the window. Not clientHeight,
  // for the reason given in ChordSheetAutoFit.
  useLayoutEffect(() => {
    if (!el) return;
    const update = () => {
      const width = el.clientWidth;
      const height = Math.max(0, window.innerHeight - el.getBoundingClientRect().top);
      setBox((b) => (b.width === width && b.height === height ? b : { width, height }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [el]);

  const layout = useMemo<BigLayout | 'failed' | null>(() => {
    if (box.width <= 0 || box.height <= 0) return null;
    try {
      const today = computeAutoFit({ song, keyOffset, font: 'proportional', viewport: box, gap: 40 });
      const inner = { width: box.width - 2 * SIDE_PADDING, height: box.height };
      return layoutSong(song, keyOffset, inner, today.fontSize, measure) ?? 'failed';
    } catch (e) {
      console.error('Big chord layout failed, using the regular one', e);
      return 'failed';
    }
  }, [song, keyOffset, box, measure]);

  if (layout === 'failed') return <ChordSheetAutoFit {...props} />;

  const isRtl = song.metadata.direction !== 'ltr';
  return (
    <div
      ref={setEl}
      // Shares the fullscreen offset under the title with ChordSheetAutoFit (App.css).
      className="chord-sheet-autofit"
      style={{ flex: 1, minHeight: 0, width: '100%', overflow: 'hidden', background: 'white' }}
    >
      {layout && (
        <Columns
          layout={layout}
          width={box.width - 2 * SIDE_PADDING}
          isRtl={isRtl}
          isLineHighlighted={isLineHighlighted}
          onLineClick={onLineClick}
        />
      )}
    </div>
  );
}

function Columns({
  layout,
  width,
  isRtl,
  isLineHighlighted,
  onLineClick,
}: {
  layout: BigLayout;
  width: number;
  isRtl: boolean;
  isLineHighlighted?: (lineIndex: number) => boolean;
  onLineClick?: (lineIndex: number) => void;
}) {
  const { columns, fontSize } = layout;
  const used = columns.reduce((sum, c) => sum + c.w * fontSize, 0);
  const gap = columns.length > 1 ? Math.min((width - used) / (columns.length - 1), fontSize * 3) : 0;

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      style={{
        display: 'flex',
        padding: `0 ${SIDE_PADDING}px`,
        fontFamily: FONT,
        fontSize,
        color: COLORS.lyric,
        textAlign: isRtl ? 'right' : 'left',
      }}
    >
      {columns.map((column, c) => (
        <div
          key={c}
          data-column
          style={{
            position: 'relative',
            flex: 'none',
            width: `${column.w}em`,
            // Not flex `gap`: Chrome only has it since 84.
            [isRtl ? 'marginRight' : 'marginLeft']: c ? gap : 0,
          }}
        >
          {c > 0 && (
            // Divider in the middle of the gap, which is there anyway: costs no size.
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                [isRtl ? 'right' : 'left']: -gap / 2,
                width: 1,
                background: COLORS.divider,
              }}
            />
          )}
          {column.blocks.map(({ block, rows, texts }) => {
            if (block.type === 'empty') {
              return <div key={block.lineIndex} style={{ height: `${column.blankEm}em` }} />;
            }
            // Like the other displays, section titles and cues don't take part in verses.
            const inVerse = block.type === 'rows' || block.type === 'lyric';
            const onClick = inVerse && onLineClick ? () => onLineClick(block.lineIndex) : undefined;
            const highlighted = inVerse && isLineHighlighted?.(block.lineIndex);
            return (
              <div
                key={block.lineIndex}
                data-line={block.lineIndex}
                onClick={onClick}
                style={{
                  cursor: onClick && 'pointer',
                  backgroundColor: highlighted ? COLORS.highlight : undefined,
                }}
              >
                {rows?.map((row, i) => <Row key={i} row={row} isRtl={isRtl} />)}
                {texts?.map((text, i) => (
                  <div key={i} style={TEXT_STYLE[block.type as keyof typeof TEXT_STYLE]}>
                    <span data-lyric>{text}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const textStyle = (type: 'lyric' | 'directive' | 'cue'): CSSProperties => ({
  height: `${ROW_EM[type]}em`,
  lineHeight: `${ROW_EM[type]}em`,
  whiteSpace: 'pre',
  color: COLORS[type],
  fontWeight: WEIGHT[type],
});
const TEXT_STYLE = {
  lyric: textStyle('lyric'),
  directive: textStyle('directive'),
  cue: textStyle('cue'),
};

function Row({ row, isRtl }: { row: SheetRow; isRtl: boolean }) {
  const side = isRtl ? 'right' : 'left';
  const indent = row.lyric.search(/\S|$/);
  const words = row.lyric.slice(indent);
  return (
    <div style={{ position: 'relative', height: `${ROW_EM[row.kind]}em` }}>
      {row.chords.map((c, i) => (
        <span
          key={i}
          data-chord={c.col}
          style={{
            position: 'absolute',
            top: 0,
            [side]: `${c.x / CHORD_EM}em`,
            fontSize: `${CHORD_EM}em`,
            lineHeight: 1.1,
            fontWeight: WEIGHT.chord,
            color: c.isDirective ? COLORS.directive : COLORS.chord,
            whiteSpace: 'nowrap',
            direction: 'ltr',
            // The server sends Hebrew directives inside RTL chord lines with their letters
            // reversed, to be drawn strictly left to right (see reverseChordLineForRtl).
            // Only directives: Hebrew in parentheses arrives with its letters in order.
            unicodeBidi: isRtl && c.isDirective ? 'bidi-override' : undefined,
          }}
        >
          {c.text}
        </span>
      ))}
      {row.lyric && (
        <div
          data-lyric
          style={{
            position: 'absolute',
            bottom: '0.02em',
            [side]: `${indent * row.indentEm}em`,
            lineHeight: 1.12,
            whiteSpace: 'pre',
          }}
        >
          {words}
        </div>
      )}
    </div>
  );
}
