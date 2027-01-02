// Call links, waiting room, invite and ring: the manager's features beyond placing and answering.
import { normalizeDeviceJid, toUserJid } from '../../compat/protocol.js';
import { toError } from '../../compat/util.js';
import { groupParticipantAccountKey } from '../jid.js';
import { resolvePeerLid } from '../peer-devices.js';
import { parseRelayFromAck } from '../relay/relay-ack.js';
import { assertCallAck, buildInviteStanza, buildLinkCreateStanza, buildLinkJoinStanza, buildLinkQueryStanza, buildWaitingRoomStanza, parseCallLink, parseLinkCreateAck, parseLinkJoinAck, parseLinkQueryAck, parseWaitingRoom } from '../signaling/call-link.js';
import { CAPABILITY_OFFER, CAPABILITY_VIDEO_OFFER } from '../signaling/lifecycle.js';
import { parseVoipSettings } from '../signaling/voip-settings.js';
import { CallMediaType, EndCallReason } from '../types.js';
import { selfJidOf } from './call-jids.js';
import { CallInfo } from './call-state.js';
import { WA_CALL_PARTICIPANT_STATE } from './group-participants.js';

const HEARTBEAT_MS = 10_000;
const HEARTBEAT_MAX_FAILURES = 3;

export class WaCallLinks {
    constructor(manager) {
        this.manager = manager;
        this.heartbeats = new Map();
    }
    get deps() {
        return this.manager.deps;
    }
    query(stanza) {
        const { query } = this.deps.lowLevelCoordinator;
        if (!query)
            throw new Error('the host cannot send call requests that expect an answer');
        return query(stanza);
    }
    async create(media = 'audio') {
        return parseLinkCreateAck(await this.query(buildLinkCreateStanza(media === 'video' ? 'video' : 'audio')));
    }
    async preview(link, fallback) {
        const { token, media } = parseCallLink(link, fallback);
        return parseLinkQueryAck(await this.query(buildLinkQueryStanza(token, media)));
    }
    /** Joins through a link; resolves with the call id, waiting for an admin if the link asks that. */
    async join(link, options = {}) {
        const manager = this.manager;
        manager.throwIfDestroyed();
        if (manager.activeCallCount >= manager.maxConcurrentCalls) {
            throw new Error(`max concurrent calls reached (${manager.maxConcurrentCalls})`);
        }
        const { token, media } = parseCallLink(link, options.isVideo ? 'video' : 'audio');
        const isVideo = media === 'video';
        const ack = await this.query(buildLinkJoinStanza(token, media, isVideo ? CAPABILITY_VIDEO_OFFER : CAPABILITY_OFFER));
        const join = parseLinkJoinAck(ack);
        manager.throwIfDestroyed();
        const existing = manager.calls.get(join.callId);
        if (existing && !existing.info.isEnded) {
            throw new Error(`Call ${join.callId} is already on this side`);
        }
        const info = CallInfo.newGroupJoin(join.callId, join.callCreator, isVideo ? CallMediaType.Video : CallMediaType.Audio, undefined);
        info.linkToken = token;
        info.waitingRoom = join.room;
        const session = manager.createSession(info);
        manager.joinableCalls.forget(join.callId);
        manager.reporter.markAnnounced(info);
        try {
            if (join.admitted)
                this.seed(session, ack);
            manager.applyPendingCallKey(session);
            await session.initMedia(selfJidOf(this.deps), join.callCreator);
            manager.throwIfDestroyed();
            if (join.admitted) {
                await session.enterLinkCall(ack);
            }
            else {
                info.inWaitingRoom = true;
                manager.reporter.emitState(info);
                manager.emit('call_waiting_room', info, join.room);
                this.startHeartbeat(session);
            }
        }
        catch (err) {
            manager.discard(session);
            throw err;
        }
        return join.callId;
    }
    seed(session, node) {
        const info = session.info;
        session.applyVoipSettings(parseVoipSettings(node, this.manager.signalingLogger));
        const relay = parseRelayFromAck(node);
        if (relay.endpoints.length > 0)
            info.relayData = relay;
        session.seedGroupComposition(node);
    }
    startHeartbeat(session) {
        const { callId, callCreator } = session.info;
        let failures = 0;
        const timer = setInterval(async () => {
            if (session.info.isEnded || !session.info.inWaitingRoom)
                return this.stopHeartbeat(callId);
            try {
                await this.deps.lowLevelCoordinator.sendNode(buildWaitingRoomStanza('heartbeat', callId, callCreator, { type: 'waiting_room' }));
                failures = 0;
            }
            catch (err) {
                this.manager.logger.warn('waiting room heartbeat failed', { callId, message: toError(err).message });
                if (++failures >= HEARTBEAT_MAX_FAILURES)
                    await this.manager.endCall(callId, EndCallReason.Failed);
            }
        }, HEARTBEAT_MS);
        timer.unref?.();
        this.heartbeats.set(callId, timer);
    }
    stopHeartbeat(callId) {
        clearInterval(this.heartbeats.get(callId));
        this.heartbeats.delete(callId);
    }
    destroy() {
        for (const callId of [...this.heartbeats.keys()])
            this.stopHeartbeat(callId);
    }
    /** A `group_update` that gives us a relay or lists us connected is the admin letting us in. */
    async afterGroupUpdate(session) {
        const info = session.info;
        if (!info.inWaitingRoom || info.isEnded)
            return;
        const selfKey = groupParticipantAccountKey(selfJidOf(this.deps));
        const listed = info.groupComposition?.participants.some((participant) => participant.state === WA_CALL_PARTICIPANT_STATE.Connected &&
            groupParticipantAccountKey(participant.jid) === selfKey);
        if (!listed && !info.relayData)
            return;
        info.inWaitingRoom = false;
        this.stopHeartbeat(info.callId);
        await session.enterLinkCall(null);
    }
    handleWaitingRoomUpdate(session, node) {
        const inner = node.content?.[0];
        const roomNode = inner?.content?.find?.((child) => child.tag === 'waiting_room');
        if (!roomNode)
            return;
        const room = parseWaitingRoom(roomNode);
        session.info.waitingRoom = room;
        this.manager.emit('call_waiting_room', session.info, room);
    }
    liveSession(callId) {
        const session = this.manager.getSessionOrThrow(callId);
        if (session.info.isEnded || session.info.inWaitingRoom) {
            throw new Error(`Call ${callId} is not in progress`);
        }
        return session;
    }
    async waitingRoomRequest(callId, tag, attrs, userJid) {
        const { info } = this.liveSession(callId);
        assertCallAck(await this.query(buildWaitingRoomStanza(tag, callId, info.callCreator, attrs, userJid)), tag);
    }
    setApprovalRequired(callId, required) {
        return this.waitingRoomRequest(callId, 'waiting_room_toggle', { enabled: required ? '1' : '0' });
    }
    admit(callId, userJid) {
        return this.waitingRoomRequest(callId, 'waiting_room_admit', {}, userJid);
    }
    deny(callId, userJid) {
        return this.waitingRoomRequest(callId, 'waiting_room_deny', {}, userJid);
    }
    /** Invites a user not on the call yet; on a 1:1 call this asks the server to make it a group. */
    invite(callId, jid) {
        return this.offerTo(callId, jid, false);
    }
    /** Rings a member of the group call who is not connected. */
    ring(callId, jid) {
        return this.offerTo(callId, jid, true);
    }
    async offerTo(callId, jid, existingOnly) {
        const session = this.liveSession(callId);
        const { info } = session;
        const self = selfJidOf(this.deps);
        const target = toUserJid(await resolvePeerLid(this.deps, toUserJid(jid), this.manager.logger));
        const targetKey = groupParticipantAccountKey(target);
        const selfKey = groupParticipantAccountKey(self);
        if (targetKey === selfKey)
            throw new Error('that is our own account');
        const roster = info.groupComposition?.participants;
        const member = roster?.find((participant) => groupParticipantAccountKey(participant.jid) === targetKey);
        const connected = (participant) => participant.state === WA_CALL_PARTICIPANT_STATE.Connected;
        if (existingOnly) {
            if (!member)
                throw new Error('ring only works for someone already listed on this group call');
            if (connected(member))
                throw new Error('they are already on the call');
        }
        else if (member && connected(member)) {
            throw new Error('they are already on the call');
        }
        const others = roster
            ? roster.filter((participant) => connected(participant) && ![selfKey, targetKey].includes(groupParticipantAccountKey(participant.jid)))
            : [{ jid: toUserJid(info.peerJid), devices: [info.peerJid] }];
        const capability = info.mediaType === CallMediaType.Video ? CAPABILITY_VIDEO_OFFER : CAPABILITY_OFFER;
        const user = (participantJid, devices, ownCapability) => ({
            tag: 'user',
            attrs: { jid: toUserJid(participantJid), state: 'connected' },
            content: devices.map((device) => ({
                tag: 'device',
                attrs: { jid: normalizeDeviceJid(device) },
                content: ownCapability ? [{ tag: 'capability', attrs: { ver: '1' }, content: ownCapability }] : undefined
            }))
        });
        const users = [user(self, [self], capability), ...others.map((participant) => user(participant.jid, participant.devices))];
        const synced = await this.deps.signalDeviceSync.syncDeviceList([target]);
        const devices = synced.flatMap((entry) => entry.deviceJids);
        if (devices.length === 0)
            throw new Error(`no devices to ring for ${jid}`);
        const stanza = buildInviteStanza({
            target,
            devices,
            callId,
            callCreator: info.callCreator,
            users,
            isVideo: info.mediaType === CallMediaType.Video
        });
        // A refusal of this offer must not be read as a refusal of the whole call.
        this.manager.rememberInvite(stanza.attrs.id);
        const ack = await this.query(stanza);
        if (ack?.attrs?.error)
            throw new Error(`invite refused by the server (${ack.attrs.error})`);
    }
}
