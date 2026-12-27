/*
 * The letters of DEVFORGE as chamfered blocks, the way a chisel would cut
 * them. Drawn here rather than loaded from a font: it is eight shapes, and the
 * 3D scene and the flat fallback then share one source.
 *
 * Units: every letter is 10 tall, y points up, the origin is bottom left.
 */

export type Point = readonly [number, number];

export interface Glyph {
  width: number;
  outline: readonly Point[];
  hole?: readonly Point[];
}

export const GLYPH_HEIGHT = 10;
const LETTER_GAP = 1.1;
const ROW_GAP = 1.6;

const GLYPHS: Record<string, Glyph> = {
  D: {
    width: 7.2,
    outline: [[0, 0], [5.2, 0], [7.2, 2], [7.2, 8], [5.2, 10], [0, 10]],
    hole: [[2.4, 2.2], [4.2, 2.2], [4.8, 2.8], [4.8, 7.2], [4.2, 7.8], [2.4, 7.8]],
  },
  E: {
    width: 6.4,
    outline: [
      [0, 0], [6.4, 0], [6.4, 2.2], [2.4, 2.2], [2.4, 3.9], [5.6, 3.9],
      [5.6, 6.1], [2.4, 6.1], [2.4, 7.8], [6.4, 7.8], [6.4, 10], [0, 10],
    ],
  },
  V: {
    width: 7.8,
    outline: [[2.6, 0], [5.2, 0], [7.8, 10], [5.3, 10], [3.9, 4], [2.5, 10], [0, 10]],
  },
  F: {
    width: 6.2,
    outline: [
      [0, 0], [2.4, 0], [2.4, 3.6], [5.5, 3.6], [5.5, 5.8], [2.4, 5.8],
      [2.4, 7.8], [6.2, 7.8], [6.2, 10], [0, 10],
    ],
  },
  O: {
    width: 7.4,
    outline: [[2, 0], [5.4, 0], [7.4, 2], [7.4, 8], [5.4, 10], [2, 10], [0, 8], [0, 2]],
    hole: [
      [3, 2.2], [4.4, 2.2], [5, 2.8], [5, 7.2], [4.4, 7.8], [3, 7.8],
      [2.4, 7.2], [2.4, 2.8],
    ],
  },
  R: {
    width: 7.3,
    outline: [
      [0, 0], [2.4, 0], [2.4, 3.3], [3.4, 3.3], [4.7, 0], [7.3, 0], [5.8, 3.8],
      [7.1, 5.1], [7.1, 8.2], [5.3, 10], [0, 10],
    ],
    hole: [[2.4, 5.4], [4.2, 5.4], [4.7, 5.9], [4.7, 7.3], [4.2, 7.8], [2.4, 7.8]],
  },
  G: {
    width: 7.2,
    outline: [
      [2, 0], [7.2, 0], [7.2, 5.6], [3.9, 5.6], [3.9, 3.7], [4.9, 3.7],
      [4.9, 2.2], [3, 2.2], [2.4, 2.8], [2.4, 7.2], [3, 7.8], [6.9, 7.8],
      [6.9, 10], [2, 10], [0, 8], [0, 2],
    ],
  },
};

export interface PlacedGlyph {
  letter: string;
  glyph: Glyph;
  /** Centre of the letter, with the middle of the whole word at 0, 0. */
  x: number;
  y: number;
}

export interface WordLayout {
  width: number;
  height: number;
  letters: PlacedGlyph[];
}

/** Sets the rows one above the other, each centred. */
export function layoutWord(rows: readonly string[]): WordLayout {
  const rowWidth = (row: string): number =>
    [...row].reduce((sum, letter) => sum + GLYPHS[letter]!.width, 0) +
    LETTER_GAP * (row.length - 1);

  const width = Math.max(...rows.map(rowWidth));
  const height = rows.length * GLYPH_HEIGHT + (rows.length - 1) * ROW_GAP;

  const letters = rows.flatMap((row, rowIndex) => {
    let cursor = -rowWidth(row) / 2;
    const y =
      height / 2 - GLYPH_HEIGHT / 2 - rowIndex * (GLYPH_HEIGHT + ROW_GAP);

    return [...row].map((letter) => {
      const glyph = GLYPHS[letter]!;
      const x = cursor + glyph.width / 2;
      cursor += glyph.width + LETTER_GAP;
      return { letter, glyph, x, y };
    });
  });

  return { width, height, letters };
}

/** The word as one SVG path (y down), for when there is no 3D. */
export function wordPath(layout: WordLayout): string {
  return layout.letters
    .flatMap(({ glyph, x, y }) =>
      [glyph.outline, glyph.hole ?? []]
        .filter((ring) => ring.length > 0)
        .map(
          (ring) =>
            `M${ring
              .map(
                ([px, py]) =>
                  `${(layout.width / 2 + x - glyph.width / 2 + px).toFixed(2)} ${(
                    layout.height / 2 -
                    y +
                    GLYPH_HEIGHT / 2 -
                    py
                  ).toFixed(2)}`,
              )
              .join("L")}Z`,
        ),
    )
    .join("");
}
