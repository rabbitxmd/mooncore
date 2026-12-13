import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WaAudioEngine } from '../src/Calls/core/media/WaAudioEngine.js';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = hasFfmpeg ? false : 'ffmpeg not installed';

const makeTone = (dir, seconds) => {
    const path = join(dir, `tone-${seconds}.wav`);
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi',
        '-i', `sine=frequency=440:sample_rate=16000:duration=${seconds}`, path]);
    assert.equal(r.status, 0, String(r.stderr));
    return path;
};

const peak = (chunk) => chunk.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test('plays a file through the stream, signals the end once, then sends silence', { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'audio-engine-'));
    try {
        const path = makeTone(dir, 1); // 16 000 samples = 16.67 chunks of 960
        const engine = new WaAudioEngine();
        let finished = 0;
        engine.setOnAudioFinished(() => { finished++; });
        await engine.loadAudioFile(path);
        assert.equal(engine.audioBuffer, null, 'the file is not decoded into one buffer');
        // Real playback pulls one chunk per tick while ffmpeg keeps ahead; here a pull that finds the
        // read-ahead empty (an underrun, played as silence) waits for more data and tries again.
        let audible = 0;
        for (let guard = 0; audible < 17 && guard < 5000; guard++) {
            const before = engine.streamUnderruns;
            const chunk = engine.getNextChunk();
            if (engine.streamUnderruns > before) {
                await tick();
                continue;
            }
            if (peak(chunk) > 0.05) audible++;
        }
        assert.equal(audible, 17, 'every chunk of the file carries the tone, including the padded last one');
        // ffmpeg reports its exit a moment after the last frame; later ticks find the end.
        for (let guard = 0; finished === 0 && guard < 200; guard++) {
            assert.equal(peak(engine.getNextChunk()), 0, 'after the last frame only silence is sent');
            await tick();
        }
        assert.equal(finished, 1);
        assert.equal(engine.audioStream, null, 'ffmpeg is released once the file ends');
        for (let i = 0; i < 3; i++) assert.equal(peak(engine.getNextChunk()), 0);
        await tick();
        assert.equal(finished, 1, 'the end is signalled once');
        engine.stop();
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a missing file rejects when it is loaded', { skip }, async () => {
    const engine = new WaAudioEngine();
    await assert.rejects(engine.loadAudioFile('/nonexistent/file.wav'), /File not found/);
    engine.stop();
});

test('a file that is not audio rejects when it is loaded', { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'audio-engine-'));
    try {
        const path = join(dir, 'not-audio.wav');
        writeFileSync(path, 'this is not audio');
        const engine = new WaAudioEngine();
        await assert.rejects(engine.loadAudioFile(path), /ffmpeg exited/);
        assert.equal(engine.audioStream, null);
        engine.stop();
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('stop() releases the stream, and loading again replaces the previous one', { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'audio-engine-'));
    try {
        const path = makeTone(dir, 3);
        const engine = new WaAudioEngine();
        await engine.loadAudioFile(path);
        const first = engine.audioStream;
        await engine.loadAudioFile(path);
        assert.notEqual(engine.audioStream, first);
        assert.equal(first.pull(), null, 'the replaced stream is closed');
        engine.stop();
        assert.equal(engine.audioStream, null);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('switching to live (external) audio drops a streamed file', { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'audio-engine-'));
    try {
        const engine = new WaAudioEngine();
        await engine.loadAudioFile(makeTone(dir, 2));
        engine.setExternalMode(true);
        assert.equal(engine.audioStream, null);
        assert.ok(engine.audioBuffer instanceof Float32Array);
        engine.stop();
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
