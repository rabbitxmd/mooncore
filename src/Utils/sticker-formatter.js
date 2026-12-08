// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
// Turns an image, GIF, video or SVG into a WhatsApp sticker: 512x512 WebP, size-limited,
// with pack name, author and emojis embedded. Uses sharp for images and the ffmpeg binary for videos.
// Imports no Baileys package.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** sharp is an optional peer dependency. Loaded on first use so a bot without stickers pays nothing. */
const loadSharp = async () => {
    try {
        const mod = await import('sharp');
        return mod.default ?? mod;
    } catch (error) {
        if (error?.code === 'ERR_MODULE_NOT_FOUND') throw new Error('Stickers need sharp. Install it with: npm i sharp');
        throw error;
    }
};
import { buildStickerExif, embedWebpExif } from './sticker-metadata.js';

export const STICKER_TYPES = Object.freeze({
    DEFAULT: 'default',
    CROPPED: 'crop',
    FULL: 'full',
    CIRCLE: 'circle',
    ROUNDED: 'rounded'
});

const STICKER_SIZE = 512;
const ROUNDED_RADIUS = 50;
const DEFAULT_MAX_SIZE = 1024 * 1024;
/** Room for the EXIF chunk and the RIFF headers around it */
const EXIF_OVERHEAD = 64;
const DEFAULT_BACKGROUND = { r: 0, g: 0, b: 0, alpha: 0 };
const QUALITY_STEPS = [90, 80, 70, 60, 50, 40, 30, 20, 10];
/** Rough size drop per quality step, used to skip steps when the output is far too big */
const SHRINK_PER_STEP = 0.75;

let customFfmpegPath;

/**
 * Sets the ffmpeg binary used for video stickers. Without this, FFMPEG_PATH is used, then `ffmpeg` from PATH.
 * @param {string} path
 */
export const setFfmpegPath = (path) => {
    customFfmpegPath = path;
};

const ffmpegBinary = () => customFfmpegPath || process.env.FFMPEG_PATH || 'ffmpeg';

const runFfmpeg = (args) => new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBinary(), ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true
    });
    let stderr = '';
    proc.stderr.setEncoding('utf8').on('data', (chunk) => {
        stderr = (stderr + chunk).slice(-4000);
    });
    proc.on('error', (error) => reject(error.code === 'ENOENT'
        ? new Error(`ffmpeg was not found (tried "${ffmpegBinary()}"). Video stickers need ffmpeg: install it, or set FFMPEG_PATH / call setFfmpegPath().`)
        : error));
    proc.on('close', (code) => {
        if (code === 0) return resolve();
        const output = stderr.trim();
        reject(Object.assign(new Error(`ffmpeg exited with ${code}${output ? `: ${output}` : ''}`), { stderr: output }));
    });
});

/** Reads any supported input into a Buffer */
const readInput = async (input) => {
    if (Buffer.isBuffer(input)) return input;
    if (input instanceof Uint8Array) return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
    if (input instanceof ArrayBuffer) return Buffer.from(input);
    if (input instanceof URL) {
        return input.protocol === 'file:' ? readFile(fileURLToPath(input)) : fetchBuffer(input);
    }
    if (typeof input === 'string') {
        const value = input.trim();
        if (/^<(\?xml|svg)[\s>]/i.test(value)) return Buffer.from(value);
        if (/^(https?|data):/i.test(value)) return fetchBuffer(new URL(value));
        if (/^file:/i.test(value)) return readFile(fileURLToPath(value));
        return readFile(input);
    }
    if (input && typeof input[Symbol.asyncIterator] === 'function') {
        const chunks = [];
        for await (const chunk of input) chunks.push(Buffer.from(chunk));
        return Buffer.concat(chunks);
    }
    throw new TypeError('Unsupported sticker input. Pass a Buffer, Uint8Array, file path, URL, SVG string or readable stream.');
};

