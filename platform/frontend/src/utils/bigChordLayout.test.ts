import { describe, expect, it } from 'vitest';
import type { ParsedLine, ParsedSong } from '../types';
import { buildBlocks, layoutSong, ROW_EM, type Measure, type SheetRow } from './bigChordLayout';

// Every character is half an em wide, except that spaces are half of that.
const measure: Measure = (text) =>
  [...text].reduce((sum, ch) => sum + (ch === ' ' ? 0.25 : 0.5), 0);

const chords = (raw: string): ParsedLine => ({ type: 'chords', text: raw, raw });
const lyric = (text: string): ParsedLine => ({ type: 'lyric', text });
const song = (lines: ParsedLine[], direction: 'rtl' | 'ltr' = 'ltr'): ParsedSong => ({
  metadata: { title: '', artist: '', credits: '', direction },
  lines,
});
const firstRow = (lines: ParsedLine[], dir: 'rtl' | 'ltr' = 'ltr', key = 0): SheetRow =>
  buildBlocks(song(lines, dir), key, measure)[0].rows![0];
const gaps = (row: SheetRow) =>
  row.chords.slice(1).map((c, i) => +(c.x - row.chords[i].x - row.chords[i].w).toFixed(3));

describe('chords above a lyric', () => {
  it('puts a chord where its letter starts (LTR)', () => {
    const row = firstRow([chords('C     G'), lyric('hello again')]);
    expect(row.chords.map((c) => [c.text, c.x])).toEqual([['C', 0], ['G', 2.75]]);
  });

  it('counts from the right edge in RTL', () => {
    const row = firstRow([chords('   F   Dm'), lyric('אבגד הוזח')], 'rtl');
    // Dm ends at the edge, F ends five characters in: over the second word.
    expect(row.chords.map((c) => [c.text, c.x])).toEqual([['Dm', 0], ['F', 2.25]]);
  });

  it('transposing changes names, not positions', () => {
    const lines = [chords('C     G'), lyric('hello again')];
    const row = firstRow(lines, 'ltr', 1);
    expect(row.chords.map((c) => c.x)).toEqual(firstRow(lines).chords.map((c) => c.x));
    expect(row.chords.map((c) => c.text)).not.toEqual(['C', 'G']);
  });

  it('never lets chords touch, in any key', () => {
    for (const dir of ['ltr', 'rtl'] as const) {
      for (let key = -6; key <= 6; key++) {
        const row = firstRow([chords('Am C F G  A - E x 4'), lyric('abc def')], dir, key);
        expect(row.chords.map((c) => c.text)).toHaveLength(9);
        gaps(row).forEach((gap) => expect(gap).toBeGreaterThanOrEqual(0.2));
      }
    }
  });

  it('pulls in chords written far after the last word', () => {
    const near = firstRow([chords('C            G'), lyric('hello')]);
    const far = firstRow([chords('C                              G'), lyric('hello')]);
    expect(far.w).toBe(near.w);
  });
});

describe('chords after the last word', () => {
  it('keeps phrases apart', () => {
    const row = firstRow([chords('       G  C      G  C'), lyric('hello')]);
    const [inside, between, last] = gaps(row);
    expect(last).toBe(inside);
    expect(between).toBeGreaterThan(inside * 2);
  });
});

describe('chord-only lines', () => {
  it('lines up chords written in the same column', () => {
    const blocks = buildBlocks(
      song([chords('Am    Dm   G   C'), chords('F     E7   G   C'), chords('C#m7  D    G')]),
      0,
      measure
    );
    const xs = blocks.map((b) => b.rows![0].chords.map((c) => c.x));
    expect(xs[1]).toEqual(xs[0]);
    expect(xs[2]).toEqual(xs[0].slice(0, 3));
  });

  it('keeps a skipped bar visible on a line of its own', () => {
    const [normal, skipped] = gaps(firstRow([chords('G   Em      D')]));
    expect(skipped).toBeGreaterThan(normal * 2);
  });

  it('keeps a skipped bar above the chord it lasts through', () => {
    const [full, held] = buildBlocks(
      song([chords('G   D   C   D'), chords('G   Em      D')]),
      0,
      measure
    ).map((b) => b.rows![0].chords.map((c) => c.x));
    expect(held).toEqual([full[0], full[1], full[3]]);
  });

  it('keeps phrases apart, in RTL too', () => {
    for (const dir of ['ltr', 'rtl'] as const) {
      const [inside, between, last] = gaps(firstRow([chords('G  C      G  C')], dir));
      expect(last).toBe(inside);
      expect(between).toBeGreaterThan(inside * 2);
    }
  });

  it('keeps phrases apart next to a loosely written line', () => {
    const blocks = buildBlocks(
      song([chords('C      C      Dm     Dm     G    G    G'), chords('G C    G C    G C')]),
      0,
      measure
    );
    const [inside, between] = gaps(blocks[1].rows![0]);
    expect(between).toBeGreaterThan(inside * 2);
  });

  it('does not widen evenly spaced chords, or the gap to a repeat mark', () => {
    expect(gaps(firstRow([chords('G        D        C')]))).toEqual([0.8, 0.8]);
    expect(gaps(firstRow([chords('G  D  C            x4')]))).toEqual([0.35, 0.35, 0.25]);
  });

  it('keeps one space on both sides of a hyphen', () => {
    expect(gaps(firstRow([chords('A   -   B - C')]))).toEqual([0.2, 0.2, 0.2, 0.2]);
  });
});

