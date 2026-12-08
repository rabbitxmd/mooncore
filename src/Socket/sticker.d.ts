// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
import type { MakeStickerOptions, StickerInput } from '../Utils/sticker-formatter.js';

export interface StickerKit {
    features: { sticker: boolean };
    added: string[];
    detach(): void;
}

export declare function attachStickers(sock: any, options?: { override?: boolean }): StickerKit;
export type { MakeStickerOptions, StickerInput };