const fetchBuffer = async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to download ${url.href}: ${response.status} ${response.statusText}`.trim());
    return Buffer.from(await response.arrayBuffer());
};

/** Masks for circle and rounded stickers: white shape on transparent, or on black when `opaque` (ffmpeg reads luma) */
const maskSvg = (type, opaque = false) => {
    const s = STICKER_SIZE;
    const shape = type === STICKER_TYPES.CIRCLE
        ? `<circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}" fill="#fff"/>`
        : `<rect width="${s}" height="${s}" rx="${ROUNDED_RADIUS}" ry="${ROUNDED_RADIUS}" fill="#fff"/>`;
    const background = opaque ? `<rect width="${s}" height="${s}" fill="#000"/>` : '';
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${background}${shape}</svg>`);
};

const isMasked = (type) => type === STICKER_TYPES.CIRCLE || type === STICKER_TYPES.ROUNDED;

const clampQuality = (quality) => Math.min(100, Math.max(1, Math.round(quality)));

const qualityLadder = (start) => [start, ...QUALITY_STEPS.filter((q) => q < start)];

/** Lower quality first; once it reaches 30, drop videos to 10 fps */
const videoLadder = (start, fps) => {
    const qualities = qualityLadder(start);
    if (fps <= 10) return qualities.map((quality) => ({ quality, fps }));
    return [
        ...qualities.filter((q) => q >= 30 || q === start).map((quality) => ({ quality, fps })),
        ...qualities.filter((q) => q <= 30 && q !== start).map((quality) => ({ quality, fps: 10 }))
    ];
};

/** Encodes each attempt in turn until the output fits. Returns the smallest result if nothing fits. */
const fitToSize = async (ladder, encode, maxSize) => {
    const limited = Number.isFinite(maxSize) && maxSize > 0;
    let smallest;
    let i = 0;
    for (;;) {
        const output = await encode(ladder[i]);
        if (!smallest || output.length < smallest.length) smallest = output;
        if (!limited || output.length <= maxSize || i === ladder.length - 1) break;
        const steps = Math.floor(Math.log(output.length / maxSize) / Math.log(1 / SHRINK_PER_STEP));
        i = Math.min(i + Math.max(1, steps), ladder.length - 1);
    }
    return smallest;
};

/** Number of frames that fit in `limitMs`. Always at least one. */
const framesWithin = (delays, limitMs) => {
    let total = 0;
    let frames = 0;
    for (const delay of delays) {
        if (frames > 0 && total + delay > limitMs) break;
        total += delay;
        frames++;
    }
    return frames;
};

/** Browsers show GIF frames with a delay of 10ms or less as 100ms; WhatsApp needs at least 8ms */
const normaliseDelays = (delay, pages) => Array.from({ length: pages }, (_, i) => {
    const value = delay?.[i] ?? delay?.[delay.length - 1] ?? 100;
    return value > 10 ? value : 100;
});

/** Returns sharp's metadata, or undefined when sharp can't read the input (e.g. a video) */
const probeImage = async (sharp, data) => {
    try {
        return await sharp(data, { animated: true }).metadata();
    } catch {
        return undefined;
    }
};

const encodeImage = async (sharp, data, meta, options) => {
    const totalPages = meta.pages ?? 1;
    const animated = totalPages > 1;
    const input = {};
    let delay;
    if (animated) {
        const delays = normaliseDelays(meta.delay, totalPages);
        input.pages = framesWithin(delays, options.maxDuration * 1000);
        delay = delays.slice(0, input.pages);
    }
    // Small SVGs are rendered at a density that makes them 512px, instead of upscaling a blurry bitmap
    const longest = Math.max(meta.width ?? 0, meta.height ?? 0);
    if (meta.format === 'svg' && longest > 0 && longest < STICKER_SIZE) {
        input.density = Math.min(((meta.density ?? 72) * STICKER_SIZE) / longest, 100000);
    }

    const img = sharp(data, input);
    if (!animated) img.rotate();

    const s = STICKER_SIZE;
    if (options.type === STICKER_TYPES.CROPPED) {
        img.resize(s, s, { fit: 'cover' });
    } else if (options.type === STICKER_TYPES.FULL) {
        img.resize(s, s, { fit: 'contain', background: options.background });
    } else if (isMasked(options.type)) {
        img.resize(s, s, { fit: 'cover' }).composite([
            { input: maskSvg(options.type), blend: 'dest-in', gravity: 'northwest', tile: true }
        ]);
    } else {
        img.resize(s, s, { fit: 'inside', withoutEnlargement: true });
    }
    return img.webp({ quality: options.quality, ...(animated ? { loop: 0, delay } : {}) }).toBuffer();
};

const toFfmpegColor = async (sharp, background) => {
    const pixel = await sharp({ create: { width: 1, height: 1, channels: 4, background } }).raw().toBuffer();
    return `0x${[...pixel].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
};

