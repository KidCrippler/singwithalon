import type { ParsedSong } from '../types';
import { transposeChordLine } from '../services/transpose';
import { formatChordLineForDisplay } from '../services/chordDisplay';
import { foldChordLine } from './foldChordLines';

// ---------------------------------------------------------------------------
// Layout engine of the "big" chord display (components/views/ChordSheetBig).
//
// Goal: the largest font at which a whole song fits one portrait tablet screen without
// scrolling. Where it differs from the 'new' display (autoFitAnalytic + CSS columns):
//
//   - Every column is only as wide as its own widest line.
//   - Chords after the last word, and blank indents before the first one, take only the
//     room they need. Chords above words stay above their letter.
//   - Chord-only lines next to each other share one grid, so chords written in the same
//     column of the song file stay lined up. A gap clearly longer than the usual one (a bar
//     with no chord change, or a pause between phrases) stays longer in proportion.
//   - A line is broken only when that makes the whole song clearly bigger.
//
// Pure arithmetic in `em` (1 = the song's font size). Text widths come from an injected
// `measure`, so this runs (and is tested) without a DOM. The component draws exactly the
// positions computed here. Keep this free of APIs newer than Chrome 64, other than those in
// src/polyfills.ts (old tablets).
// ---------------------------------------------------------------------------

/** Width in em of `text` at a font size of 1em. */
export type Measure = (text: string, weight: number) => number;

/** Row heights in em. ChordSheetBig sets them explicitly, so they can't drift. */
export const ROW_EM = { pair: 2, chords: 1.1, lyric: 1.2, directive: 1.5, cue: 1.3 };
/**
 * Height in em of a blank line, which separates verses and has to be seen: the first of
 * these that keeps the font within BLANK_COST of what the last one allows.
 */
const BLANK_EM = [1, 0.85, 0.7, 0.5];
const BLANK_COST = 0.05;
/** Blank lines grow up to this when their column has height to spare. */
const BLANK_MAX = 1.2;
/** Chord size relative to the lyric. */
export const CHORD_EM = 0.8;
export const WEIGHT = { chord: 700, lyric: 400, directive: 700, cue: 600 };
/** Least distance between columns. */
const COLUMN_GAP = 1;
/** One space at chord size: the gap around a hyphen, and the least gap between chords. */
const SPACE = 0.2;
const MIN_FONT = 6;
const MAX_FONT = 80;
/** Keeps the last row clear of the edge despite sub-pixel rounding. */
const SAFETY = 0.995;

export interface PlacedChord {
  text: string;
  /** Distance of the chord's near side from the reading edge, in em. */
  x: number;
  w: number;
  isDirective: boolean;
  /** Source columns [col, end), counted from the reading edge. */
  col: number;
  end: number;
}

export interface SheetRow {
  kind: 'pair' | 'chords';
  chords: PlacedChord[];
  lyric: string;
  /** Width of each leading space of the lyric. */
  indentEm: number;
  w: number;
  /** Chord-only rows: 2 = second half of a broken line, which has its own grid. */
  half?: 1 | 2;
  /** Chord-only rows: see pacesOf. */
  pace?: Pace;
}

interface Folded {
  w: number;
  h: number;
  rows?: SheetRow[];
  texts?: string[];
  /** Breaks a lyric, rather than only moving chords to a row of their own. */
  breaksLyric: boolean;
}

export interface SheetBlock {
  type: 'rows' | 'lyric' | 'directive' | 'cue' | 'empty';
  /** Index of the block's first line in `song.lines`. */
  lineIndex: number;
  h: number;
  w: number;
  rows?: SheetRow[];
  text?: string;
  /** The same block on two rows, when that makes it notably narrower. */
  folded?: Folded;
}

export interface SheetColumn {
  w: number;
  /** Height in em of this column's blank lines. */
  blankEm: number;
  blocks: { block: SheetBlock; rows?: SheetRow[]; texts?: string[] }[];
}

export interface BigLayout {
  fontSize: number;
  columns: SheetColumn[];
  /** Lines whose words were broken. */
  brokenLyrics: number;
}

// ---- Chord lines ----------------------------------------------------------

