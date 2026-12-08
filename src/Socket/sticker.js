// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Mooncore sticker kit: adds sendSticker and sendSoundSticker to a socket. Makes the sticker with
// makeSticker() (pack name, author, emojis, size limit), then sends it through the socket's own
// sendMessage, so any Baileys build that accepts `sticker` and `audioSticker` works.

import { makeSticker } from '../Utils/sticker-formatter.js';

const NAMES = ['sendSticker', 'sendSoundSticker'];

/**
 * Adds sendSticker and sendSoundSticker to a socket.
 * A name the socket already has is left alone unless `override: true`.
 * Returns { features, added, detach }.
 */
export const attachStickers = (sock, options = {}) => {
    if (!sock || typeof sock !== 'object') throw new TypeError('attachStickers needs a Baileys socket');
    const { override = false } = options;

    const api = {
        /**
         * await sock.sendSticker(jid, './cat.mp4', { pack: 'My Pack', author: 'Me', type: 'crop' }, { quoted })
         * Sends an image, GIF, video or SVG as a WhatsApp sticker.
         */
        sendSticker: async (jid, input, makeOptions = {}, sendOptions) => {
            const { sticker, isAnimated } = await makeSticker(input, makeOptions);
            return sock.sendMessage(jid, { sticker, isAnimated }, sendOptions);
        },
        /**
         * await sock.sendSoundSticker(jid, './dance.gif', { audio: './bruh.mp3', pack: 'My Pack' })
         * Sends an animated sticker that plays a sound when tapped. The sticker must be animated.
         * The sound is a file path, URL or Buffer of any audio or video file.
         */
        sendSoundSticker: async (jid, input, { audio, ...makeOptions } = {}, sendOptions) => {
            if (audio === undefined || audio === null) throw new TypeError('sendSoundSticker needs { audio }');
            const { sticker, isAnimated } = await makeSticker(input, makeOptions);
            if (!isAnimated) throw new Error('Sound stickers must be animated. Use a video, GIF or animated WebP.');
            return sock.sendMessage(jid, { audioSticker: { sticker, isAnimated, audio } }, sendOptions);
        }
    };

    const added = [];
    for (const name of NAMES) {
        if (override || sock[name] === undefined) {
            sock[name] = api[name];
            added.push(name);
        }
    }
    return {
        features: { sticker: typeof sock.sendMessage === 'function' },
        added,
        detach: () => { for (const name of added) if (sock[name] === api[name]) delete sock[name]; }
    };
};
