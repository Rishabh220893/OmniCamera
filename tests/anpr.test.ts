import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAnprClient } from '../server/anprClient';
import { mergePlates } from '../server/plateMerge';
import { buildLogDocument } from '../server/logEntry';

const raw = (text: string, confidence: number) => ({
  text, raw_text: text, confidence, detection_confidence: 0.9, bbox: [1, 2, 3, 4], format_valid: true, corrected: false,
});
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('client posts the JPEG with the key, filters low confidence, and de-duplicates by best read', async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const client = createAnprClient({
    url: 'http://anpr.test:8000/', apiKey: 'k', minConfidence: 0.6,
    fetchImpl: (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return jsonResponse({ plates: [raw('GJ01AB1234', 0.7), raw('GJ01AB1234', 0.95), raw('MH12XY9999', 0.4), raw('', 0.99)] });
    }) as unknown as typeof fetch,
  });
  const reads = await client.detect(Buffer.from([0xff, 0xd8, 0xff]));
  assert.equal(seen!.url, 'http://anpr.test:8000/v1/anpr');
  assert.equal((seen!.init.headers as Record<string, string>)['X-ANPR-Key'], 'k');
  assert.equal((seen!.init.headers as Record<string, string>)['Content-Type'], 'image/jpeg');
  assert.deepEqual(reads.map((r) => [r.text, r.confidence]), [['GJ01AB1234', 0.95]]);
});

test('client throws on service errors so callers can fall back', async () => {
  const client = createAnprClient({ url: 'http://x', fetchImpl: (async () => jsonResponse({ detail: 'no' }, 500)) as unknown as typeof fetch });
  await assert.rejects(client.detect(Buffer.from('x')), /responded 500/);
  await assert.rejects(client.health(), /responded 500/);
});

test('client health returns the service report (device) as-is', async () => {
  const client = createAnprClient({ url: 'http://x', fetchImpl: (async () => jsonResponse({ status: 'ok', device: 'cuda' })) as unknown as typeof fetch });
  assert.equal((await client.health()).device, 'cuda');
});

const read = (text: string, confidence = 0.9) => ({ text, rawText: text, confidence, detectionConfidence: 0.9, bbox: [0, 0, 1, 1] as [number, number, number, number], formatValid: true, corrected: false });

test('ANPR answer is authoritative, including when it finds nothing', () => {
  const found = mergePlates(['AAAA0000'], { reads: [read('GJ01AB1234')] });
  assert.deepEqual(found.plates, ['GJ01AB1234']);
  assert.equal(found.source, 'anpr');
  assert.equal(found.reads[0].confidence, 0.9);
  const none = mergePlates(['HALLUCINATED1'], { reads: [] });
  assert.deepEqual(none.plates, [], "Gemini's plates are ignored when ANPR ran and saw none");
  assert.equal(none.source, 'anpr');
});

test('without ANPR configured, Gemini plates are used (cleaned, de-duplicated)', () => {
  const m = mergePlates(['gj 01-ab 1234', 'GJ01AB1234', ''], null);
  assert.deepEqual(m.plates, ['GJ01AB1234']);
  assert.equal(m.source, 'gemini');
});

test('if ANPR is configured but failed, fall back to Gemini and say so', () => {
  const m = mergePlates(['GJ01AB1234'], { error: new Error('timeout') });
  assert.deepEqual(m.plates, ['GJ01AB1234']);
  assert.equal(m.source, 'gemini-fallback');
});

test('log document carries per-plate confidence and plate source', () => {
  const doc = buildLogDocument({ id: 'c', name: 'Gate', sensitivity: 5, userId: 'u' }, {
    detected_plates: ['GJ01AB1234'], plate_reads: [{ plate: 'GJ01AB1234', confidence: 0.91, formatValid: true, corrected: false }], plate_source: 'anpr',
  }, new Date(0));
  assert.equal(doc.plateSource, 'anpr');
  assert.equal(doc.plateReads[0].confidence, 0.91);
  assert.equal(buildLogDocument({ id: 'c', name: 'G', sensitivity: 5, userId: 'u' }, {}, new Date(0)).plateSource, 'gemini');
});

test('probe distinguishes a wrong key from an outage', async () => {
  const wrongKey = createAnprClient({ url: 'http://x', apiKey: 'bad', fetchImpl: (async () => jsonResponse({ detail: 'no' }, 401)) as unknown as typeof fetch });
  await assert.rejects(wrongKey.probe(), /rejected the API key/);
  const down = createAnprClient({ url: 'http://x', fetchImpl: (async () => jsonResponse({}, 503)) as unknown as typeof fetch });
  await assert.rejects(down.probe(), /responded 503/);
  let sent: Uint8Array | undefined;
  const ok = createAnprClient({ url: 'http://x', apiKey: 'k', fetchImpl: (async (_u: string, init: RequestInit) => { sent = init.body as Uint8Array; return jsonResponse({ plates: [] }); }) as unknown as typeof fetch });
  await ok.probe();
  assert.equal(sent![0], 0xff, 'sends a real JPEG');
  assert.equal(sent![1], 0xd8);
});

