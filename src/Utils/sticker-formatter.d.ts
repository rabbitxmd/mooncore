// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
import type { Color } from 'sharp';

export declare const STICKER_TYPES: {
    readonly DEFAULT: 'default';
    readonly CROPPED: 'crop';
    readonly FULL: 'full';
    readonly CIRCLE: 'circle';
    readonly ROUNDED: 'rounded';
};
export type StickerType = (typeof STICKER_TYPES)[keyof typeof STICKER_TYPES];

export type StickerInput = string | URL | Buffer | Uint8Array | ArrayBuffer | AsyncIterable<Uint8Array>;

export interface MakeStickerOptions {
    pack?: string;
    author?: string;
    id?: string;
    categories?: string[];
    androidAppStoreLink?: string;
    iosAppStoreLink?: string;
    type?: StickerType | (string & {});
    background?: Color;
    quality?: number;
    maxSize?: number;
    fps?: number;
    maxDuration?: number;
}

export interface MadeSticker {
    sticker: Buffer;
    isAnimated: boolean;
    width: number;
    height: number;
}

/** Sets the ffmpeg binary used for video stickers */
export declare function setFfmpegPath(path: string): void;
/** Makes a WhatsApp sticker from an image, GIF, video or SVG. Send it with `sendMessage(jid, { sticker, isAnimated })`. */
export declare function makeSticker(input: StickerInput, options?: MakeStickerOptions): Promise<MadeSticker>;
