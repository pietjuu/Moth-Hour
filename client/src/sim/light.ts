/*
 * Lamplight. The board is dark by default; every active Desk Lamp lights the
 * cells whose centres lie within its radius (Euclidean distance in cells), so
 * a radius-2 lamp in open floor lights a 13-cell disc. Pests standing in dark
 * cells take reduced damage, and light-seeking pests drift toward the aisle
 * with the most lit cells.
 */

export interface LightSource {
  readonly col: number;
  readonly row: number;
  readonly radius: number;
}

export interface Cell {
  readonly col: number;
  readonly row: number;
}

/** Board cells within `radius` of (col, row), clipped to the board. */
export function cellsInRadius(col: number, row: number, radius: number, cols: number, rows: number): Cell[] {
  const cells: Cell[] = [];
  const reach = Math.floor(radius);
  const limit = radius * radius;
  for (let dr = -reach; dr <= reach; dr++) {
    for (let dc = -reach; dc <= reach; dc++) {
      if (dc * dc + dr * dr > limit) {
        continue;
      }
      const c = col + dc;
      const r = row + dr;
      if (c >= 0 && c < cols && r >= 0 && r < rows) {
        cells.push({ col: c, row: r });
      }
    }
  }
  return cells;
}

/** How many lamps light each cell; index is row * cols + col. */
export function computeLight(cols: number, rows: number, sources: Iterable<LightSource>): Uint8Array {
  const light = new Uint8Array(cols * rows);
  for (const source of sources) {
    for (const cell of cellsInRadius(source.col, source.row, source.radius, cols, rows)) {
      const index = cell.row * cols + cell.col;
      light[index] = Math.min(255, (light[index] ?? 0) + 1);
    }
  }
  return light;
}

/** Number of lit cells in each column. */
export function columnBrightness(light: Uint8Array, cols: number, rows: number): number[] {
  const brightness = new Array<number>(cols).fill(0);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if ((light[row * cols + col] ?? 0) > 0) {
        brightness[col] = (brightness[col] ?? 0) + 1;
      }
    }
  }
  return brightness;
}

/**
 * The column a light-seeking pest in `current` moves to: one step toward the
 * nearest brightest column, or `current` if it is already in a brightest
 * column or the board is completely dark. Ties between equally near
 * brightest columns go to the one nearer the middle of the board, then to
 * the lower index, so steering is fully deterministic.
 */
export function chooseSteerColumn(current: number, brightness: readonly number[]): number {
  let max = 0;
  for (const value of brightness) {
    max = Math.max(max, value);
  }
  if (max === 0 || brightness[current] === max) {
    return current;
  }
  const middle = (brightness.length - 1) / 2;
  let target = -1;
  for (let col = 0; col < brightness.length; col++) {
    if (brightness[col] !== max) {
      continue;
    }
    if (target < 0) {
      target = col;
      continue;
    }
    const distance = Math.abs(col - current);
    const bestDistance = Math.abs(target - current);
    if (distance < bestDistance || (distance === bestDistance && Math.abs(col - middle) < Math.abs(target - middle))) {
      target = col;
    }
  }
  return current + Math.sign(target - current);
}
