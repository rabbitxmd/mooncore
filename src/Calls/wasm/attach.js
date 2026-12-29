// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// The `wasm` call engine: baileys-voip (src/voip) behind the same `{ voip, events, detach }` shape as
// the native engine, so bot code and the voice agent work with either one.

import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createAudioPlayer } from '../../voip/dist/player.js';
import { createAudioResource } from '../../voip/dist/resource.js';

const RATE = 16000;
const STATES = { offering: 'initiating', ringing: 'ringing', waiting: 'connecting', connecting: 'connecting', active: 'active', ended: 'ended' };

const endReasonOf = (reason) => {
    if (!reason) return 'unknown';
    if (reason.by === 'local') return 'user_ended';
    if (reason.by === 'media' || reason.by === 'connection') return 'failed';
    return ['declined', 'busy', 'timeout'].includes(reason.reason) ? reason.reason : 'user_ended';
};

const toFloat32 = (chunk) => {
    const out = new Float32Array(chunk.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = chunk.readInt16LE(i * 2) / 32768;
    return out;
};

const toPcm16 = (samples) => {
    const out = Buffer.alloc(samples.length * 2);
    for (let i = 0; i < samples.length; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), i * 2);
    return out;
};

export async function attachWasmCalls(sock, options = {}) {
    const { createManager, ...managerOptions } = options;
    const create = createManager ?? (await import('../../voip/dist/manager.js')).createCallManager;
    const manager = create(sock, managerOptions);
    const events = new EventEmitter();
    const entries = new Map();
    let disposed = false;

    const reportError = (error) => events.emit('voip_call_error', error);

    function track(callId, info) {
        const entry = { info: null, call: null, incoming: null, player: null, live: null };
        const snapshot = () => entry.call?.groupState?.snapshot?.participants ?? entry.incoming?.participants ?? [];
        entry.info = {
            callId,
            createdAt: new Date(),
            ...info,
            get isGroupCall() {
                return Boolean(entry.call?.isGroup || entry.incoming?.isGroup || info.groupJid);
            },
            get groupComposition() {
                if (!this.isGroupCall) return undefined;
                return { participants: snapshot().map((p) => ({ jid: p.jid, state: p.state, devices: (p.devices ?? []).map((d) => d.jid) })) };
            },
            get isActive() {
                return this.stateData.state === 'active';
            },
            get isRinging() {
                return this.stateData.state === 'ringing' || this.stateData.state === 'incoming_ringing';
            },
            get isEnded() {
                return this.stateData.state === 'ended';
            },
            get canAccept() {
                return this.stateData.state === 'incoming_ringing';
            },
            get canReject() {
                return this.stateData.state === 'incoming_ringing';
            }
        };
        entries.set(callId, entry);
        return entry;
    }

    function finish(entry, endReason) {
        const { info } = entry;
        if (info.stateData.state === 'ended') return;
        const { connectedAt } = info.stateData;
        Object.assign(info.stateData, {
            state: 'ended',
            endReason,
            endedAt: new Date(),
            durationSecs: connectedAt ? Math.floor((Date.now() - connectedAt.getTime()) / 1000) : undefined
        });
        entry.player?.stop();
        entry.live?.stream.destroy();
        entries.delete(info.callId);
        events.emit('voip_call_state', info);
        events.emit('voip_call_ended', info);
    }

    function setState(entry, status) {
        const state = STATES[status];
        if (!state || state === 'ended' || entry.info.stateData.state === state) return;
        entry.info.stateData.state = state;
        if (state === 'active') entry.info.stateData.connectedAt = new Date();
        events.emit('voip_call_state', entry.info);
    }

    function bind(entry, call) {
        const { info } = entry;
        entry.call = call;
        call.on('stateChange', (_, next) => {
            if (next.status === 'ended') finish(entry, endReasonOf(next.endReason));
            else setState(entry, next.status);
        });
        call.on('error', reportError);
        call.on('participantJoin', (p) => events.emit('voip_call_participants_changed', { call: info, diff: { added: [p], removed: [] } }));
        call.on('participantLeave', (p) =>
            events.emit('voip_call_participants_changed', { call: info, diff: { added: [], removed: [{ jid: p.jid, participant: p }] } })
        );
        call.on('handRaised', (participantJid, raised) => events.emit('voip_call_hand_raise', { call: info, participantJid, raised }));
        call.on('reaction', (r) =>
            events.emit('voip_call_reaction', { call: info, participantJid: r.participant, reaction: { reaction: r.removed ? '' : r.emoji } })
        );
        call.on('screenShare', (participantJid, state) => events.emit('voip_call_screen_share', { call: info, participantJid, share: { state } }));
        call.on('waitingRoom', (room) => events.emit('voip_call_waiting_room', { call: info, room }));
        call.receiver?.subscribe().on('data', (chunk) => events.emit('voip_call_inbound_audio', { call: info, pcm: toFloat32(chunk) }));
        if (call.status === 'ended') finish(entry, endReasonOf(call.state?.endReason));
        else setState(entry, call.status);
    }

    function outgoing(call, peerJid, isVideo, groupJid) {
        const entry = track(call.id, {
            peerJid: peerJid ?? call.peer,
            callCreator: call.creator,
            direction: 'outgoing',
            mediaType: isVideo ? 'video' : 'audio',
            groupJid,
            stateData: { state: 'initiating', audioMuted: false, handRaised: false, screenSharing: false }
        });
        events.emit('voip_call_state', entry.info);
        bind(entry, call);
        return call.id;
    }

    const need = (callId) => {
        const entry = entries.get(callId);
        if (!entry) throw new Error(`mooncore: unknown call ${callId}`);
        return entry;
    };
    const live = (callId) => {
        const entry = need(callId);
        if (!entry.call) throw new Error(`mooncore: call ${callId} has not been accepted yet`);
        return entry;
    };

    function playerOf(entry) {
        if (entry.player) return entry.player;
        const player = createAudioPlayer();
        player.on('error', reportError);
        player.on('idle', (previous) => {
            const resource = previous.resource;
            if (resource?.error) reportError(resource.error);
            else if (resource?.metadata === 'file' && !entry.info.isEnded) events.emit('voip_call_outbound_audio_finished', entry.info);
        });
        live(entry.info.callId).call.subscribe(player);
        entry.player = player;
        return player;
    }

    const loadAudio = async (callId, audioPath) => {
        const entry = live(callId);
        entry.live = null;
        playerOf(entry).play(createAudioResource(audioPath, { metadata: 'file' }));
    };

    const setExternalAudioMode = (callId, on) => {
        const entry = live(callId);
        if (!on) {
            if (entry.live) entry.player?.stop();
            entry.live = null;
            return;
        }
        if (entry.live) return;
        const stream = new PassThrough();
        const resource = createAudioResource(stream, { inputType: 'raw', metadata: 'live' });
        entry.live = { stream, resource, samples: 0 };
        playerOf(entry).play(resource);
    };

    const getLiveBufferMs = (callId) => {
        const feed = entries.get(callId)?.live;
        return feed ? Math.max(0, (feed.samples * 1000) / RATE - feed.resource.playbackDuration) : 0;
    };

    const rejectCall = async (callId) => {
        const entry = need(callId);
        if (!entry.incoming || entry.call) throw new Error(`mooncore: call ${callId} is not ringing`);
        await entry.incoming.reject();
        finish(entry, 'declined');
    };

    const endCall = async (callId) => {
        const entry = entries.get(callId);
        if (!entry) return;
        if (!entry.call) return rejectCall(callId);
        await entry.call.hangup();
        finish(entry, 'user_ended');
    };

    const dispose = async () => {
        if (disposed) return;
        disposed = true;
        await manager.destroy();
        for (const entry of [...entries.values()]) finish(entry, 'user_ended');
    };

    manager.on('incoming', (incoming) => {
        const entry = track(incoming.id, {
            peerJid: incoming.caller,
            callCreator: incoming.caller,
            callerPn: incoming.callerPn,
            direction: 'incoming',
            mediaType: incoming.isVideo ? 'video' : 'audio',
            groupJid: incoming.groupJid,
            stateData: { state: 'incoming_ringing', audioMuted: false, handRaised: false, screenSharing: false }
        });
        entry.incoming = incoming;
        events.emit('voip_call_state', entry.info);
        events.emit('voip_call_incoming', entry.info);
    });
    const unanswered = (callId, reason) => {
        const entry = entries.get(callId);
        if (entry && !entry.call) finish(entry, reason);
    };
    manager.on('missed', (callId) => unanswered(callId, 'timeout'));
    manager.on('endedElsewhere', (callId, outcome) => unanswered(callId, outcome === 'accepted' ? 'accepted_elsewhere' : 'rejected_elsewhere'));
    manager.on('groupCallNotice', (notice) => events.emit('voip_call_group_notice', notice));
    manager.on('error', reportError);

    const voip = {
        async startCall({ peerJid, groupJid, participants, isVideo = false, audioFile } = {}) {
            const video = Boolean(isVideo);
            let callId;
            if (groupJid || participants) {
                const targets = participants?.map((p) => p.jid ?? p) ?? groupJid;
                const call = await manager.placeGroupCall(targets, { video, group: participants ? groupJid : undefined });
                callId = outgoing(call, undefined, video, groupJid);
            } else {
                callId = outgoing(await manager.place(peerJid, { video }), peerJid, video);
            }
            if (audioFile) await loadAudio(callId, audioFile);
            return callId;
        },
        async acceptCall(callId) {
            const entry = need(callId);
            if (!entry.incoming || entry.call) throw new Error(`mooncore: call ${callId} is not ringing`);
            bind(entry, await entry.incoming.accept());
        },
        rejectCall,
        endCall,
        leaveCall: endCall,
        loadAudio,
        setExternalAudioMode,
        feedLiveAudio(callId, samples) {
            const feed = entries.get(callId)?.live;
            if (!feed) return 0;
            feed.samples += samples.length;
            feed.stream.write(toPcm16(samples));
            return getLiveBufferMs(callId);
        },
        getLiveBufferMs,
        getFeedWatermarksMs: () => ({ pauseMs: 400, resumeMs: 150 }),
        setMute(callId, muted) {
            const entry = live(callId);
            entry.info.stateData.audioMuted = muted;
            entry.call.setMuted(muted).catch(reportError);
        },
        sendReaction(callId, emoji) {
            const entry = entries.get(callId);
            if (!entry?.call || !entry.info.isGroupCall || !entry.info.isActive) return false;
            entry.call.react(emoji);
            return true;
        },
        async setHandRaised(callId, raised) {
            const entry = live(callId);
            await entry.call.raiseHand(raised);
            entry.info.stateData.handRaised = raised;
        },
        async setScreenShare(callId, sharing) {
            const entry = live(callId);
            await (sharing ? entry.call.startScreenShare() : entry.call.stopScreenShare());
            entry.info.stateData.screenSharing = sharing;
        },
        async setVideoEnabled(callId, on) {
            const { call } = live(callId);
            await (on ? call.startVideo() : call.stopVideo());
        },
        acceptVideoUpgrade: async (callId) => live(callId).call.acceptVideo(),

        // Only the wasm engine has these.
        invite: async (callId, jid) => live(callId).call.invite(jid),
        ring: async (callId, jid) => live(callId).call.ring(jid),
        createCallLink: (media) => manager.createCallLink(media),
        previewCallLink: (link, media) => manager.previewCallLink(link, media),
        async joinCallLink(link, { isVideo = false } = {}) {
            return outgoing(await manager.joinCallLink(link, { video: isVideo }), undefined, isVideo);
        },
        setApprovalRequired: async (callId, required) => live(callId).call.setApprovalRequired(required),
        admit: async (callId, jid) => live(callId).call.admit(jid),
        deny: async (callId, jid) => live(callId).call.deny(jid),

        /** The baileys-voip Call, for what this API does not cover (video players, receivers, stats). */
        getEngineCall: (callId) => entries.get(callId)?.call ?? null,
        getCall: (callId) => entries.get(callId)?.info ?? null,
        getCalls: () => [...entries.values()].map((e) => e.info),
        on: events.on.bind(events),
        off: events.off.bind(events),
        once: events.once.bind(events),
        dispose
    };

    return {
        engine: 'wasm',
        voip,
        events,
        detach() {
            dispose().catch(reportError);
            events.removeAllListeners();
        }
    };
}