/**
 * Positions come from the line as WRITTEN and only the text is transposed, so a name that
 * gets longer in another key never moves or swallows its neighbour.
 */
function readChords(raw: string, isRtl: boolean, key: number, measure: Measure): PlacedChord[] {
  const out: PlacedChord[] = [];
  const token = /\{[^}]*\}|[^\s{]+|\{/g;
  let m: RegExpExecArray | null;
  while ((m = token.exec(raw)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    const isDirective = m[0].length > 2 && m[0][0] === '{';
    const text = isDirective
      ? m[0].slice(1, -1)
      : formatChordLineForDisplay(transposeChordLine(m[0], key));
    out.push({
      text,
      x: 0,
      w: measure(text, WEIGHT.chord) * CHORD_EM,
      isDirective,
      col: isRtl ? raw.length - end : start,
      end: isRtl ? raw.length - start : end,
    });
  }
  return out.sort((a, b) => a.col - b.col);
}

const isHyphen = (c: PlacedChord) => /^-+$/.test(c.text);
/** "x", "4", "x4", ")": parts of a repeat mark, which read as one thing. */
const isRepeatMark = (c: PlacedChord) => /^[x(]?\d*\)?$/i.test(c.text);

const shortGap = (written: number) =>
  written <= 1 ? 0.25 : written === 2 ? 0.35 : written <= 4 ? 0.5 : 0.8;

/** Whether the written distance between two neighbours says something about timing. */
const isTimed = (a: PlacedChord, b: PlacedChord) =>
  ![a, b].some(
    (c) => c.isDirective || isHyphen(c) || /^(\(?x?\d*x?\)?|\[x\d+\]|-+>|<-+)$/i.test(c.text)
  );

/** What one step from chord to chord usually takes. */
interface Pace {
  /** Spaces between two chords, as written. */
  gap: number;
  /** Width in em of one written column, at that gap. */
  columnEm: number;
}

const median = (values: number[]) => values.sort((a, b) => a - b)[(values.length - 1) >> 1];

function paceOf(rows: PlacedChord[][]): Pace | undefined {
  const gaps: number[] = [];
  const lengths: number[] = [];
  const widths: number[] = [];
  rows.forEach((row) =>
    row.forEach((c, i) => {
      if (!i || !isTimed(row[i - 1], c)) return;
      gaps.push(Math.max(1, c.col - row[i - 1].end));
      lengths.push(row[i - 1].end - row[i - 1].col);
      widths.push(row[i - 1].w);
    })
  );
  if (!gaps.length) return undefined;
  const gap = median(gaps);
  return { gap, columnEm: (shortGap(gap) + median(widths)) / (gap + median(lengths)) };
}

/** The pace of each line: its own, or that of the lines around it if they are tighter. */
function pacesOf(rows: PlacedChord[][]): (Pace | undefined)[] {
  const all = paceOf(rows);
  return rows.map((row) => {
    const own = paceOf([row]);
    return own && all && own.gap <= all.gap ? own : all;
  });
}

/** Gap between two chords that have no words under them. */
function freeGap(a: PlacedChord, b: PlacedChord, pace?: Pace): number {
  if (isHyphen(a) || isHyphen(b)) return SPACE;
  if (isRepeatMark(a) || isRepeatMark(b)) return 0.25;
  const written = b.col - a.end;
  const short = shortGap(written);
  if (!pace || written < pace.gap * 2 || written < 3 || !isTimed(a, b)) return short;
  return Math.max(short, shortGap(pace.gap) + (written - pace.gap) * pace.columnEm);
}

const rowEnd = (chords: PlacedChord[]) =>
  chords.length ? chords[chords.length - 1].x + chords[chords.length - 1].w : 0;

/** Chords over a lyric. */
function pairRow(
  raw: string,
  lyricText: string,
  isRtl: boolean,
  key: number,
  measure: Measure
): SheetRow {
  const chords = readChords(raw, isRtl, key, measure);
  const lyric = lyricText.trimEnd();
  const chars = [...lyric];
  const indent = lyric.search(/\S|$/);

  let indentEm = 0;
  if (indent > 0) {
    indentEm = 0.6;
    const over = chords.filter((c) => c.col < indent);
    if (over.length) {
      const needed = over.reduce((sum, c, i) => sum + c.w + (i ? freeGap(over[i - 1], c) : 0), 0);
      indentEm = Math.min(0.6, Math.max(0.25, (needed + 0.15) / indent));
    }
  }

  const edges = [0]; // edges[i] = where character i starts
  const letterWidths: number[] = [];
  chars.forEach((ch, i) => {
    const w = i < indent ? indentEm : measure(ch, WEIGHT.lyric);
    edges.push(edges[i] + w);
    if (ch.trim()) letterWidths.push(w);
  });
  letterWidths.sort((a, b) => a - b);
  const letter = letterWidths.length ? letterWidths[letterWidths.length >> 1] : 0.5;
  const lyricEnd = edges[chars.length];

  const isPast = (c: PlacedChord) => c.col >= chars.length;
  const pace = paceOf([chords.filter(isPast)]);
  chords.forEach((c, i) => {
    const prev = chords[i - 1];
    const overWords = !isPast(c);
    const min = prev ? prev.x + prev.w + (overWords ? SPACE : freeGap(prev, c, isPast(prev) ? pace : undefined)) : 0;
    const past = c.col - chars.length;
    const wanted = overWords
      ? edges[c.col]
      : Math.min(lyricEnd + past * letter, lyricEnd + (past > 0 ? 0.25 : 0));
    c.x = Math.max(min, wanted);
  });
  return { kind: 'pair', chords, lyric, indentEm, w: Math.max(lyricEnd, rowEnd(chords)) };
}

/**
 * One grid for neighbouring chord-only rows: chords that start in the same column of the
 * file get the same x, and everything moves as close together as the gaps allow.
 */
function alignRows(rows: PlacedChord[][], paces: (Pace | undefined)[]): number[][] {
  const before = new Map<number, [PlacedChord, PlacedChord, Pace | undefined][]>();
  const cols: number[] = [];
  rows.forEach((row, r) =>
    row.forEach((c, i) => {
      if (!before.has(c.col)) {
        before.set(c.col, []);
        cols.push(c.col);
      }
      if (i) before.get(c.col)!.push([row[i - 1], c, paces[r]]);
    })
  );
  cols.sort((a, b) => a - b);
  const x = new Map<number, number>();
  cols.forEach((col, i) => {
    let at = i ? x.get(cols[i - 1])! + 0.15 : 0;
    before.get(col)!.forEach(([a, b, pace]) => {
      at = Math.max(at, x.get(a.col)! + a.w + freeGap(a, b, pace));
    });
    x.set(col, at);
  });
  return rows.map((row) => row.map((c) => x.get(c.col)!));
}

function chordRows(rows: PlacedChord[][], paces = pacesOf(rows), half?: 1 | 2): SheetRow[] {
  const xs = alignRows(rows, paces);
  return rows.map((row, i) => {
    const chords = row.map((c, j) => ({ ...c, x: xs[i][j] }));
    return { kind: 'chords', chords, lyric: '', indentEm: 0, w: rowEnd(chords), half, pace: paces[i] };
  });
}

/** Neighbouring chord-only lines. If they have to be broken, all break at the same column. */
function chordOnlyBlocks(
  raws: string[],
  firstIndex: number,
  isRtl: boolean,
  key: number,
  measure: Measure
): SheetBlock[] {
  const lines = raws.map((raw) => readChords(raw, isRtl, key, measure));
  const paces = pacesOf(lines);
  const whole = chordRows(lines, paces);
  const widest = Math.max(...whole.map((r) => r.w));

  let best: { w: number; a: SheetRow[]; b: SheetRow[] } | undefined;
  const cuts = new Set<number>();
  lines.forEach((line) => line.forEach((c) => cuts.add(c.col)));
  cuts.forEach((cut) => {
    if (lines.some((line) => line.some((c) => c.col < cut && c.end > cut))) return;
    if (!lines.some((line) => line.some((c) => c.col < cut))) return;
    const a = chordRows(lines.map((line) => line.filter((c) => c.col < cut)), paces, 1);
    const b = chordRows(lines.map((line) => line.filter((c) => c.col >= cut)), paces, 2);
    const w = Math.max(...a.map((r) => r.w), ...b.map((r) => r.w));
    if (!best || w < best.w) best = { w, a, b };
  });
  const cut = best && best.w < widest * 0.88 ? best : undefined;

  return whole.map((row, i) => ({
    type: 'rows',
    lineIndex: firstIndex + i,
    h: ROW_EM.chords,
    w: row.w,
    rows: [row],
    folded:
      cut && cut.a[i].chords.length && cut.b[i].chords.length
        ? {
            w: Math.max(cut.a[i].w, cut.b[i].w),
            h: ROW_EM.chords * 2,
            rows: [cut.a[i], cut.b[i]],
            breaksLyric: false,
          }
        : undefined,
  }));
}

/** Best way to put a chords+lyric pair on two rows, if it gets notably narrower. */
function foldPair(
  raw: string,
  lyric: string,
  w0: number,
  isRtl: boolean,
  key: number,
  measure: Measure
): Folded | undefined {
  let best: (Folded & { score: number }) | undefined;
  let last = '';
  const length = Math.max(raw.length, lyric.length);
  for (let max = Math.ceil(length * 0.25); max < length * 0.9; max++) {
    const parts = foldChordLine(raw, lyric, max, isRtl);
    if (parts.length !== 2) continue;
    const signature = `${parts[0].chords}|${parts[0].lyric}`;
    if (signature === last) continue;
    last = signature;
    const rows = parts.map((p) =>
      p.lyric.trim()
        ? pairRow(p.chords, p.lyric, isRtl, key, measure)
        : chordRows([readChords(p.chords, isRtl, key, measure)])[0]
    );
    if (rows.some((r) => !r.chords.length && !r.lyric)) continue;
    const w = Math.max(rows[0].w, rows[1].w);
    const breaksLyric = rows.every((r) => r.lyric !== '');
    const score = w * (breaksLyric ? 1 : 0.9); // rather move chords than break words
    if (!best || score < best.score) {
      best = { score, w, h: ROW_EM[rows[0].kind] + ROW_EM[rows[1].kind], rows, breaksLyric };
    }
  }
  return best && best.w < w0 * 0.88 ? best : undefined;
}

function foldText(text: string, weight: number, w0: number, h: number, measure: Measure) {
  const words = text.split(' ');
  let best: Folded | undefined;
  for (let k = 1; words.length > 2 && k < words.length; k++) {
    const texts = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
    if (!texts[0].trim() || !texts[1].trim()) continue;
    const w = Math.max(measure(texts[0], weight), measure(texts[1], weight));
    if (!best || w < best.w) best = { w, h: h * 2, texts, breaksLyric: true };
  }
  return best && best.w < w0 * 0.88 ? best : undefined;
}

/** The song as blocks that are never split between columns. */
export function buildBlocks(song: ParsedSong, key: number, measure: Measure): SheetBlock[] {
  const isRtl = song.metadata.direction !== 'ltr';
  const { lines } = song;
  const out: SheetBlock[] = [];
  const isChordOnly = (i: number) =>
    i < lines.length && lines[i].type === 'chords' && lines[i + 1]?.type !== 'lyric';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isChordOnly(i)) {
      let end = i;
      while (isChordOnly(end)) end++;
      const raws = lines.slice(i, end).map((l) => l.raw || l.text);
      out.push(...chordOnlyBlocks(raws, i, isRtl, key, measure));
      i = end - 1;
    } else if (line.type === 'chords') {
      const raw = line.raw || line.text;
      const lyric = lines[i + 1].text;
      const row = pairRow(raw, lyric, isRtl, key, measure);
      out.push({
        type: 'rows',
        lineIndex: i,
        h: ROW_EM.pair,
        w: row.w,
        rows: [row],
        folded: foldPair(raw, lyric, row.w, isRtl, key, measure),
      });
      i++; // the lyric is part of this block
    } else if (line.type === 'empty' || !line.text.trim()) {
      out.push({ type: 'empty', lineIndex: i, h: BLANK_EM[0], w: 0 });
    } else {
      const text = line.text.trimEnd();
      const weight = WEIGHT[line.type];
      const h = ROW_EM[line.type];
      const w = measure(text, weight);
      out.push({ type: line.type, lineIndex: i, h, w, text, folded: foldText(text, weight, w, h, measure) });
    }
  }
  while (out.length && out[out.length - 1].type === 'empty') out.pop();
  while (out.length && out[0].type === 'empty') out.shift();
  return out;
}

