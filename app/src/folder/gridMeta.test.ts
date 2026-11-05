import { describe, expect, it } from 'vitest';
import { formatBytes, sortEntries } from './gridMeta';
import type { FolderEntry } from '../lib/types';

const e = (name: string, size: number, modifiedMs: number): FolderEntry => ({ path: `/x/${name}`, name, size, modifiedMs });
const list = [e('img10.png', 300, 3), e('img2.png', 100, 2), e('Img1.png', 200, 1)];
const names = (a: FolderEntry[]) => a.map((x) => x.name);

describe('sortEntries', () => {
  it('sorts names naturally', () => {
    expect(names(sortEntries(list, { key: 'name', descending: false }))).toEqual(['Img1.png', 'img2.png', 'img10.png']);
    expect(names(sortEntries(list, { key: 'name', descending: true }))).toEqual(['img10.png', 'img2.png', 'Img1.png']);
  });
  it('sorts by modified and size', () => {
    expect(names(sortEntries(list, { key: 'modified', descending: true }))).toEqual(['img10.png', 'img2.png', 'Img1.png']);
    expect(names(sortEntries(list, { key: 'size', descending: false }))).toEqual(['img2.png', 'Img1.png', 'img10.png']);
  });
  it('sorts by supplied dimensions, ties by name, without mutating the input', () => {
    const dims = (x: FolderEntry) => (x.name === 'img2.png' ? 50 : 10);
    expect(names(sortEntries(list, { key: 'dimensions', descending: true }, dims))).toEqual(['img2.png', 'Img1.png', 'img10.png']);
    expect(names(list)).toEqual(['img10.png', 'img2.png', 'Img1.png']);
  });
});

describe('formatBytes', () => {
  it('formats units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
    expect(formatBytes(-1)).toBe('');
  });
});
