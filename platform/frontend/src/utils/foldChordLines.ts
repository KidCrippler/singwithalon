/**
 * Folds a chord line and the lyric under it into several shorter rows, so a song can
 * be read at a comfortable size on a narrow screen without scrolling sideways.
 *
 * Chords and lyrics are aligned on a monospace grid, measured from the READING edge:
 * in LTR songs both strings start there; in RTL songs the lyric starts there but the
 * chord line (displayed LTR, right-aligned) ENDS there. Cutting both at the same
 * distance from that edge keeps every chord above its syllable.
 */

export interface FoldedRow {
  chords: string;
  lyric: string;
}

const reverse = (s: string) => [...s].reverse().join('');
const isGap = (ch: string | undefined) => ch === undefined || ch === ' ';

/** Whether cutting `s` before index `i` would split a word/chord. */
const splitsToken = (s: string, i: number) => !isGap(s[i - 1]) && !isGap(s[i]);

/** Whether index `i` falls inside an inline {directive} (works on reversed text too). */
function splitsDirective(s: string, i: number): boolean {
  const before = s.slice(0, i);
  const braces = (before.match(/[{}]/g) || []).length;
  return braces % 2 === 1;
}

function findCut(chords: string, lyric: string, max: number): number {
  const chordsOk = (i: number) => !splitsToken(chords, i) && !splitsDirective(chords, i);
  // Prefer a cut that keeps both whole, but not one that leaves a nearly empty row.
  for (let i = max; i >= max * 0.4; i--) {
    if (chordsOk(i) && !splitsToken(lyric, i)) return i;
  }
  for (let i = max; i > 0; i--) {
    if (chordsOk(i)) return i;
  }
  return max;
}

export function foldChordLine(
  chords: string,
  lyric: string,
  maxChars: number,
  isRtl: boolean
): FoldedRow[] {
  const max = Math.max(1, Math.floor(maxChars));
  // Work in "distance from the reading edge" coordinates.
  let c = isRtl ? reverse(chords) : chords;
  let l = lyric;
  const rows: FoldedRow[] = [];

  const push = (chordPart: string, lyricPart: string) => {
    const text = chordPart.trimEnd();
    rows.push({ chords: isRtl ? reverse(text) : text, lyric: lyricPart.trimEnd() });
  };

  while (c.trimEnd().length > max || l.trimEnd().length > max) {
    const cut = findCut(c, l, max);
    push(c.slice(0, cut), l.slice(0, cut));
    c = c.slice(cut);
    l = l.slice(cut);
    // Drop the indent both lines share, so the next row starts at the edge.
    while ((c || l) && isGap(c[0]) && isGap(l[0])) {
      c = c.slice(1);
      l = l.slice(1);
    }
  }
  if (c.trim() || l.trim() || rows.length === 0) push(c, l);
  return rows;
}