// ---- Columns --------------------------------------------------------------

interface Span {
  from: number;
  to: number;
  w: number;
}

interface Fit {
  font: number;
  spans: Span[];
  folded: Set<number>;
}

/**
 * The narrowest way to set the blocks, in order, in columns no taller than `maxH`, with at
 * most `maxFolds` broken lines. null when it doesn't fit in `maxW`. Dynamic programming
 * from the last block back: best[i][k] = least width for blocks i.. with k breaks left.
 */
function pack(
  blocks: SheetBlock[],
  maxH: number,
  maxW: number,
  maxFolds: number,
  minBlocks: number
): Omit<Fit, 'font'> | null {
  const n = blocks.length;
  const stride = maxFolds + 1;
  const widths = new Set<number>();
  blocks.forEach((b) => {
    if (b.type === 'empty') return;
    widths.add(Math.ceil(b.w * 5) / 5);
    if (maxFolds && b.folded) widths.add(Math.ceil(b.folded.w * 5) / 5);
  });
  const candidates = Array.from(widths)
    .filter((w) => w <= maxW)
    .sort((a, b) => a - b);

  const best = new Float64Array((n + 1) * stride).fill(Infinity);
  const choice: (Span & { folds: number })[] = [];
  for (let k = 0; k < stride; k++) best[n * stride + k] = -COLUMN_GAP;

  for (let i = n - 1; i >= 0; i--) {
    if (blocks[i].type === 'empty') {
      for (let k = 0; k < stride; k++) best[i * stride + k] = best[(i + 1) * stride + k];
      continue;
    }
    for (const w of candidates) {
      if (w >= best[i * stride]) break;
      let h = 0;
      let folds = 0;
      let count = 0;
      const close = (to: number) => {
        if (count < minBlocks && !(i === 0 && to === n)) return;
        for (let k = folds; k < stride; k++) {
          const total = w + COLUMN_GAP + best[to * stride + k - folds];
          if (total < best[i * stride + k] - 1e-9) {
            best[i * stride + k] = total;
            choice[i * stride + k] = { from: i, to, w, folds };
          }
        }
      };
      let j = i;
      for (; j < n; j++) {
        const b = blocks[j];
        if (b.type === 'empty') {
          h += b.h;
          continue;
        }
        let rowH = b.h;
        let fold = 0;
        if (b.w > w) {
          if (!maxFolds || !b.folded || b.folded.w > w) break;
          rowH = b.folded.h;
          fold = 1;
        }
        if (h + rowH > maxH || folds + fold > maxFolds) break;
        if (fold && j > i) close(j); // the column may also end before this broken line
        h += rowH;
        folds += fold;
        count++;
      }
      if (j > i) close(j);
    }
  }
  if (!(best[maxFolds] <= maxW)) return null;

  const spans: Span[] = [];
  const folded = new Set<number>();
  let i = 0;
  let k = maxFolds;
  while (i < n) {
    if (blocks[i].type === 'empty') {
      i++;
      continue;
    }
    const c = choice[i * stride + k];
    spans.push({ from: c.from, to: c.to, w: c.w });
    for (let j = c.from; j < c.to; j++) if (blocks[j].w > c.w) folded.add(j);
    k -= c.folds;
    i = c.to;
  }
  return { spans, folded };
}

