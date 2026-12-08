// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
// Pure WebP/EXIF helpers with no dependencies. WhatsApp reads the pack name, author, emojis and
// store links from an EXIF chunk inside the WebP file; these functions write and read that chunk.
import { randomBytes } from 'node:crypto';

/** TIFF header with one IFD entry, tag 0x5741 ("WA"), followed by the JSON payload. Same layout WhatsApp uses. */
const TIFF_HEADER = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16,
    0x00, 0x00, 0x00
]);
const TIFF_MAGIC = Buffer.from([0x49, 0x49, 0x2a, 0x00]);
const JSON_OFFSET = 22;

const FLAG_ALPHA = 0x10;
const FLAG_EXIF = 0x08;

/**
 * Builds the EXIF bytes WhatsApp reads for pack name, author and emojis.
 * @param {{ pack?: string, author?: string, id?: string, categories?: string[], androidAppStoreLink?: string, iosAppStoreLink?: string }} options
 * @returns {Buffer}
 */
export const buildStickerExif = (options = {}) => {
    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': options.id || randomBytes(32).toString('hex'),
        'sticker-pack-name': options.pack || '',
        'sticker-pack-publisher': options.author || '',
        ...(options.androidAppStoreLink ? { 'android-app-store-link': options.androidAppStoreLink } : {}),
        ...(options.iosAppStoreLink ? { 'ios-app-store-link': options.iosAppStoreLink } : {}),
        emojis: options.categories || []
    }), 'utf8');
    const header = Buffer.from(TIFF_HEADER);
    header.writeUInt32LE(json.length, 14);
    return Buffer.concat([header, json]);
};

const assertWebp = (buffer) => {
    if (buffer.length < 12 || buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WEBP') {
        throw new Error('Not a WebP file');
    }
};

/** Splits a WebP file into its chunks. Chunk data is a view into `buffer`. */
const readChunks = (buffer) => {
    assertWebp(buffer);
    const chunks = [];
    let offset = 12;
    while (offset + 8 <= buffer.length) {
        const id = buffer.toString('latin1', offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);
        const end = offset + 8 + size;
        if (end > buffer.length) throw new Error(`Truncated WebP chunk ${id}`);
        chunks.push({ id, data: buffer.subarray(offset + 8, end) });
        offset = end + (size % 2);
    }
    return chunks;
};

const writeChunks = (chunks) => {
    const parts = [];
    for (const { id, data } of chunks) {
        const header = Buffer.alloc(8);
        header.write(id, 0, 4, 'latin1');
        header.writeUInt32LE(data.length, 4);
        parts.push(header, data);
        if (data.length % 2) parts.push(Buffer.alloc(1));
    }
    const body = Buffer.concat(parts);
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 4, 'latin1');
    header.writeUInt32LE(4 + body.length, 4);
    header.write('WEBP', 8, 4, 'latin1');
    return Buffer.concat([header, body]);
};

/** Canvas size and alpha flag of a still WebP, read from its VP8 or VP8L bitstream header */
const canvasOf = ({ id, data }) => {
    if (id === 'VP8 ') {
        if (data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) throw new Error('Unsupported VP8 frame');
        return { width: data.readUInt16LE(6) & 0x3fff, height: data.readUInt16LE(8) & 0x3fff, alpha: false };
    }
    if (id === 'VP8L') {
        if (data[0] !== 0x2f) throw new Error('Unsupported VP8L header');
        return {
            width: 1 + (data[1] | ((data[2] & 0x3f) << 8)),
            height: 1 + ((data[2] >> 6) | (data[3] << 2) | ((data[4] & 0x0f) << 10)),
            alpha: ((data[4] >> 4) & 1) === 1
        };
    }
    throw new Error(`Cannot read the canvas size of a WebP whose first chunk is ${id}`);
};

/**
 * Writes EXIF data into a WebP file, replacing any EXIF chunk it already has.
 * Still images without an extended header get one, because EXIF needs it.
 * @param {Buffer} webp
 * @param {Buffer} exif - from buildStickerExif()
 * @returns {Buffer}
 */
export const embedWebpExif = (webp, exif) => {
    let chunks = readChunks(webp).filter(chunk => chunk.id !== 'EXIF');
    const extended = chunks.find(chunk => chunk.id === 'VP8X');
    if (extended) {
        const data = Buffer.from(extended.data);
        data[0] |= FLAG_EXIF;
        extended.data = data;
    } else {
        const { width, height, alpha } = canvasOf(chunks[0]);
        const data = Buffer.alloc(10);
        data[0] = FLAG_EXIF | (alpha ? FLAG_ALPHA : 0);
        data.writeUIntLE(width - 1, 4, 3);
        data.writeUIntLE(height - 1, 7, 3);
        chunks = [{ id: 'VP8X', data }, ...chunks];
    }
    chunks.push({ id: 'EXIF', data: exif });
    return writeChunks(chunks);
};

/**
 * Reads the sticker metadata back from a WebP file.
 * @param {Buffer} webp
 * @returns {object | undefined} the JSON WhatsApp reads, or undefined when there is none
 */
export const extractStickerMetadata = (webp) => {
    const chunk = readChunks(webp).find(item => item.id === 'EXIF');
    if (!chunk) return undefined;
    const start = chunk.data.indexOf(TIFF_MAGIC);
    if (start === -1) return undefined;
    const count = chunk.data.readUInt32LE(start + 14);
    try {
        return JSON.parse(chunk.data.toString('utf8', start + JSON_OFFSET, start + JSON_OFFSET + count));
    } catch {
        return undefined;
    }
};
