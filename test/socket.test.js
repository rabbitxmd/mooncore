import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { attachCalls, checkSocket } from '../src/index.js';

const full = () => ({
    ws: new EventEmitter(),
    authState: { creds: { me: { id: '911111111111:5@s.whatsapp.net' } }, keys: { get: async () => ({}) } },
    sendNode: async () => {},
    assertSessions: async () => true,
    getUSyncDevices: async () => [],
    signalRepository: {
        encryptMessage: async () => ({ type: 'msg', ciphertext: new Uint8Array() }),
        decryptMessage: async () => new Uint8Array()
    }
});

test('a complete socket passes', () => {
    const report = checkSocket(full());
    assert.equal(report.ok, true);
    assert.deepEqual(report.missing, []);
    assert.deepEqual(report.optionalMissing, ['signalRepository.lidMapping.getLIDForPN']);
});

test('missing members are listed by name', () => {
    const sock = full();
    delete sock.assertSessions;
    delete sock.signalRepository.decryptMessage;
    const report = checkSocket(sock);
    assert.equal(report.ok, false);
    assert.deepEqual(report.missing, ['assertSessions', 'signalRepository.decryptMessage']);
});

test('adapters fill in what a build names differently', () => {
    const sock = full();
    delete sock.assertSessions;
    assert.equal(checkSocket(sock).ok, false);
    assert.equal(checkSocket(sock, { assertSessions: async () => true }).ok, true);
});

test('attachCalls refuses an incomplete socket with a clear error', async () => {
    const sock = full();
    delete sock.sendNode;
    await assert.rejects(() => attachCalls(sock), /missing sendNode/);
});

test('attachCalls rejects an unknown adapter name', async () => {
    await assert.rejects(() => attachCalls(full(), { adapters: { sendnode() {} } }), /unknown adapter sendnode/);
});

test('attachCalls works on a complete socket and detaches', async () => {
    const sock = full();
    const calls = await attachCalls(sock);
    assert.equal(typeof calls.voip.startCall, 'function');
    assert.ok(sock.ws.listenerCount('CB:call') > 0);
    calls.detach();
    assert.equal(sock.ws.listenerCount('CB:call'), 0);
});
