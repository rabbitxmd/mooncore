// Call links, the waiting room and inviting into a live call. Stanza shapes follow whatsapp-rust (MIT).
import { findNodeChild, getNodeChildrenByTag } from '../../compat/transport.js';
import { VIDEO_DEC_H264, VIDEO_ENC_H264 } from './video-state.js';
import { generateCallStanzaId, toCallServerJid } from './call-stanza.js';

/** Link and service requests are addressed to the call server itself. */
const CALL_SERVICE_JID = '@call';

const LINK_URL = /^https:\/\/(?:call(?:\.[a-z0-9.-]+)?\.whatsapp\.com|web\.whatsapp\.com\/call)\/(voice|audio|video)\/([^/?#\s]+)/i;

/** `{ token, media }` of a call-link URL or bare token; `media` defaults to `fallback`. */
export function parseCallLink(link, fallback = 'audio') {
    const value = String(link ?? '').trim();
    const match = LINK_URL.exec(value);
    if (match)
        return { token: match[2], media: match[1].toLowerCase() === 'video' ? 'video' : 'audio' };
    if (!value || /[/\s]/.test(value))
        throw new Error('invalid call link');
    return { token: value, media: fallback === 'video' ? 'video' : 'audio' };
}

export function callLinkUrl(token, media) {
    return `https://call.whatsapp.com/${media === 'video' ? 'video' : 'voice'}/${token}`;
}

function serviceStanza(to, tag, attrs, content) {
    return {
        tag: 'call',
        attrs: { to, id: generateCallStanzaId() },
        content: [content ? { tag, attrs, content } : { tag, attrs }]
    };
}

export const buildLinkCreateStanza = (media) => serviceStanza(CALL_SERVICE_JID, 'link_create', { media });

export const buildLinkQueryStanza = (token, media) => serviceStanza(CALL_SERVICE_JID, 'link_query', { token, media });

export function buildLinkJoinStanza(token, media, capability) {
    const content = [{ tag: 'audio', attrs: { enc: 'opus', rate: '16000' } }];
    if (media === 'video')
        content.push({ tag: 'video', attrs: { dec: VIDEO_DEC_H264, device_orientation: '0' } });
    content.push({ tag: 'net', attrs: { medium: '2' } }, { tag: 'capability', attrs: { ver: '1' }, content: capability });
    return serviceStanza(CALL_SERVICE_JID, 'link_join', { token, media }, content);
}

/** A waiting-room request about one live call: `heartbeat`, `waiting_room_toggle`, `_admit`, `_deny`. */
export function buildWaitingRoomStanza(tag, callId, callCreator, attrs = {}, userJid) {
    return serviceStanza(toCallServerJid(callId), tag, { 'call-id': callId, 'call-creator': callCreator, ...attrs }, userJid ? [{ tag: 'user', attrs: { jid: userJid } }] : undefined);
}

/** Throws unless `ack` is the server's clean answer of `type`. */
export function assertCallAck(ack, type) {
    if (ack?.tag !== 'ack' || ack.attrs?.class !== 'call' || ack.attrs?.type !== type) {
        throw new Error(`unexpected answer to ${type}`);
    }
    if (ack.attrs.error)
        throw new Error(`${type} refused by the server (${ack.attrs.error})`);
}

function ackChild(ack, type) {
    assertCallAck(ack, type);
    const child = findNodeChild(ack, type);
    if (!child)
        throw new Error(`${type} answer carries nothing`);
    return child;
}

export function parseLinkCreateAck(ack) {
    const { token, media } = ackChild(ack, 'link_create').attrs;
    if (!token)
        throw new Error('link_create answer carries no token');
    return { token, media, url: callLinkUrl(token, media) };
}

export function parseLinkQueryAck(ack) {
    const child = ackChild(ack, 'link_query');
    const room = findNodeChild(child, 'waiting_room');
    return {
        token: child.attrs.token,
        media: child.attrs.media,
        creator: child.attrs.link_creator,
        creatorPn: child.attrs.link_creator_pn,
        approvalRequired: room?.attrs?.enabled === '1',
        isAdmin: room?.attrs?.is_admin === '1'
    };
}

export function parseWaitingRoom(node) {
    const attrs = node?.attrs ?? {};
    return {
        callId: attrs['call-id'],
        callCreator: attrs['call-creator'],
        token: attrs['link-token'],
        media: attrs.media,
        enabled: attrs.enabled === '1',
        isAdmin: attrs.is_admin === '1',
        users: getNodeChildrenByTag(node, 'user').map((user) => ({
            jid: user.attrs.jid,
            pn: user.attrs.user_pn,
            state: user.attrs.state
        }))
    };
}

/** A join either admitted us (`<group_info>`) or left us in the `<waiting_room>`. */
export function parseLinkJoinAck(ack) {
    assertCallAck(ack, 'link_join');
    const roomNode = findNodeChild(ack, 'waiting_room');
    const groupInfo = findNodeChild(ack, 'group_info');
    const room = roomNode ? parseWaitingRoom(roomNode) : null;
    const callId = room?.callId ?? groupInfo?.attrs?.['call-id'];
    const callCreator = room?.callCreator ?? groupInfo?.attrs?.['call-creator'];
    if (!callId || !callCreator)
        throw new Error('link_join answer names no call');
    return { callId, callCreator, room, admitted: !!groupInfo };
}

/**
 * The `<offer>` that rings one user into a live call, addressed to the user. It carries no key:
 * that arrives over `enc_rekey` once they are on the call.
 */
export function buildInviteStanza({ target, devices, callId, callCreator, users, isVideo }) {
    const content = [{ tag: 'audio', attrs: { enc: 'opus', rate: '16000' } }];
    if (isVideo) {
        content.push({
            tag: 'video',
            attrs: { enc: VIDEO_ENC_H264, dec: VIDEO_DEC_H264, screen_width: '1920', screen_height: '1080', device_orientation: '0' }
        });
    }
    content.push({ tag: 'net', attrs: { medium: '2' } }, { tag: 'destination', attrs: {}, content: devices.map((jid) => ({ tag: 'to', attrs: { jid } })) }, { tag: 'group_info', attrs: {}, content: users });
    return {
        tag: 'call',
        attrs: { to: target, id: generateCallStanzaId() },
        content: [{ tag: 'offer', attrs: { 'call-id': callId, 'call-creator': callCreator }, content }]
    };
}
