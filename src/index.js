// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Mooncore: extra features for any Baileys socket. Today: calls, a voice agent, buttons, lists and stickers.

import { adaptSocket, checkSocket } from './Socket/compat.js';
import { createCallSession } from './Calls/session.js';

export { checkSocket };
export { attachKit, buildButtons, buildList, checkButtons, getBizNode, getButtonReply, needsBizNode, toNativeButton } from './Socket/kit.js';
export { attachStickers } from './Socket/sticker.js';
export { makeSticker, setFfmpegPath, STICKER_TYPES } from './Utils/sticker-formatter.js';
export { buildStickerExif, embedWebpExif, extractStickerMetadata } from './Utils/sticker-metadata.js';

/**
 * Adds WhatsApp calls to a Baileys socket (voice, video, group calls, audio, screen share).
 *
 * Call it once per socket. After a reconnect with a new socket, call `detach()` on the old result and
 * `attachCalls` again on the new socket.
 *
 * `engine: 'wasm'` runs the calls on baileys-voip instead, which adds call links, invite and ring. It
 * needs `node-datachannel`. Use one engine per socket.
 *
 * Throws a clear error, before touching anything, when the socket lacks something the call module needs.
 */
export const attachCalls = async (sock, options = {}) => {
    const { adapters, engine = 'native', ...rest } = options;
    if (engine === 'wasm') {
        const { attachWasmCalls } = await import('./Calls/wasm/attach.js');
        return attachWasmCalls(sock, rest);
    }
    if (engine !== 'native') throw new Error(`mooncore: unknown call engine '${engine}' (use 'native' or 'wasm')`);
    const view = adaptSocket(sock, adapters);
    const report = checkSocket(view);
    if (!report.ok) {
        throw new Error(
            'mooncore: this Baileys socket is missing ' +
                report.missing.join(', ') +
                '. Pass `adapters` to supply them, or use a Baileys build that exposes them.'
        );
    }
    // Loaded on first use, so a bot that never calls attachCalls pays nothing at startup.
    const { attachCalls: attach } = await import('./Calls/index.js');
    return attach(view, rest);
};

/**
 * Calls that survive reconnects. Set up listeners and the voice agent once, then call
 * `calls.use(sock)` for every new socket. Takes the same options as `attachCalls`.
 */
export const createCalls = (options = {}) => createCallSession(attachCalls, options);

/** The call module's enums and classes (CallState, EndCallReason, CallMediaType, ...). */
export const loadCalls = () => import('./Calls/index.js');

/**
 * Makes the bot answer calls and talk with callers through an AI voice service.
 * `calls` is the result of `attachCalls(sock)`.
 */
export const attachVoiceAgent = async (calls, options = {}) => {
    const { attachVoiceAgent: attach } = await import('./Agent/index.js');
    return attach(calls, options);
};

/** Audio helpers and the Gemini Live client, for building your own agent. */
export const loadAgent = () => import('./Agent/index.js');
