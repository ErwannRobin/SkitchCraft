import { describe, expect, it } from 'vitest';
import type { ImageMetadata } from '../lib/types';
import { cameraName, cameraSummary, detailRows, formatCoordinates, formatDateTaken, formatFileSize, groupEntries, hasLocation, isEmptyMetadata, splitGpsEntries } from './format';

const none: ImageMetadata = {
  cameraMake: null, cameraModel: null, lens: null, exposureTime: null, fNumber: null, iso: null, focalLengthMm: null, focalLength35mm: null,
  exposureBiasEv: null, flash: null, whiteBalance: null, dateTaken: null, orientation: null, gps: null, software: null, artist: null, copyright: null,
  description: null, dpi: null, entries: [],
};

describe('cameraSummary', () => {
  it('joins the exposure settings', () => {
    expect(cameraSummary({ ...none, exposureTime: '1/125 s', fNumber: 2.8, iso: 100, focalLengthMm: 50, focalLength35mm: 75 })).toBe('1/125 s · f/2.8 · ISO 100 · 50 mm (75 mm eq.)');
  });
  it('skips what is missing and the equivalent when it is the same', () => {
    expect(cameraSummary({ ...none, fNumber: 4, focalLengthMm: 35, focalLength35mm: 35 })).toBe('f/4 · 35 mm');
    expect(cameraSummary(none)).toBe('');
    expect(cameraSummary({ ...none, focalLength35mm: 28 })).toBe('28 mm eq.');
  });
});

describe('cameraName', () => {
  it('does not repeat the make', () => {
    expect(cameraName({ ...none, cameraMake: 'Canon', cameraModel: 'Canon EOS R5' })).toBe('Canon EOS R5');
    expect(cameraName({ ...none, cameraMake: 'Mockon', cameraModel: 'M-1' })).toBe('Mockon M-1');
    expect(cameraName({ ...none, cameraModel: 'X' })).toBe('X');
  });
});

describe('formatDateTaken', () => {
  it('keeps the recorded wall-clock time and shows the offset', () => {
    expect(formatDateTaken('2026-07-14T18:32:05+02:00')).toBe('14 Jul 2026, 18:32 (+02:00)');
    expect(formatDateTaken('2026-01-02T03:04:05')).toBe('2 Jan 2026, 03:04');
    expect(formatDateTaken('2026-01-02T03:04:05Z')).toBe('2 Jan 2026, 03:04 (UTC)');
  });
  it('returns unparsable text unchanged', () => { expect(formatDateTaken('yesterday')).toBe('yesterday'); });
});

describe('formatCoordinates', () => {
  it('uses hemisphere letters', () => {
    expect(formatCoordinates({ latitude: 48.8584, longitude: 2.2945 })).toBe('48.8584° N, 2.2945° E');
    expect(formatCoordinates({ latitude: -33.8688, longitude: -151.2093 })).toBe('33.8688° S, 151.2093° W');
  });
});

describe('metadata helpers', () => {
  it('detects an empty file', () => {
    expect(isEmptyMetadata(none)).toBe(true);
    expect(isEmptyMetadata({ ...none, gps: { latitude: 1, longitude: 2, altitudeM: null } })).toBe(false);
    expect(isEmptyMetadata({ ...none, entries: [{ group: 'Image', tag: 'Make', value: 'x' }] })).toBe(false);
  });
  it('lists only the detail rows that exist', () => {
    expect(detailRows({ ...none, lens: 'L', exposureBiasEv: -0.3, dpi: [300, 300] })).toEqual([['Lens', 'L'], ['Exposure bias', '-0.3 EV'], ['Resolution', '300 × 300 dpi']]);
  });
  it('groups entries in first-seen order', () => {
    const g = groupEntries([{ group: 'Image', tag: 'a', value: '1' }, { group: 'GPS', tag: 'b', value: '2' }, { group: 'Image', tag: 'c', value: '3' }]);
    expect(g.map((x) => [x.group, x.rows.length])).toEqual([['Image', 2], ['GPS', 1]]);
  });
  it('formats file sizes', () => { expect(formatFileSize(500)).toBe('500 B'); expect(formatFileSize(3_145_728)).toBe('3.0 MB'); });
});

describe('GPS rows', () => {
  const entries = [{ group: 'Image', tag: 'Make', value: 'x' }, { group: 'GPS', tag: 'GPSLatitude', value: '48 deg' }, { group: 'Other', tag: 'GPSAltitude', value: '3' }];
  it('splits them from the rest', () => {
    const s = splitGpsEntries(entries);
    expect(s.gps.map((e) => e.tag)).toEqual(['GPSLatitude', 'GPSAltitude']);
    expect(s.rest.map((e) => e.tag)).toEqual(['Make']);
  });
  it('detects a location from the rows alone', () => {
    expect(hasLocation({ ...none, entries })).toBe(true);
    expect(hasLocation({ ...none, entries: [entries[0]] })).toBe(false);
    expect(hasLocation({ ...none, gps: { latitude: 1, longitude: 2, altitudeM: null } })).toBe(true);
  });
});
