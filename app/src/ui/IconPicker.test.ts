import { describe, expect, it } from 'vitest';
import { moveCell, visibleRows, type Cell } from './IconPicker';

const at = (list: 0 | 1, i: number): Cell => ({ list, i });

describe('moveCell (arrow keys in the icon picker)', () => {
  // 10 recent icons (rows of 8: 8 + 2) above 20 results (8 + 8 + 4)
  const move = (key: string, from: Cell) => moveCell(key, from, 10, 20, 8, 7);
  it('moves left and right through both lists', () => {
    expect(move('ArrowRight', at(0, 0))).toEqual(at(0, 1));
    expect(move('ArrowRight', at(0, 9))).toEqual(at(1, 0));
    expect(move('ArrowRight', at(1, 19))).toEqual(at(1, 19));
    expect(move('ArrowLeft', at(1, 0))).toEqual(at(0, 9));
    expect(move('ArrowLeft', at(0, 0))).toEqual(at(0, 0));
  });
  it('moves down a row, into the results, and to the last cell of a short last row', () => {
    expect(move('ArrowDown', at(0, 1))).toEqual(at(0, 9));
    expect(move('ArrowDown', at(0, 5))).toEqual(at(1, 5));
    expect(move('ArrowDown', at(0, 9))).toEqual(at(1, 1));
    expect(move('ArrowDown', at(1, 2))).toEqual(at(1, 10));
    expect(move('ArrowDown', at(1, 14))).toEqual(at(1, 19));
    expect(move('ArrowDown', at(1, 17))).toEqual(at(1, 17));
  });
  it('moves up a row, back to the recent icons, then to the search field', () => {
    expect(move('ArrowUp', at(1, 10))).toEqual(at(1, 2));
    expect(move('ArrowUp', at(1, 1))).toEqual(at(0, 9));
    expect(move('ArrowUp', at(1, 6))).toEqual(at(0, 9));
    expect(move('ArrowUp', at(0, 9))).toEqual(at(0, 1));
    expect(move('ArrowUp', at(0, 1))).toBe('search');
    expect(moveCell('ArrowUp', at(1, 3), 0, 20, 8, 7)).toBe('search');
  });
  it('jumps with Home, End and the Page keys, inside the list', () => {
    expect(move('Home', at(1, 13))).toEqual(at(1, 0));
    expect(move('End', at(1, 3))).toEqual(at(1, 19));
    expect(moveCell('PageDown', at(1, 3), 0, 500, 8, 7)).toEqual(at(1, 59));
    expect(moveCell('PageDown', at(1, 490), 0, 500, 8, 7)).toEqual(at(1, 499));
    expect(moveCell('PageUp', at(1, 3), 0, 500, 8, 7)).toEqual(at(1, 0));
  });
  it('leaves other keys alone, and never leaves an empty list', () => {
    expect(move('Enter', at(1, 0))).toBeNull();
    expect(move('a', at(1, 0))).toBeNull();
    expect(moveCell('ArrowDown', at(0, 2), 3, 0, 8, 7)).toEqual(at(0, 2));
    expect(moveCell('ArrowRight', at(0, 2), 3, 0, 8, 7)).toEqual(at(0, 2));
  });
});

describe('visibleRows (only the rows in view are in the page)', () => {
  it('draws the rows in view plus a margin, never thousands', () => {
    // 2529 icons, 8 a row: 317 rows of 34 px, 7 in view
    expect(visibleRows(0, 238, 317, 34, 2)).toEqual([0, 8]);
    expect(visibleRows(3400, 238, 317, 34, 2)).toEqual([98, 108]);
    expect(visibleRows(1e9, 238, 317, 34, 2)[1]).toBe(316);
    const [first, last] = visibleRows(5000, 238, 317, 34, 2);
    expect((last - first + 1) * 8).toBeLessThan(120);
  });
  it('copes with the results starting below the top of the view, and with no result', () => {
    expect(visibleRows(-120, 238, 317, 34, 2)).toEqual([0, 5]);
    const [first, last] = visibleRows(0, 238, 0, 34, 2);
    expect(last).toBeLessThan(first);
  });
});