/** Largest font for at most `maxFolds` broken lines. */
function largestFit(
  blocks: SheetBlock[],
  width: number,
  height: number,
  maxFolds: number,
  minBlocks: number
): Fit | null {
  let lo = MIN_FONT;
  const smallest = pack(blocks, height / lo, width / lo, maxFolds, minBlocks);
  if (!smallest) return null;
  let fit: Fit = { font: lo, ...smallest };
  let hi = MAX_FONT;
  while (hi - lo > 0.1) {
    const font = (lo + hi) / 2;
    const packed = pack(blocks, height / font, width / font, maxFolds, minBlocks);
    if (packed) {
      lo = font;
      fit = { font, ...packed };
    } else {
      hi = font;
    }
  }
  return fit;
}

/** Breaks lines only when it pays, or to avoid being clearly smaller than `floor`. */
function chooseFit(
  blocks: SheetBlock[],
  width: number,
  height: number,
  floor: number,
  minBlocks: number
): Fit | null {
  const tries: (Fit | null)[] = [];
  const upTo = (folds: number) => {
    if (tries[folds] === undefined) {
      tries[folds] = largestFit(blocks, width, height, folds, minBlocks);
    }
    return tries[folds];
  };
  const none = upTo(0);
  const one = upTo(1);
  const two = upTo(2);
  let fit = none ?? one ?? two;
  if (!fit) return null;
  const base = fit.font;
  if (one && one.font >= base * 1.1) fit = one;
  if (two && two.font >= base * 1.18 && two.font >= fit.font * 1.07) fit = two;
  if (fit.font < floor * 0.95) {
    for (let folds = 1; folds <= 4; folds++) {
      const more = upTo(folds);
      if (more && more.font > fit.font * 1.03) fit = more;
      if (fit.font >= floor * 0.99) break;
    }
  }
  return fit;
}

