// Call links, waiting room, invite and selected group calls against a fake socket (remote media).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachCalls } from '../src/Calls/index.js';

const ME = '911111111111:5@s.whatsapp.net';
const CREATOR = '700000000000001:1@lid';
const A = '700000000000002@lid';
const B = '700000000000003@lid';

const ack = (node, type, content, extra = {}) => ({
    tag: 'ack',
    attrs: { class: 'call', type, id: node.attrs.id, ...extra },
    content
});
const device = (jid) => ({ tag: 'device', attrs: { jid } });
const user = (jid, dev, state = 'connected') => ({ tag: 'user', attrs: { jid, state }, content: [device(dev)] });
const groupInfo = (callId, users) => ({
    tag: 'group_info',
    attrs: { 'call-id': callId, 'call-creator': CREATOR, media: 'audio', 'connected-limit': '8', 'transaction-id': '1' },
    content: users
});
const ME_USER = () => user('911111111111@s.whatsapp.net', ME);

function setup(answer) {
    const ws = new EventEmitter();
    const sent = [];
    const sock = {
        ws,
        authState: { creds: { me: { id: ME } }, keys: { get: async () => ({}) } },
        sendNode: async (node) => { sent.push(node); },
        query: async (node) => { sent.push(node); return answer(node, node.content[0]); },
        assertSessions: async () => true,
        getUSyncDevices: async (jids) => jids.map((jid) => ({ user: jid.split('@')[0].split(':')[0], device: 0 })),
        signalRepository: {}
    };
    const calls = attachCalls(sock, { media: { mode: 'remote' }, logger: { level: 'error', error() {} } });
    return { ...calls, ws, sent };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

test('creates and previews a call link', async () => {
    const { voip, sent, detach } = setup((node, action) => action.tag === 'link_create'
        ? ack(node, 'link_create', [{ tag: 'link_create', attrs: { token: 'TOK', media: 'video' } }])
        : ack(node, 'link_query', [{ tag: 'link_query', attrs: { token: 'TOK', media: 'video', link_creator: CREATOR }, content: [{ tag: 'waiting_room', attrs: { enabled: '1', is_admin: '0' } }] }]));
    const link = await voip.createCallLink('video');
    assert.equal(link.url, 'https://call.whatsapp.com/video/TOK');
    assert.equal(sent[0].attrs.to, '@call');
    const preview = await voip.previewCallLink(link.url);
    assert.equal(preview.approvalRequired, true);
    assert.deepEqual(sent[1].content[0].attrs, { token: 'TOK', media: 'video' });
    detach();
});

test('joins an open link without sending an accept, and admits as admin', async () => {
    const { voip, sent, detach } = setup((node, action) => action.tag === 'link_join'
        ? ack(node, 'link_join', [groupInfo('LINK1', [user(A, '700000000000002:0@lid'), ME_USER()])])
        : ack(node, action.tag));
    const callId = await voip.joinCallLink('https://call.whatsapp.com/voice/TOK');
    assert.equal(callId, 'LINK1');
    assert.equal(voip.getCall(callId).stateData.state, 'connecting');
    assert.equal(sent.some((node) => node.content?.[0]?.tag === 'accept'), false);
    await voip.setApprovalRequired(callId, true);
    await voip.admitWaitingUser(callId, B);
    const admit = sent.at(-1).content[0];
    assert.equal(admit.tag, 'waiting_room_admit');
    assert.equal(admit.content[0].attrs.jid, B);
    await voip.endCall(callId);
    assert.equal(sent.at(-1).content[0].tag, 'terminate');
    detach();
});

test('waits in the waiting room until a group_update admits it', async () => {
    const room = { tag: 'waiting_room', attrs: { 'call-id': 'LINK2', 'call-creator': CREATOR, 'link-token': 'TOK', media: 'audio', enabled: '1', is_admin: '0' } };
    const { voip, ws, sent, detach } = setup((node) => ack(node, 'link_join', [room]));
    const callId = await voip.joinCallLink('TOK');
    assert.equal(voip.getCall(callId).inWaitingRoom, true);
    await assert.rejects(voip.acceptCall(callId), /waiting/);
    ws.emit('CB:call', {
        tag: 'call',
        attrs: { from: `${callId}@call`, id: 'U1' },
        content: [{ tag: 'group_update', attrs: { 'call-id': callId, 'call-creator': CREATOR }, content: [groupInfo(callId, [user(A, '700000000000002:0@lid'), ME_USER()])] }]
    });
    await tick();
    assert.equal(voip.getCall(callId).inWaitingRoom, false);
    assert.equal(voip.getCall(callId).stateData.state, 'connecting');
    assert.ok(sent.length >= 2);
    detach();
});

test('giving up a waiting room sends no terminate', async () => {
    const room = { tag: 'waiting_room', attrs: { 'call-id': 'LINK3', 'call-creator': CREATOR, enabled: '1' } };
    const { voip, sent, detach } = setup((node) => ack(node, 'link_join', [room]));
    const callId = await voip.joinCallLink('TOK');
    await voip.endCall(callId);
    assert.equal(sent.length, 1);
    assert.equal(voip.getCall(callId), null);
    detach();
});

test('places a selected group call, then invites and rings', async () => {
    const { voip, ws, sent, detach } = setup((node) => ack(node, 'offer'));
    const callId = await voip.startCall({ participants: [{ jid: A }, { jid: B }] });
    const offer = sent.find((node) => node.content?.[0]?.tag === 'offer').content[0];
    assert.equal('group-jid' in offer.attrs, false);
    ws.emit('CB:call', {
        tag: 'call',
        attrs: { from: `${callId}@call`, id: 'U2' },
        content: [{ tag: 'group_update', attrs: { 'call-id': callId, 'call-creator': ME }, content: [groupInfo(callId, [ME_USER(), user(A, '700000000000002:0@lid'), user(B, '700000000000003:0@lid', 'disconnected')])] }]
    });
    await tick();
    await voip.ringParticipant(callId, B);
    let stanza = sent.at(-1);
    assert.equal(stanza.attrs.to, B);
    assert.deepEqual(stanza.content[0].content.map((node) => node.tag), ['audio', 'net', 'destination', 'group_info']);
    await assert.rejects(voip.ringParticipant(callId, A), /already/);
    await voip.inviteParticipant(callId, '700000000000009@lid');
    stanza = sent.at(-1);
    assert.equal(stanza.attrs.to, '700000000000009@lid');
    assert.notEqual(voip.getCall(callId).stateData.state, 'ended');
    detach();
});
