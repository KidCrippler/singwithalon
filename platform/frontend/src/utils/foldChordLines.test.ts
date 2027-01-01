import { describe, expect, it } from 'vitest';
import { foldChordLine } from './foldChordLines';

describe('foldChordLine', () => {
  it('leaves a line that fits alone', () => {
    expect(foldChordLine('C   G', 'hello you', 20, false)).toEqual([
      { chords: 'C   G', lyric: 'hello you' },
    ]);
  });

  it('keeps LTR chords above the same words', () => {
    const rows = foldChordLine('C     G      Am', 'hello again  my friend', 13, false);
    expect(rows).toEqual([
      { chords: 'C     G', lyric: 'hello again' },
      { chords: 'Am', lyric: 'my friend' },
    ]);
  });

  it('keeps RTL chords above the same words (chord line is anchored at its END)', () => {
    // Reading edge = right: Dm sits over the first word, F over the second.
    const lyric = 'אבגד הוזח טיכל';
    const chords = '   C    F   Dm';
    const rows = foldChordLine(chords, lyric, 10, true);
    expect(rows).toEqual([
      { chords: 'F   Dm', lyric: 'אבגד הוזח' },
      { chords: 'C', lyric: 'טיכל' },
    ]);
  });

  it('never splits a chord or loses one', () => {
    const chords = 'Dm   F/C   BbMaj7   A7sus4   Gm7   C#m7b5';
    for (const isRtl of [true, false]) {
      for (let max = 8; max < 45; max++) {
        const rows = foldChordLine(chords, 'x'.repeat(30), max, isRtl);
        const parts = rows.map((r) => r.chords.trim().split(/\s+/).filter(Boolean));
        const flat = (isRtl ? parts.reverse() : parts).flat();
        expect(flat).toEqual(chords.split(/\s+/));
        expect(Math.max(...rows.map((r) => Math.max(r.chords.length, r.lyric.length)))).toBeLessThanOrEqual(max);
      }
    }
  });

  it('keeps an inline {directive} in one piece', () => {
    const rows = foldChordLine('C G {play it softly} Am F', '', 20, false);
    expect(rows.some((r) => r.chords.includes('{play it softly}'))).toBe(true);
  });
});