describe('layoutSong', () => {
  const verse = [
    chords('C         G        Am       F'),
    lyric('some words that are sung here now'),
    chords('C     G      C'),
    lyric('and a shorter line'),
  ];
  const long = song(Array.from({ length: 9 }, () => [...verse, { type: 'empty', text: '' } as ParsedLine]).flat());

  it('fits the box and loses nothing, whatever the box', () => {
    for (const [width, height] of [[788, 1240], [1268, 740], [600, 900], [350, 600]]) {
      const layout = layoutSong(long, 0, { width, height }, 0, measure)!;
      const { fontSize, columns } = layout;
      const used = columns.reduce((sum, c) => sum + c.w, 0) + columns.length - 1;
      expect(used * fontSize).toBeLessThanOrEqual(width);
      let chordCount = 0;
      let words = '';
      columns.forEach((column) => {
        let h = 0;
        column.blocks.forEach(({ block, rows }) => {
          if (!rows) h += block.type === 'empty' ? column.blankEm : ROW_EM[block.type as 'lyric'];
          rows?.forEach((row) => {
            h += ROW_EM[row.kind];
            chordCount += row.chords.length;
            words += row.lyric.replace(/ /g, '');
            expect(row.w).toBeLessThanOrEqual(column.w + 1e-6);
          });
        });
        expect(h * fontSize).toBeLessThanOrEqual(height);
      });
      expect(chordCount).toBe(9 * 7);
      expect(words).toBe('somewordsthataresungherenowandashorterline'.repeat(9));
    }
  });

  it('makes blank lines easy to see, using height that is spare', () => {
    const blank = { type: 'empty', text: '' } as ParsedLine;
    const roomy = song([...verse, blank, ...verse]);
    expect(layoutSong(roomy, 0, { width: 788, height: 1240 }, 0, measure)!.columns[0].blankEm).toBe(1.2);
    layoutSong(long, 0, { width: 788, height: 1240 }, 0, measure)!.columns.forEach((c) => {
      expect(c.blankEm).toBeGreaterThanOrEqual(0.5);
      expect(c.blankEm).toBeLessThanOrEqual(1.2);
      expect(c.blocks[c.blocks.length - 1].block.type).not.toBe('empty');
    });
  });

  it('shrinks blank lines rather than the song when they are many', () => {
    const blank = { type: 'empty', text: '' } as ParsedLine;
    const sparse = song(Array.from({ length: 30 }, () => [lyric('la la'), blank]).flat());
    const box = { width: 90, height: 1000 };
    const layout = layoutSong(sparse, 0, box, 0, measure)!;
    expect(layout.columns[0].blankEm).toBeLessThan(0.7);
    expect(layout.fontSize).toBeGreaterThan((0.9 * box.height) / (30 * 1.2 + 29 * 0.5));
  });

  it('keeps a skipped bar in the finished layout', () => {
    const solo = song([chords('G   Em      D'), { type: 'empty', text: '' }, ...verse]);
    const layout = layoutSong(solo, 0, { width: 788, height: 1240 }, 0, measure)!;
    const [normal, skipped] = gaps(layout.columns[0].blocks[0].rows![0]);
    expect(skipped).toBeGreaterThan(normal * 2);
  });

  it('copes with a song that has no lines', () => {
    expect(layoutSong(song([]), 0, { width: 788, height: 1240 }, 0, measure)!.columns).toEqual([]);
  });

  it('breaks no line when that gains little', () => {
    const short = song([chords('C   G'), lyric('one two three'), chords('C   G'), lyric('four five six')]);
    expect(layoutSong(short, 0, { width: 788, height: 1240 }, 0, measure)!.brokenLyrics).toBe(0);
  });
});
