import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createCalls } from '../src/index.js';

const fakeSocket = () => ({ ev: new EventEmitter() });
const managers = [];
const createManager = () => {
    const manager = Object.assign(new EventEmitter(), { destroy: async () => {} });
    managers.push(manager);
    return manager;
};
const incoming = (id) => ({ id, caller: '2@lid', isVideo: false, isGroup: false, participants: [] });

test('createCalls keeps listeners and voip across a reconnect', async () => {
    const calls = createCalls({ engine: 'wasm', createManager });
    const { voip } = calls;
    const seen = [];
    calls.events.on('voip_call_incoming', (c) => seen.push(`in:${c.callId}`));
    calls.events.on('voip_call_ended', (c) => seen.push(`end:${c.callId}`));
    assert.throws(() => voip.getCalls(), /not connected/);

    const first = fakeSocket();
    calls.use(first);
    let ready = once(calls.events, 'ready');
    first.ev.emit('connection.update', { connection: 'open' });
    await ready;
    managers.at(-1).emit('incoming', incoming('A'));
    assert.equal(voip.getCalls().length, 1);

    first.ev.emit('connection.update', { connection: 'close' });
    assert.equal(calls.connected, false);

    const second = fakeSocket();
    calls.use(second);
    ready = once(calls.events, 'ready');
    second.ev.emit('connection.update', { connection: 'open' });
    await ready;
    managers.at(-1).emit('incoming', incoming('B'));

    assert.deepEqual(seen, ['in:A', 'end:A', 'in:B']);
    assert.equal(first.ev.listenerCount('connection.update'), 0);
    calls.detach();
});

test('createCalls discards an attach that finishes after the socket closed', async () => {
    const calls = createCalls({ engine: 'wasm', createManager });
    const sock = fakeSocket();
    calls.use(sock);
    sock.ev.emit('connection.update', { connection: 'open' });
    sock.ev.emit('connection.update', { connection: 'close' });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(calls.connected, false);
});
