import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { attachCalls } from '../src/index.js';

class FakeCall extends EventEmitter {
    status = 'offering';
    frames = 0;
    audio = new PassThrough();
    receiver = { subscribe: () => this.audio };
    constructor(id) {
        super();
        this.id = id;
    }
    go(status, endReason) {
        this.status = status;
        this.emit('stateChange', {}, { status, endReason });
    }
    subscribe(player) {
        player.subscribe({ ready: () => this.status === 'active', writeFrame: () => this.frames++ });
    }
    async hangup() {
        this.go('ended', { by: 'local' });
    }
}

const setup = async () => {
    const manager = new EventEmitter();
    const call = new FakeCall('A');
    Object.assign(manager, { place: async () => call, destroy: async () => {} });
    const calls = await attachCalls({}, { engine: 'wasm', createManager: () => manager });
    const seen = [];
    for (const name of ['voip_call_incoming', 'voip_call_state', 'voip_call_ended'])
        calls.events.on(name, (c) => seen.push(`${name}:${c.stateData.state}`));
    return { manager, call, calls, seen };
};

test('wasm engine: outgoing call uses the same states, events and audio format', async () => {
    const { call, calls, seen } = await setup();
    const id = await calls.voip.startCall({ peerJid: '1@s.whatsapp.net' });
    call.go('ringing');
    call.go('active');
    const inbound = once(calls.events, 'voip_call_inbound_audio');
    call.audio.write(Buffer.from([0, 64, 0, 192]));
    assert.deepEqual([...(await inbound)[0].pcm], [0.5, -0.5]);

    calls.voip.setExternalAudioMode(id, true);
    assert.equal(calls.voip.feedLiveAudio(id, new Float32Array(1920)), 120);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(call.frames, 2);
    assert.equal(calls.voip.getLiveBufferMs(id), 0);

    await calls.voip.endCall(id);
    assert.equal(seen.at(-1), 'voip_call_ended:ended');
    assert.equal(seen.filter((e) => e.startsWith('voip_call_ended')).length, 1);
    assert.equal(calls.voip.getCall(id), null);
});

test('wasm engine: incoming call is accepted, or ends when missed', async () => {
    const { manager, call, calls, seen } = await setup();
    const incoming = { id: 'A', caller: '2@lid', isVideo: false, isGroup: false, participants: [], accept: async () => call };
    manager.emit('incoming', incoming);
    assert.equal(calls.voip.getCall('A').canAccept, true);
    await calls.voip.acceptCall('A');
    call.go('active');
    assert.equal(calls.voip.getCall('A').isActive, true);

    manager.emit('incoming', { ...incoming, id: 'B' });
    manager.emit('missed', 'B', 'remote');
    assert.equal(calls.voip.getCall('B'), null);
    assert.equal(seen.at(-1), 'voip_call_ended:ended');
    calls.detach();
});

test('attachCalls rejects an unknown engine', async () => {
    await assert.rejects(attachCalls({}, { engine: 'nope' }), /unknown call engine/);
});
