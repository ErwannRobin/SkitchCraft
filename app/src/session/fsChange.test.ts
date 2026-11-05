import { describe, expect, it } from 'vitest';
import { classifyFsChange, indexByPath } from './fsChange';

describe('classifyFsChange', () => {
  it('the source file', () => {
    expect(classifyFsChange({ path: '/p/a.png', kind: 'modified' }, '/p/a.png', '/p')).toBe('source-modified');
    expect(classifyFsChange({ path: '/p/a.png', kind: 'created' }, '/p/a.png', '/p')).toBe('source-modified');
    expect(classifyFsChange({ path: '/p/a.png', kind: 'removed' }, '/p/a.png', '/p')).toBe('source-removed');
  });
  it('the folder, or a file inside it', () => {
    expect(classifyFsChange({ path: '/p', kind: 'modified' }, '/p/a.png', '/p')).toBe('folder');
    expect(classifyFsChange({ path: '/p/', kind: 'created' }, null, '/p')).toBe('folder');
    expect(classifyFsChange({ path: '/p/b.png', kind: 'created' }, '/p/a.png', '/p')).toBe('folder');
  });
  it('anything else is ignored', () => {
    expect(classifyFsChange({ path: '/q/b.png', kind: 'modified' }, '/p/a.png', '/p')).toBeNull();
    expect(classifyFsChange({ path: '/p/sub/b.png', kind: 'modified' }, null, '/p')).toBeNull();
    expect(classifyFsChange({ path: '/p/a.png', kind: 'modified' }, null, null)).toBeNull();
  });
  it('handles Windows separators', () => {
    expect(classifyFsChange({ path: 'C:\\p\\a.png', kind: 'modified' }, 'C:/p/a.png', null)).toBe('source-modified');
  });
});

describe('indexByPath', () => {
  it('keeps the index by path', () => {
    const e = [{ path: '/p/a.png' }, { path: '/p/b.png' }];
    expect(indexByPath(e, '/p/b.png')).toBe(1);
    expect(indexByPath(e, '/p/c.png')).toBeNull();
    expect(indexByPath(e, null)).toBeNull();
  });
});
