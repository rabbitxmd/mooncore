// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Streams an audio file through ffmpeg in frames, keeping only a bounded amount in memory.
// The whole file is never decoded at once. A background read fills a small buffer ahead of
// playback, and `pull()` takes one frame from that buffer synchronously, so the call's timer never waits.

import { spawn } from 'node:child_process';

const DEFAULT_CHUNK_SAMPLES = 960;
const DEFAULT_BUFFER_SECONDS = 2;

/**
 * Opens an audio file as a stream of mono float frames.
 * @param {string} path
 * @param {{ sampleRate?: number, chunkSamples?: number, bufferSeconds?: number, ffmpegBin?: string }} [options]
 * @returns {Promise<AudioStream>}
 */
export async function openAudioStream(path, options = {}) {
    const sampleRate = options.sampleRate ?? 16_000;
    const chunkSamples = options.chunkSamples ?? DEFAULT_CHUNK_SAMPLES;
    const bufferSeconds = options.bufferSeconds ?? DEFAULT_BUFFER_SECONDS;
    if (!(sampleRate > 0) || !(chunkSamples > 0) || !(bufferSeconds > 0)) {
        throw new RangeError('sampleRate, chunkSamples and bufferSeconds must be > 0');
    }
    const bin = options.ffmpegBin ?? 'ffmpeg';
    const maxBufferedBytes = Math.max(chunkSamples * 2, Math.floor(bufferSeconds * sampleRate) * 2);
    const resumeBytes = Math.floor(maxBufferedBytes / 2);

    const proc = spawn(bin, [
        '-hide_banner', '-loglevel', 'error', '-nostdin',
        '-i', path,
        '-ac', '1', '-ar', String(sampleRate),
        '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    await new Promise((resolve, reject) => {
        proc.once('spawn', resolve);
        proc.once('error', (err) => reject(new Error(`ffmpeg not available (${bin}): ${err.message}`)));
    });

    const queue = [];
    let queuedBytes = 0;
    let headOffset = 0;
    let carry = null;
    let peakBytes = 0;
    let ended = false;
    let closed = false;
    let failure = null;
    let stderr = '';
    let wake = null;
    const notify = () => {
        const fn = wake;
        wake = null;
        fn?.();
    };

    proc.stdout.on('data', (chunk) => {
        let buf = carry ? Buffer.concat([carry, chunk]) : chunk;
        const even = buf.length & ~1;
        carry = even < buf.length ? buf.subarray(even) : null;
        if (even > 0) {
            queue.push(buf.subarray(0, even));
            queuedBytes += even;
            if (queuedBytes > peakBytes) peakBytes = queuedBytes;
        }
        if (queuedBytes >= maxBufferedBytes) proc.stdout.pause();
        notify();
    });
    proc.stderr.setEncoding('utf8').on('data', (text) => {
        stderr = (stderr + text).slice(-4000);
    });
    proc.on('error', (err) => {
        failure = err;
        notify();
    });
    proc.on('close', (code) => {
        ended = true;
        if (!closed && code !== 0 && code !== null) {
            failure = new Error(`ffmpeg exited with ${code}${stderr.trim() ? `: ${stderr.trim()}` : ''}`);
        }
        notify();
    });

    const waitForData = () => new Promise((resolve) => {
        wake = resolve;
    });

    /** Copies up to `count` samples out of the queue into `out`. Returns how many were copied. */
    const take = (out, count) => {
        let filled = 0;
        while (filled < count && queue.length > 0) {
            const head = queue[0];
            const available = (head.length - headOffset) / 2;
            const n = Math.min(available, count - filled);
            for (let i = 0; i < n; i++) {
                out[filled + i] = head.readInt16LE(headOffset + 2 * i) / 32768;
            }
            filled += n;
            headOffset += 2 * n;
            queuedBytes -= 2 * n;
            if (headOffset >= head.length) {
                queue.shift();
                headOffset = 0;
            }
        }
        if (queuedBytes < resumeBytes && proc.stdout.isPaused() && !ended) {
            proc.stdout.resume();
        }
        return filled;
    };

    const frame = new Float32Array(chunkSamples);

    return {
        sampleRate,
        chunkSamples,
        /**
         * Synchronously fills `out` (default: a reused frame) with the next samples, zero-padding the
         * last frame. Returns `null` when a whole frame is not buffered yet, so the caller can play silence until `ready()` resolves.
         * The returned array is reused: copy it if you keep it past the next call.
         */
        pull(out = frame) {
            if (closed) return null;
            if (failure) throw failure;
            // Wait for a whole frame, so a short read in mid-stream never inserts a gap of zeros.
            // Only the last frame of a file is padded. The wait is capped at the buffer size so an
            // oversized `out` cannot wait for more than the buffer ever holds.
            const needBytes = Math.min(out.length * 2, maxBufferedBytes);
            if (queuedBytes < needBytes && !ended) {
                return null;
            }
            const filled = take(out, out.length);
            if (filled === 0) {
                return ended ? undefined : null;
            }
            if (filled < out.length) out.fill(0, filled);
            return out;
        },
        /** Resolves once at least one frame is buffered, or the file ends or fails. */
        async ready() {
            while (!closed && !failure && queuedBytes < chunkSamples * 2 && !ended) {
                await waitForData();
            }
            if (failure) throw failure;
        },
        /** True once the file is read to the end and nothing is buffered any more. */
        get finished() {
            return ended && queuedBytes === 0;
        },
        stats() {
            return { bufferedBytes: queuedBytes, peakBufferedBytes: peakBytes, maxBufferedBytes };
        },
        close() {
            if (closed) return;
            closed = true;
            queue.length = 0;
            queuedBytes = 0;
            if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL');
            notify();
        }
    };
}

/** @typedef {{ sampleRate: number, chunkSamples: number, pull(out?: Float32Array): Float32Array | null | undefined, ready(): Promise<void>, readonly finished: boolean, stats(): { bufferedBytes: number, peakBufferedBytes: number, maxBufferedBytes: number }, close(): void }} AudioStream */