const fitFilter = (type, padColor) => {
    const s = STICKER_SIZE;
    const cover = `scale=${s}:${s}:force_original_aspect_ratio=increase:flags=lanczos,crop=${s}:${s}`;
    if (type === STICKER_TYPES.CROPPED || isMasked(type)) return cover;
    if (type === STICKER_TYPES.FULL) {
        return `scale=${s}:${s}:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,pad=${s}:${s}:(ow-iw)/2:(oh-ih)/2:color=${padColor}`;
    }
    return `scale='min(${s},iw)':'min(${s},ih)':force_original_aspect_ratio=decrease:flags=lanczos`;
};

/** ffmpeg's built-in VP8/VP9 decoders drop alpha, so transparent WebM files need libvpx */
const webmDecoder = (data) => {
    if (data.length < 4 || data.readUInt32BE(0) !== 0x1a45dfa3) return undefined;
    const header = data.toString('latin1', 0, Math.min(data.length, 65536));
    if (header.includes('V_VP9')) return 'libvpx-vp9';
    if (header.includes('V_VP8')) return 'libvpx';
    return undefined;
};

/** Encodes a video into an animated WebP, returning an `encode(quality, fps)` function */
const withVideoEncoder = async (sharp, data, options, run) => {
    const dir = await mkdtemp(join(tmpdir(), 'wa-sticker-'));
    try {
        const input = join(dir, 'input');
        const output = join(dir, 'output.webp');
        await writeFile(input, data);

        let mask;
        if (isMasked(options.type)) {
            mask = join(dir, 'mask.png');
            await sharp(maskSvg(options.type, true)).toColourspace('b-w').png().toFile(mask);
        }
        const padColor = options.type === STICKER_TYPES.FULL ? await toFfmpegColor(sharp, options.background) : '';
        const filter = fitFilter(options.type, padColor);
        let decoder = webmDecoder(data);
        let encoder = 'libwebp_anim';

        const encode = async (quality, fps) => {
            for (;;) {
                const base = `[0:v]fps=${fps},${filter},format=rgba`;
                // Multiply the video's own alpha with the mask so transparent videos stay transparent
                const graph = mask
                    ? `${base},split[c][a];[a]alphaextract[va];[1:v]format=gray[m];[va][m]blend=all_mode=multiply[alpha];[c][alpha]alphamerge[out]`
                    : `${base}[out]`;
                const args = [
                    ...(decoder ? ['-c:v', decoder] : []),
                    '-t', String(options.maxDuration),
                    '-i', input,
                    ...(mask ? ['-i', mask] : []),
                    '-filter_complex', graph,
                    '-map', '[out]',
                    '-an', '-sn', '-dn',
                    '-c:v', encoder,
                    '-quality', String(quality),
                    '-loop', '0',
                    '-f', 'webp',
                    output
                ];
                try {
                    await runFfmpeg(args);
                    return await readFile(output);
                } catch (error) {
                    // Unknown decoder, or libvpx failing on this file: fall back to the built-in decoder
                    if (decoder && error.stderr?.includes(decoder)) decoder = undefined;
                    else if (encoder === 'libwebp_anim' && /unknown encoder 'libwebp_anim'/i.test(error.stderr ?? '')) encoder = 'libwebp';
                    else throw error;
                }
            }
        };
        return await run(encode);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
};

/** Converts any supported input into a WebP that WhatsApp accepts, before the metadata is added */
const convert = async (data, options) => {
    if (data.length === 0) throw new Error('The sticker input is empty');
    if (data[0] === 0x1f && data[1] === 0x8b) {
        throw new Error('Gzip-compressed input is not supported. Telegram .tgs stickers are Lottie animations: render them to a GIF or WebM first.');
    }
    const sharp = await loadSharp();
    const meta = await probeImage(sharp, data);
    let output;
    if (meta) {
        const animated = (meta.pages ?? 1) > 1;
        const start = clampQuality(options.quality ?? (animated ? 80 : 100));
        const ladder = qualityLadder(start).map((quality) => ({ quality, fps: 0 }));
        output = await fitToSize(ladder, ({ quality }) => encodeImage(sharp, data, meta, { ...options, quality }), options.maxSize);
    } else {
        const start = clampQuality(options.quality ?? 80);
        output = await withVideoEncoder(sharp, data, options, (encode) =>
            fitToSize(videoLadder(start, options.fps), ({ quality, fps }) => encode(quality, fps), options.maxSize));
    }
    const info = await sharp(output, { animated: true }).metadata();
    return {
        data: output,
        animated: (info.pages ?? 1) > 1,
        width: info.width ?? 0,
        height: info.pageHeight ?? info.height ?? 0
    };
};

/**
 * Makes a WhatsApp sticker from an image, GIF, video or SVG.
 *
 * @param {Buffer | Uint8Array | ArrayBuffer | string | URL | AsyncIterable<Uint8Array>} input
 * @param {object} [options]
 * @param {string} [options.pack] - pack name, shown in bold when someone taps the sticker
 * @param {string} [options.author] - pack author
 * @param {string} [options.id] - pack ID, random when omitted
 * @param {string[]} [options.categories] - emojis that describe the sticker
 * @param {string} [options.androidAppStoreLink]
 * @param {string} [options.iosAppStoreLink]
 * @param {string} [options.type='default'] - 'default' | 'crop' | 'full' | 'circle' | 'rounded' (see STICKER_TYPES)
 * @param {object} [options.background] - sharp colour for 'full' stickers, transparent by default
 * @param {number} [options.quality] - WebP quality 1-100 (100 still, 80 animated by default)
 * @param {number} [options.maxSize=1048576] - largest output in bytes; 0 or Infinity turns it off
 * @param {number} [options.fps=15] - frames per second for videos
 * @param {number} [options.maxDuration=10] - seconds of animation to keep
 * @returns {Promise<{ sticker: Buffer, isAnimated: boolean, width: number, height: number }>}
 *   Send it with `sock.sendMessage(jid, { sticker, isAnimated })`
 */
export const makeSticker = async (input, options = {}) => {
    const type = Object.values(STICKER_TYPES).includes(options.type) ? options.type : STICKER_TYPES.DEFAULT;
    const maxSize = options.maxSize ?? DEFAULT_MAX_SIZE;
    const fps = Math.min(30, Math.max(1, options.fps ?? 15));
    const maxDuration = options.maxDuration > 0 ? options.maxDuration : 10;
    const exif = buildStickerExif(options);
    const limit = Number.isFinite(maxSize) && maxSize > 0 ? Math.max(1, maxSize - exif.length - EXIF_OVERHEAD) : 0;

    const data = await readInput(input);
    const result = await convert(data, {
        type,
        background: options.background ?? DEFAULT_BACKGROUND,
        quality: options.quality,
        maxSize: limit,
        fps,
        maxDuration
    });
    return {
        sticker: embedWebpExif(result.data, exif),
        isAnimated: result.animated,
        width: result.width,
        height: result.height
    };
};
