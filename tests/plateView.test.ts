import { test } from 'node:test';
import assert from 'node:assert/strict';
import { containRect, mergeFeed, platesFromAnswer } from '../src/lib/plateView';

test('a 16:9 picture in a 16:9 window fills it; in a taller window it has bars above and below', () => {
  assert.deepEqual(containRect(1600, 900, 16 / 9), { left: 0, top: 0, width: 1600, height: 900 });
  const tall = containRect(1000, 1000, 16 / 9);
  assert.equal(tall.left, 0); assert.equal(tall.width, 1000);
  assert.ok(Math.abs(tall.height - 562.5) < 1e-9 && Math.abs(tall.top - 218.75) < 1e-9);
  const wide = containRect(2000, 600, 4 / 3);
  assert.deepEqual([wide.left, wide.top, wide.width, wide.height], [600, 0, 800, 600]);
});

test('containRect does not divide by zero before the picture size is known', () => {
  assert.deepEqual(containRect(0, 0, 1.7), { left: 0, top: 0, width: 0, height: 0 });
  assert.deepEqual(containRect(800, 600, 0), { left: 0, top: 0, width: 800, height: 600 });
});

test('plate reads are taken from an answer without trusting its shape', () => {
  assert.deepEqual(platesFromAnswer(null), []);
  assert.deepEqual(platesFromAnswer({ plate_reads: 'x' }), []);
  const got = platesFromAnswer({ plate_reads: [
    { plate: 'GJ01AB1234', confidence: 0.91, formatValid: true, box: [0.1, 0.2, 0.3, 0.25], widthPx: 120, readability: 'good', crop: 'AAA' },
    { plate: '', confidence: 1 }, null, { plate: 'MH12XY9999', confidence: 0.7, box: [0, 1] , readability: 'weird' },
  ] });
  assert.equal(got.length, 2);
  assert.deepEqual(got[0].box, [0.1, 0.2, 0.3, 0.25]);
  assert.equal(got[1].box, undefined, 'a malformed box is dropped, not drawn');
  assert.equal(got[1].readability, undefined);
});

test('the feed keeps the newest read of each plate and does not lose its crop to a later read without one', () => {
  let feed = mergeFeed([], [{ plate: 'A', confidence: 0.9, crop: 'CROP' }, { plate: 'B', confidence: 0.8 }], 1);
  feed = mergeFeed(feed, [{ plate: 'A', confidence: 0.95 }], 2);
  assert.deepEqual(feed.map((f) => f.plate), ['A', 'B']);
  assert.equal(feed[0].crop, 'CROP');
  assert.equal(feed[0].at, 2);
  assert.equal(mergeFeed(Array.from({ length: 8 }, (_, i) => ({ plate: `P${i}`, confidence: 1, at: 0 })), [{ plate: 'NEW', confidence: 1 }], 3).length, 8, 'capped');
});

import { coverRect } from '../src/lib/plateView';
import { backoffMs } from '../src/lib/plateScan';

test('a picture shown cover fills the tile and the overflow is cropped, so a box has to be mapped through the cropped rectangle', () => {
  // A 16:9 picture in a square tile: scaled to the tile's height, cropped left and right.
  const r = coverRect(100, 100, 16 / 9);
  assert.ok(Math.abs(r.width - 177.78) < 0.01 && r.height === 100 && r.top === 0 && Math.abs(r.left + 38.89) < 0.01);
  // A plate at the picture's horizontal centre stays at the tile's centre.
  const x = r.left + 0.5 * r.width; assert.ok(Math.abs(x - 50) < 1e-9);
  assert.deepEqual(coverRect(1600, 900, 16 / 9), { left: 0, top: 0, width: 1600, height: 900 });
  const tallPicture = coverRect(200, 100, 1); // square picture in a wide tile: fills the width, cropped top and bottom
  assert.deepEqual(tallPicture, { left: 0, top: -50, width: 200, height: 200 });
  assert.deepEqual(coverRect(0, 0, 1.7), { left: 0, top: 0, width: 0, height: 0 });
});

test('failed plate scans back off: the interval, doubling, never more than a minute', () => {
  assert.equal(backoffMs(6000, 0), 6000);
  assert.equal(backoffMs(6000, 1), 12000);
  assert.equal(backoffMs(6000, 3), 48000);
  assert.equal(backoffMs(6000, 20), 60000);
});

import { scanFailure } from '../src/lib/plateScan';

test('a failed scan is reported in terms of its cause', () => {
  assert.deepEqual(scanFailure({ name: 'SecurityError', message: 'tainted' }), { kind: 'blocked' });
  assert.deepEqual(scanFailure(new Error('not configured')), { kind: 'not-configured' });
  assert.deepEqual(scanFailure(new Error('ANPR service responded 500')), { kind: 'error', message: 'ANPR service responded 500' });
});
