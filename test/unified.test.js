import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachUnifiedCalls } from '../src/Calls/unified.js';

const stanza = (id, tag) => ({ tag: 'call', content: [{ tag, attrs: { 'call-id': id } }] });

const setup = async () => {
    const sock = { ws: new EventEmitter() };
    const got = { native: [], side: [] };
    const sideCalls = new Map();
    const engine = (name, voip) => async (view) => {
        view.ws.on('CB:call', (n) => got[name].push(n.content[0].attrs['call-id']));
        return { voip, events: new EventEmitter(), detach() {} };
    };
    const native = { getCall: () => null, getCalls: () => [], endCall: async (id) => `native:${id}`, joinCall: async () => {}, dispose() {} };
    let release;
    const side = {
        getCall: (id) => sideCalls.get(id) ?? null,
        getCalls: () => [...sideCalls.values()],
        endCall: async (id) => `side:${id}`,
        invite: async (id, jid) => `${id}+${jid}`,
        joinCallLink: () => new Promise((r) => (release = () => (sideCalls.set('L', { callId: 'L' }), r('L')))),
        dispose() {}
    };
    const calls = await attachUnifiedCalls(sock, { attachNative: engine('native', native), attachSide: engine('side', side) });
    return { sock, got, calls, release: () => release() };
};

test('unified calls: each stanza reaches exactly one engine, and methods follow the call', async () => {
    const { sock, got, calls, release } = await setup();
    sock.ws.emit('CB:call', stanza('N', 'offer'));

    const joining = calls.voip.joinCallLink('https://call.whatsapp.com/voice/x');
    await new Promise((r) => setImmediate(r));
    sock.ws.emit('CB:call', stanza('L', 'group_update')); // id not known yet
    sock.ws.emit('CB:call', stanza('M', 'offer')); // an incoming call stays native
    release();
    await joining;
    sock.ws.emit('CB:call', stanza('L', 'terminate'));
    sock.ws.emit('CB:call', stanza('N', 'terminate'));

    assert.deepEqual(got.side, ['L', 'L']);
    assert.deepEqual(got.native, ['N', 'M', 'N']);
    assert.equal(await calls.voip.endCall('L'), 'side:L');
    assert.equal(await calls.voip.endCall('N'), 'native:N');
    assert.equal(await calls.voip.invite('L', 'j'), 'L+j');
    await assert.rejects(calls.voip.invite('N', 'j'), /invitable/);
    assert.throws(() => calls.voip.joinCall('L'), /not available/);

    calls.detach();
    assert.equal(sock.ws.listenerCount('CB:call'), 0);
});