/** Same font, nicer breaks: between verses, even columns, no heading left at the bottom. */
function tidyColumns(blocks: SheetBlock[], fit: Fit, width: number, height: number): Span[] {
  const n = blocks.length;
  const count = fit.spans.length;
  if (count < 2 || count > 4) return fit.spans;
  const maxH = height / fit.font;
  const maxW = width / fit.font;
  const isHeading = (i: number) => blocks[i].type === 'directive' || blocks[i].type === 'cue';

  const memo: (Span & { h: number })[][] = [];
  const spansFrom = (from: number) => {
    if (memo[from]) return memo[from];
    const out: (Span & { h: number })[] = [];
    let w = 0;
    let h = 0;
    for (let j = from; j < n; j++) {
      const b = blocks[j];
      const shape = fit.folded.has(j) ? b.folded! : b;
      h += shape.h;
      if (b.type === 'empty') continue;
      w = Math.max(w, shape.w);
      if (h > maxH || w > maxW) break;
      out.push({ from, to: j + 1, w, h });
    }
    return (memo[from] = out);
  };

  let best = fit.spans;
  let bestCost = Infinity;
  const search = (start: number, done: (Span & { h: number })[], usedW: number, penalty: number) => {
    if (penalty - 0.25 * (count - done.length) >= bestCost) return;
    let from = start;
    while (from < n && blocks[from].type === 'empty') from++;
    const isLast = done.length === count - 1;
    for (const span of from < n ? spansFrom(from) : []) {
      const w = usedW + span.w + (done.length ? COLUMN_GAP : 0);
      if (w > maxW + 1e-6) break;
      if (isLast) {
        if (span.to !== n) continue;
        const heights = done.map((s) => s.h).concat(span.h);
        const tallest = Math.max(...heights);
        const cost = penalty + (tallest - Math.min(...heights)) / tallest;
        if (cost < bestCost) {
          bestCost = cost;
          best = done.concat(span);
        }
      } else if (span.to < n) {
        let p = penalty;
        if (blocks[span.to].type !== 'empty') p += 0.3;
        if (isHeading(span.to - 1)) p += 2;
        if (isHeading(span.to)) p -= 0.25;
        search(span.to, done.concat(span), w, p);
      }
    }
  };
  search(0, [], 0, 0);
  return best;
}

