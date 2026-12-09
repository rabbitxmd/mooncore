import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BITRATE_LIMITS, createBitrateController } from '../src/Calls/media/media/bitrate-controller.js';

const good = { lossPercent: 0, rttMs: 50, jitterMs: 5 };
const bad = { lossPercent: 12, rttMs: 120, jitterMs: 30 };

test('starts at the default bitrate and never leaves the limits', () => {
    const c = createBitrateController();
    assert.equal(c.current().bitrate, BITRATE_LIMITS.start);
    for (let i = 0; i < 50; i++) c.update(bad);
    assert.equal(c.current().bitrate, BITRATE_LIMITS.min);
    for (let i = 0; i < 500; i++) c.update(good);
    assert.equal(c.current().bitrate, BITRATE_LIMITS.max);
});

test('congestion lowers the bitrate immediately', () => {
    const c = createBitrateController();
    const d = c.update(bad);
    assert.equal(d.state, 'down');
    assert.equal(d.bitrate, Math.floor(15_000 * 0.8));
});

test('recovery needs several clean reports in a row before it steps up', () => {
    const c = createBitrateController();
    c.update(bad);
    const low = c.current().bitrate;
    assert.equal(c.update(good).state, 'hold');
    assert.equal(c.update(good).state, 'hold');
    const up = c.update(good);
    assert.equal(up.state, 'up');
    assert.equal(up.bitrate, low + 1_000);
});

test('a middling report resets the clean streak and holds', () => {
    const c = createBitrateController();
    c.update(bad);
    c.update(good);
    c.update(good);
    const mid = c.update({ lossPercent: 2, rttMs: 200, jitterMs: 30 });
    assert.equal(mid.state, 'hold');
    assert.equal(c.update(good).state, 'hold', 'streak was reset');
});

test('FEC target follows the measured loss and is capped', () => {
    const c = createBitrateController();
    assert.equal(c.update({ lossPercent: 3, rttMs: 50, jitterMs: 5 }).packetLossPercent, 6);
    assert.equal(c.update({ lossPercent: 90, rttMs: 50, jitterMs: 5 }).packetLossPercent, 25);
});

test('rejects an invalid range', () => {
    assert.throws(() => createBitrateController({ min: 10_000, max: 8_000 }), RangeError);
});
