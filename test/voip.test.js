// `createCallManager` end to end on the Calls engine, against a fake socket (remote media).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

const ME = '911111111111:5@s.whatsapp.net';
const A = '700000000000002@lid';
const B = '700000000000003@lid';
const C = '700000000000009@lid';
const device = (jid) => ({ tag: 'device', attrs: { jid } });
const user = (jid, dev, state = 'connected') => ({ tag: 'user', attrs: { jid, state }, content: [device(dev)] });
const me = () => user('911111111111@s.whatsapp.net', ME);
const info = (id, users) => ({
    tag: 'group_info',
    attrs: { 'call-id': id, 'call-creator': '700000000000001:1@lid', media: 'audio', 'connected-limit': '8', 'transaction-id': '1' },
    content: users
});

function fakeSock() {
    const sent = [];
    const sock = {
        ws: new EventEmitter(),
        ev: new EventEmitter(),
        user: { id: ME },
        authState: { creds: { me: { id: ME } }, keys: { get: async () => ({}) } },
        sendNode: async (node) => { sent.push(node); },
        query: async (node) => {
            sent.push(node);
            const action = node.content[0];
            const ack = (content) => ({ tag: 'ack', attrs: { class: 'call', type: action.tag, id: node.attrs.id }, content });
            if (action.tag === 'link_create')
                return ack([{ tag: 'link_create', attrs: { token: 'TOK', media: 'audio' } }]);
            if (action.tag === 'link_query')
                return ack([{ tag: 'link_query', attrs: { token: 'TOK', media: 'audio' }, content: [{ tag: 'waiting_room', attrs: { enabled: '1' } }] }]);
            if (action.tag === 'link_join')
                return ack([info('LINKCALL', [user(A, '700000000000002:0@lid'), me()])]);
            return ack();
        },
        assertSessions: async () => true,
        getUSyncDevices: async (jids) => jids.map((jid) => ({ user: jid.split('@')[0].split(':')[0], device: 0 })),
        signalRepository: {
            lidMapping: { getLIDForPN: async () => null },
            encryptMessage: async ({ data }) => ({ type: 'msg', ciphertext: data }),
            decryptMessage: async ({ ciphertext }) => ciphertext
        }
    };
    return { sock, sent };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 100));

// `createCallManager` needs `baileys`; the engine itself only needs the socket.
const { createCallManager } = await import('../src/voip/dist/manager.js');
const managerFor = async (sock) => {
    const manager = createCallManager(sock, { calls: { media: { mode: 'remote' }, logger: { level: 'error', error() {} }, resumeAfterMs: 10 } });
    await manager.ready;
    return manager;
};

test('call links, invite and ring work through the call manager', async () => {
    const { sock, sent } = fakeSock();
    const manager = await managerFor(sock);
    const link = await manager.createCallLink('audio');
    assert.equal(link.url, 'https://call.whatsapp.com/voice/TOK');
    assert.equal((await manager.previewCallLink(link.url)).waitingRoomEnabled, true);
    const joined = await manager.joinCallLink(link.url);
    assert.equal(joined.status, 'active');
    await joined.setApprovalRequired(true);
    await joined.admit(B);
    await joined.hangup();
    assert.equal(joined.status, 'ended');

    const call = await manager.placeGroupCall([A, B]);
    sock.ws.emit('CB:call', {
        tag: 'call',
        attrs: { from: `${call.id}@call`, id: 'U1' },
        content: [{ tag: 'group_update', attrs: { 'call-id': call.id, 'call-creator': ME }, content: [info(call.id, [me(), user(A, '700000000000002:0@lid'), user(B, '700000000000003:0@lid', 'disconnected')])] }]
    });
    await tick();
    await call.ring(B);
    await call.invite(C);
    assert.deepEqual(sent.filter((node) => node.content?.[0]?.tag === 'offer').map((node) => node.attrs.to).slice(-2), [B, C]);
    await call.hangup();
    await manager.destroy();
});

test('an incoming group call rings, is answered and hung up', async () => {
    const { sock, sent } = fakeSock();
    const manager = await managerFor(sock);
    const incoming = new Promise((resolve) => manager.once('incoming', resolve));
    sock.ws.emit('CB:call', {
        tag: 'call',
        attrs: { from: '700000000000001:1@lid', id: 'S1', t: String(Math.floor(Date.now() / 1000)) },
        content: [{
            tag: 'offer',
            attrs: { 'call-id': 'GROUPIN', 'call-creator': '700000000000001:1@lid', 'group-jid': '123@g.us' },
            content: [{ tag: 'audio', attrs: { enc: 'opus', rate: '16000' } }, info('GROUPIN', [user(A, '700000000000002:0@lid'), me()])]
        }]
    });
    const ringing = await incoming;
    assert.equal(ringing.isGroup, true);
    const call = await ringing.accept();
    await call.setMuted(true);
    assert.equal(call.muted, true);
    await call.hangup();
    assert.equal(call.status, 'ended');
    assert.ok(sent.some((node) => node.content?.[0]?.tag === 'accept'));
    await manager.destroy();
});