/** Re-align chord-only rows that ended up next to each other, broken lines included. */
function alignColumn(column: SheetColumn): void {
  let run: SheetRow[] = [];
  const flush = () => {
    [run.filter((r) => r.half !== 2), run.filter((r) => r.half === 2)].forEach((rows) => {
      const xs = alignRows(rows.map((r) => r.chords), rows.map((r) => r.pace));
      const fits = rows.every(
        (r, i) => !r.chords.length || xs[i][r.chords.length - 1] + r.chords[r.chords.length - 1].w <= column.w + 1e-6
      );
      if (fits) rows.forEach((r, i) => (r.chords = r.chords.map((c, j) => ({ ...c, x: xs[i][j] }))));
    });
    run = [];
  };
  column.blocks.forEach(({ block, rows }) => {
    if (block.type === 'rows' && block.rows![0].kind === 'chords') run.push(...rows!);
    else flush();
  });
  flush();
}

const nonEmpty = (blocks: SheetBlock[], s: Span) =>
  blocks.slice(s.from, s.to).filter((b) => b.type !== 'empty').length;

interface Arranged {
  fit: Fit;
  spans: Span[];
}

/** Font and columns for blocks whose heights are settled. */
function arrange(
  blocks: SheetBlock[],
  box: { width: number; height: number },
  floor: number
): Arranged | null {
  const fit = chooseFit(blocks, box.width, box.height, floor, 1);
  if (!fit) return null;
  const spans = tidyColumns(blocks, fit, box.width, box.height);

  // A column with only a line or two looks odd: avoid it when that is practically free.
  if (spans.length > 1 && spans.some((s) => nonEmpty(blocks, s) < 3)) {
    const other = chooseFit(blocks, box.width, box.height, floor, 3);
    if (other && other.font >= fit.font * 0.98 && other.folded.size <= fit.folded.size) {
      return { fit: other, spans: tidyColumns(blocks, other, box.width, box.height) };
    }
  }
  return { fit, spans };
}

