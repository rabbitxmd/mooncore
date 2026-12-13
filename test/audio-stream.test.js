import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openAudioStream } from '../src/Calls/core/media/audio-stream.js';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = hasFfmpeg ? false : 'ffmpeg not installed';

const makeTone = (dir, seconds) => {
    const path = join(dir, `tone-${seconds}.wav`);
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
        '-i', `sine=frequency=440:sample_rate=16000:duration=${seconds}`, path]);
    assert.equal(r.status, 0, String(r.stderr));
    return path;
};

const drain = async (stream) => {
    let frames = 0;
    let samples = 0;
    let peakAbs = 0;
    for (;;) {
        await stream.ready();
        const out = stream.pull();
        if (out === undefined) break;
        if (out === null) continue;
        frames++;
        samples += out.length;
        for (let i = 0; i < out.length; i++) peakAbs = Math.max(peakAbs, Math.abs(out[i]));
    }
    return { frames, samples, peakAbs };
};

test('streams the whole file in fixed frames, padding the last one', { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'audio-stream-'));
    try {
        const path = makeTone(dir, 2.5); // 40 000 samples at 16 kHz
        const stream = await openAudioStream(path, { sampleRate: 16_000, chunkSamples: 960 });
        const { frames, samples, peakAbs } = await drain(stream);
        assert.equal(frames, Math.ceil(40_000 / 960));
        assert.equal(samples, frames * 960);
        assert.ok(peakAbs > 0.1 && peakAbs <= 1, `tone should be audible, got peak ${peakAbs}`);
        assert.equal(stream.finished, true);
        stream.close();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('memory stays bounded however long the file is', { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'audio-stream-'));
    try {
        const path = makeTone(dir, 30);
        const stream = await openAudioStream(path, { sampleRate: 16_000, chunkSamples: 960, bufferSeconds: 1 });
        const { frames } = await drain(stream);
        const { peakBufferedBytes, maxBufferedBytes } = stream.stats();
        assert.equal(frames, Math.ceil(30 * 16_000 / 960));
        // One ffmpeg pipe write can add up to 64 KB past the limit before the pause takes effect
        assert.ok(peakBufferedBytes <= maxBufferedBytes + 64 * 1024, `peak ${peakBufferedBytes} over ${maxBufferedBytes}`);
        stream.close();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('pull returns null while waiting and never blocks', { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'audio-stream-'));
    try {
        const stream = await openAudioStream(makeTone(dir, 0.5), { sampleRate: 16_000, chunkSamples: 960 });
        const first = stream.pull();
        assert.ok(first === null || first instanceof Float32Array);
        await stream.ready();
        assert.ok(stream.pull() instanceof Float32Array);
        stream.close();
        assert.equal(stream.pull(), null);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('rejects when the ffmpeg binary is missing', async () => {
    await assert.rejects(openAudioStream('/nope.wav', { ffmpegBin: '/definitely/not/ffmpeg' }), /ffmpeg not available/);
});

test('rejects invalid options', async () => {
    await assert.rejects(openAudioStream('x.wav', { chunkSamples: 0 }), RangeError);
});

test('a short read in mid-stream never pads a frame with zeros', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'audio-stream-'));
    try {
        // A stand-in for ffmpeg that ignores its arguments and writes a counting ramp of 16-bit
        // samples in odd-sized pieces (1 000 samples, not a multiple of the 960-sample frame) with gaps.
        const fake = join(dir, 'fake-ffmpeg.mjs');
        writeFileSync(fake, [
            '#!/usr/bin/env node',
            'let next = 1;',
            'const total = 5000;',
            'const send = () => {',
            '  if (next > total) process.exit(0);',
            '  const n = Math.min(1000, total - next + 1);',
            '  const b = Buffer.alloc(n * 2);',
            '  for (let i = 0; i < n; i++) b.writeInt16LE(next + i, i * 2);',
            '  next += n;',
            '  process.stdout.write(b, () => setTimeout(send, 15));',
            '};',
            'send();'
        ].join('\n'));
        chmodSync(fake, 0o755);
        const stream = await openAudioStream('ignored', { sampleRate: 16_000, chunkSamples: 960, ffmpegBin: fake });
        const seen = [];
        for (let guard = 0; guard < 5000; guard++) {
            const out = stream.pull();
            if (out === undefined) break;
            if (out === null) {
                await new Promise((resolve) => setTimeout(resolve, 5));
                continue;
            }
            for (let i = 0; i < out.length; i++) seen.push(Math.round(out[i] * 32768));
        }
        assert.equal(seen.length, 6 * 960, '5 000 samples make 6 frames, the last one padded');
        for (let i = 0; i < 5000; i++) assert.equal(seen[i], i + 1, `sample ${i} is where it was written`);
        assert.ok(seen.slice(5000).every((v) => v === 0), 'only the tail of the last frame is zero');
        stream.close();
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
