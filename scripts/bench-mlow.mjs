// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Encodes synthetic speech-like audio with the MLow encoder and reports the CPU cost per frame.
// Usage: node scripts/bench-mlow.mjs [seconds=20] [bitrate=15000]
// realtime factor = encode time / frame duration. Below 0.5 leaves plenty of CPU for the rest of a call.

import { loadMlowModule, MLOW_FRAME_SIZE, MLOW_SAMPLE_RATE } from '../src/Calls/media/media/mlow-binding.js';
import { WaMlowEncoder } from '../src/Calls/media/media/WaMlowEncoder.js';

const seconds = Number(process.argv[2] ?? 20);
const bitrate = Number(process.argv[3] ?? 15_000);
const frameMs = (MLOW_FRAME_SIZE / MLOW_SAMPLE_RATE) * 1000;
const frames = Math.ceil((seconds * 1000) / frameMs);

let lib;
try {
    lib = await loadMlowModule();
} catch (error) {
    console.error(`Could not load libmlow-wasm-fork: ${error.code ?? error.message}`);
    console.error('Run `npm install` in this repo first.');
    process.exit(2);
}

/** Speech-like test signal: a voiced tone, modulated at syllable rate, with a little noise. */
const signal = (n) => {
    const out = new Float32Array(MLOW_FRAME_SIZE);
    for (let i = 0; i < MLOW_FRAME_SIZE; i++) {
        const t = (n * MLOW_FRAME_SIZE + i) / MLOW_SAMPLE_RATE;
        const envelope = 0.5 + 0.5 * Math.sin(2 * Math.PI * 4 * t);
        const voiced = Math.sin(2 * Math.PI * 180 * t) + 0.5 * Math.sin(2 * Math.PI * 360 * t);
        out[i] = 0.3 * envelope * voiced + 0.01 * (Math.random() - 0.5);
    }
    return out;
};

const codec = await WaMlowEncoder.open(lib, { bitrate, packetLossPercent: 0 }, console);
const times = new Float64Array(frames);
let bytes = 0;

// Warm up so the WASM JIT settles before measuring
for (let n = 0; n < 20; n++) codec.encode(signal(n));

for (let n = 0; n < frames; n++) {
    const pcm = signal(n);
    const start = performance.now();
    const packet = codec.encode(pcm);
    times[n] = performance.now() - start;
    bytes += packet.length;
}
codec.encoder?.free?.();

const sorted = Array.from(times).sort((a, b) => a - b);
const mean = times.reduce((a, b) => a + b, 0) / frames;
const p95 = sorted[Math.floor(frames * 0.95)];
const worst = sorted[sorted.length - 1];
const actualKbps = (bytes * 8) / (frames * frameMs);

console.log(`MLow encode, ${seconds}s audio, ${frames} frames of ${frameMs.toFixed(0)} ms, target ${bitrate} bps`);
console.log(`  mean    ${mean.toFixed(3)} ms/frame`);
console.log(`  p95     ${p95.toFixed(3)} ms/frame`);
console.log(`  worst   ${worst.toFixed(3)} ms/frame`);
console.log(`  realtime factor (mean) ${(mean / frameMs).toFixed(3)}`);
console.log(`  actual bitrate ${actualKbps.toFixed(2)} kbps`);