/** The tallest blank lines that don't cost much size or break another line. See BLANK_EM. */
function chooseBlank(
  blocks: SheetBlock[],
  box: { width: number; height: number },
  floor: number
): (Arranged & { blankEm: number }) | null {
  const at = (blankEm: number) => {
    const sized = blocks.map((b) => (b.type === 'empty' ? { ...b, h: blankEm } : b));
    const arranged = arrange(sized, box, floor);
    return arranged && { ...arranged, blankEm };
  };
  const least = at(BLANK_EM[BLANK_EM.length - 1]);
  if (!least || !blocks.some((b) => b.type === 'empty')) return least;
  for (const blankEm of BLANK_EM.slice(0, -1)) {
    const taller = at(blankEm);
    if (
      taller &&
      taller.fit.font >= least.fit.font * (1 - BLANK_COST) &&
      taller.fit.folded.size <= least.fit.folded.size
    ) {
      return taller;
    }
  }
  return least;
}

/** Shares a column's unused height among its blank lines, up to BLANK_MAX each. */
function growBlank(blocks: SheetBlock[], span: Span, fit: Fit, blankEm: number, maxH: number) {
  let used = 0;
  let blanks = 0;
  for (let i = span.from; i < span.to; i++) {
    if (blocks[i].type === 'empty') blanks++;
    else used += fit.folded.has(i) ? blocks[i].folded!.h : blocks[i].h;
  }
  if (!blanks) return blankEm;
  return Math.max(blankEm, Math.min(BLANK_MAX, (maxH - used) / blanks));
}

/**
 * Lay out a song in a `width` x `height` px box. `floor` is the font of the display this
 * replaces. Returns null when nothing fits even at the smallest font.
 */
export function layoutSong(
  song: ParsedSong,
  key: number,
  box: { width: number; height: number },
  floor: number,
  measure: Measure
): BigLayout | null {
  const blocks = buildBlocks(song, key, measure);
  if (!blocks.length) return { fontSize: 20, columns: [], brokenLyrics: 0 };

  const chosen = chooseBlank(blocks, box, floor);
  if (!chosen) return null;
  const { fit, spans, blankEm } = chosen;

  let brokenLyrics = 0;
  const columns = spans.map(({ from, to, w }): SheetColumn => {
    const span = { from, to, w };
    while (blocks[span.to - 1].type === 'empty') span.to--; // separates nothing down there
    const column: SheetColumn = {
      w: span.w,
      blankEm: growBlank(blocks, span, fit, blankEm, box.height / fit.font),
      blocks: [],
    };
    for (let i = span.from; i < span.to; i++) {
      const block = blocks[i];
      const folded = fit.folded.has(i) ? block.folded : undefined;
      if (folded?.breaksLyric) brokenLyrics++;
      column.blocks.push({
        block,
        rows: folded ? folded.rows : block.rows,
        texts: folded ? folded.texts : block.text === undefined ? undefined : [block.text],
      });
    }
    alignColumn(column);
    return column;
  });
  return { fontSize: fit.font * SAFETY, columns, brokenLyrics };
}
