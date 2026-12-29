// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Mooncore: extra features for any Baileys socket. Today: calls, a voice agent, buttons, lists and stickers.

import { adaptSocket, checkSocket } from './Socket/compat.js';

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
 * Throws a clear error, before touching anything, when the socket lacks something the call module needs.
 */
export const attachCalls = async (sock, options = {}) => {
    const { adapters, ...rest } = options;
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

// Call links, invite and ring (baileys-voip).
export { Call, CallStatus } from './voip/dist/call.js';
export { CallReceiver, SpeakingMap } from './voip/dist/receiver.js';
export { AudioPlayer, AudioPlayerStatus, createAudioPlayer } from './voip/dist/player.js';
export { AudioResource, createAudioResource, StreamType } from './voip/dist/resource.js';
export { createVideoFileWriter, createVideoResource, VIDEO_CLOCK_RATE, VIDEO_CODEC, VideoResource, VideoStreamType } from './voip/dist/video.js';
export { createVideoPlayer, VideoPlayer, VideoPlayerStatus } from './voip/dist/video-player.js';
export { VideoReceiver } from './voip/dist/video-receiver.js';
export { AnnexBSplitter, joinNalUnits, NalUnitType, nalType, splitAccessUnits, splitNalUnits, spsCodec } from './voip/dist/annexb.js';
export { entersState } from './voip/dist/util.js';
export { FRAME_MS, FRAME_SAMPLES, SAMPLE_RATE } from './voip/dist/audio.js';
export { createNodeDatachannelDialer } from './voip/dist/relay/node.js';
export { createBrowserDatachannelDialer } from './voip/dist/relay/browser.js';
export { createUdpDialer } from './voip/dist/relay/udp.js';

/**
 * The call manager for call links, invite and ring. Loaded on first use, because it needs `baileys`
 * and `node-datachannel`, which the rest of Mooncore does not.
 */
export const createCallManager = async (sock, options) => (await import('./voip/dist/manager.js')).createCallManager(sock, options);