test('circuit breaker: after repeated failures the service is skipped without waiting, then retried after the cool-down', async () => {
  let t = 0, calls = 0, healthy = false;
  const client = createAnprClient({
    url: 'http://x', failureThreshold: 3, cooldownMs: 60_000, now: () => t,
    fetchImpl: (async () => { calls++; if (!healthy) throw new Error('connect timeout'); return jsonResponse({ plates: [raw('GJ01AB1234', 0.9)] }); }) as unknown as typeof fetch,
  });
  for (let i = 0; i < 3; i++) await assert.rejects(client.detect(Buffer.from('x')), /connect timeout/);
  assert.equal(calls, 3);
  await assert.rejects(client.detect(Buffer.from('x')), /cool-down/);
  assert.equal(calls, 3, 'no network call (and no timeout wait) while cooling down');
  t = 59_000;
  await assert.rejects(client.detect(Buffer.from('x')), /cool-down/);
  t = 61_000; healthy = true;
  assert.equal((await client.detect(Buffer.from('x')))[0].text, 'GJ01AB1234');
  assert.equal(calls, 4, 'one request is let through after the cool-down and the service is back in use');
  await client.detect(Buffer.from('x')); assert.equal(calls, 5);
});

test('circuit breaker: a success resets the failure count; a failed retry re-opens the cool-down', async () => {
  let t = 0, fail = true, calls = 0;
  const client = createAnprClient({
    url: 'http://x', failureThreshold: 2, cooldownMs: 10_000, now: () => t,
    fetchImpl: (async () => { calls++; if (fail) throw new Error('down'); return jsonResponse({ plates: [] }); }) as unknown as typeof fetch,
  });
  await assert.rejects(client.detect(Buffer.from('x')), /down/);
  fail = false; await client.detect(Buffer.from('x'));            // success resets the count
  fail = true;  await assert.rejects(client.detect(Buffer.from('x')), /down/); // 1 failure only → still closed
  await assert.rejects(client.detect(Buffer.from('x')), /down/);               // 2nd consecutive → opens
  await assert.rejects(client.detect(Buffer.from('x')), /cool-down/);
  t = 10_001;
  await assert.rejects(client.detect(Buffer.from('x')), /down/);               // retry fails → straight back to cool-down
  await assert.rejects(client.detect(Buffer.from('x')), /cool-down/);
});

import { assessFrame, boxFractions, readabilityOf } from '../server/plateReadability';

test('readability follows plate width in pixels', () => {
  assert.equal(readabilityOf(140), 'good');
  assert.equal(readabilityOf(100), 'good');
  assert.equal(readabilityOf(80), 'marginal');
  assert.equal(readabilityOf(59), 'poor');
});

test('the verdict tells a wide scene from a usable one, and says why when nothing is found', () => {
  assert.equal(assessFrame({ width: 1920, height: 1080 }, [{ widthPx: 130, readability: 'good' }]).level, 'readable');
  assert.equal(assessFrame({ width: 1920, height: 1080 }, [{ widthPx: 75, readability: 'marginal' }]).level, 'marginal');
  const small = assessFrame({ width: 1920, height: 1080 }, [{ widthPx: 30, readability: 'poor' }, { widthPx: 40, readability: 'poor' }]);
  assert.equal(small.level, 'too-small');
  assert.match(small.headline, /widest 40 px/);
  const none = assessFrame({ width: 1920, height: 1080 }, []);
  assert.equal(none.level, 'none-found');
  assert.match(none.advice.join(' '), /shrunk 3\.0×.*roughly 90\+ px/s, 'names how small a plate the detector can still find at this width');
  const low = assessFrame({ width: 640, height: 360 }, []);
  assert.match(low.advice.join(' '), /main stream/, 'a low-resolution picture is flagged as a likely sub-stream');
});

test('box fractions are clamped to the picture and survive an empty size', () => {
  assert.deepEqual(boxFractions([100, 50, 300, 150], 1000, 500), [0.1, 0.1, 0.3, 0.3]);
  assert.deepEqual(boxFractions([-5, 0, 1010, 520], 1000, 500), [0, 0, 1, 1]);
  assert.deepEqual(boxFractions([1, 1, 2, 2], 0, 0), [0, 0, 0, 0]);
});

test('a read keeps its box, width and readability, and only the three most confident keep a crop', () => {
  const r = (text: string, confidence: number) => ({ ...read(text, confidence), bbox: [100, 200, 300, 260] as [number, number, number, number], imageWidth: 1000, imageHeight: 500, widthPx: 200, crop: 'JPEGDATA' });
  const m = mergePlates([], { reads: [r('AA11AA1111', 0.7), r('BB22BB2222', 0.95), r('CC33CC3333', 0.8), r('DD44DD4444', 0.9)] });
  const by = Object.fromEntries(m.reads.map((x) => [x.plate, x]));
  assert.deepEqual(by.BB22BB2222.box, [0.1, 0.4, 0.3, 0.52]);
  assert.equal(by.BB22BB2222.readability, 'good');
  assert.equal(by.AA11AA1111.crop, undefined, 'the least confident read drops its crop to keep the log document small');
  assert.equal(m.reads.filter((x) => x.crop).length, 3);
});

test('inspect keeps low-confidence reads and reports the picture size', async () => {
  const client = createAnprClient({
    url: 'http://x', minConfidence: 0.6,
    fetchImpl: (async (url: string) => {
      assert.match(url, /\?crops=1$/);
      return jsonResponse({ plates: [{ ...raw('GJ01AB1234', 0.3), width_px: 45, height_px: 15, crop: 'abc' }], image: { width: 1920, height: 1080 }, elapsed_ms: 80, device: 'cpu' });
    }) as unknown as typeof fetch,
  });
  const seen = await client.inspect(Buffer.from('x'));
  assert.equal(seen.reads.length, 1, 'diagnostics show the weak read that detect() would hide');
  assert.deepEqual([seen.image.width, seen.reads[0].widthPx, seen.reads[0].crop], [1920, 45, 'abc']);
  assert.equal((await createAnprClient({ url: 'http://x', minConfidence: 0.6, fetchImpl: (async () => jsonResponse({ plates: [raw('GJ01AB1234', 0.3)] })) as unknown as typeof fetch }).detect(Buffer.from('x'))).length, 0);
});
