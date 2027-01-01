import { describe, expect, it } from 'vitest';
import { keepChordsVisible } from '../components/views/chordPlacement';
import { placeColumns } from './autoFitAnalytic';

describe('placeColumns', () => {
  const place = (reach: number, text: number, columns = 2) =>
    placeColumns({ width: 800, columns, gap: 40, reach, text });

  it('adds the edge margin and keeps the column spacing when there is room', () => {
    const l = place(0, 300);
    expect(l.padLead).toBe(8);
    expect(l.columnGap + 300).toBe(420); // original pitch: 380 + 40
  });

  it('shares the room between all columns when they are full', () => {
    const l = place(410, 380);
    expect(l).toEqual({ padLead: 8, padFar: 16, columnGap: 16, farRoom: 12 });
  });

  it('always fills the width exactly, without narrowing the text', () => {
    for (const [reach, text, cols] of [[0, 300, 2], [410, 380, 2], [395, 360, 2], [250, 240, 3]]) {
      const l = place(reach, text, cols);
      expect(l.padLead + l.padFar + cols * text + (cols - 1) * l.columnGap).toBeCloseTo(800);
      expect(l.padFar).toBeGreaterThanOrEqual(0);
    }
  });

  it('uses only spare width in a single column', () => {
    expect(place(700, 700, 1).padLead).toBe(8);
    expect(place(797, 797, 1).padLead).toBe(3);
  });
});

describe('keepChordsVisible', () => {
  const opts = { columnWidth: 300, farRoom: 10, lyricEnd: 290, fontSize: 20 };
  const at = (text: string, left: number, anchorRight = false) => ({ text, left, anchorRight });

  it('pulls the first chord inside the reading edge', () => {
    const rtl = keepChordsVisible([at('A', 305, true)], [12], { ...opts, isRtl: true });
    expect(rtl[0].left).toBe(300);
    const ltr = keepChordsVisible([at('A', -5)], [12], { ...opts, isRtl: false });
    expect(ltr[0].left).toBe(0);
  });

  it('slides a trailing chord back, but not one over the lyric', () => {
    const r = keepChordsVisible([at('E', 200), at('A', 305)], [12, 12], { ...opts, isRtl: false });
    expect(r.map((p) => p.left)).toEqual([200, 298]);
  });

  it('leaves visible chords alone', () => {
    const p = [at('E', 50), at('A', 62)];
    expect(keepChordsVisible(p, [12, 12], { ...opts, isRtl: false })).toEqual(p);
  });
});
