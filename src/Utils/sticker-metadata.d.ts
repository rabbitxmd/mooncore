// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
export interface StickerMetadataOptions {
    pack?: string;
    author?: string;
    id?: string;
    categories?: string[];
    androidAppStoreLink?: string;
    iosAppStoreLink?: string;
}

export interface StickerPackMetadata {
    'sticker-pack-id': string;
    'sticker-pack-name': string;
    'sticker-pack-publisher': string;
    'android-app-store-link'?: string;
    'ios-app-store-link'?: string;
    emojis: string[];
}

/** Builds the EXIF bytes WhatsApp reads for pack name, author and emojis */
export declare function buildStickerExif(options?: StickerMetadataOptions): Buffer;
/** Writes EXIF data into a WebP file, replacing any existing EXIF chunk */
export declare function embedWebpExif(webp: Buffer, exif: Buffer): Buffer;
/** Reads the sticker metadata back from a WebP file */
export declare function extractStickerMetadata(webp: Buffer): StickerPackMetadata | undefined;
