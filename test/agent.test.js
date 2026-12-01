import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createResampler, float32ToInt16, int16ToFloat32, rms } from '../src/agent/audio.js';
import { connectGeminiLive } from '../src/agent/gemini-live.js';
import { attachVoiceAgent } from '../src/agent/voice-agent.js';

const sine = (freq, rate, n) => Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * freq * i) / rate));

test('int16 <-> float32 round trip', () => {
    const src = Float32Array.from([0, 0.5, -0.5, 1, -1]);
    const back = int16ToFloat32(float32ToInt16(src));
    for (let i = 0; i < src.length; i++) assert.ok(Math.abs(back[i] - src[i]) < 1e-3);
});

test('resampler 24k -> 16k keeps a tone and the right length', () => {
    const out = createResampler(24000, 16000)(sine(440, 24000, 24000));
    assert.ok(Math.abs(out.length - 16000) < 40);
    const level = rms(out.slice(100, out.length - 100));
    assert.ok(Math.abs(level - 0.5 / Math.SQRT2) < 0.03, `rms ${level}`);
});

test('resampler is the same in chunks and in one go', () => {
    const input = sine(300, 24000, 4800);
    const whole = createResampler(24000, 16000)(input);
    const part = createResampler(24000, 16000);
    const pieces = [part(input.slice(0, 1000)), part(input.slice(1000, 1001)), part(input.slice(1001))];
    const joined = Float32Array.from(pieces.flatMap((p) => [...p]));
    assert.equal(joined.length, whole.length);
    for (let i = 0; i < whole.length; i++) assert.ok(Math.abs(joined[i] - whole[i]) < 1e-6);
});

class FakeWS extends EventTarget {
    static last;
    readyState = 0;
    sent = [];
    constructor(url) {
        super();
        this.url = url;
        FakeWS.last = this;
        queueMicrotask(() => {
            this.readyState = 1;
            this.dispatchEvent(new Event('open'));
        });
    }
    send(data) {
        const msg = JSON.parse(data);
        this.sent.push(msg);
        if (msg.setup) queueMicrotask(() => this.push({ setupComplete: {} }));
    }
    push(obj) {
        const e = new Event('message');
        e.data = JSON.stringify(obj);
        this.dispatchEvent(e);
    }
    close() {
        this.readyState = 3;
        this.dispatchEvent(new Event('close'));
    }
}

test('gemini client: setup, audio, transcripts, tool round trip', async () => {
    const got = { audio: [], heard: [], said: [], tools: [] };
    const session = await connectGeminiLive(
        { apiKey: 'k', model: 'm1', instruction: 'hi', tools: [{ name: 't' }], webSocket: FakeWS },
        {
            audio: (b) => got.audio.push(b),
            heard: (t) => got.heard.push(t),
            said: (t) => got.said.push(t),
            tool: (name, args) => {
                got.tools.push([name, args]);
                return { done: 1 };
            }
        }
    );
    const ws = FakeWS.last;
    assert.match(ws.url, /key=k$/);
    const setup = ws.sent[0].setup;
    assert.equal(setup.model, 'models/m1');
    assert.equal(setup.systemInstruction.parts[0].text, 'hi');
    assert.deepEqual(setup.generationConfig.responseModalities, ['AUDIO']);

    session.sendAudio(Buffer.from([1, 0, 2, 0]));
    const a = ws.sent.at(-1).realtimeInput.audio;
    assert.equal(a.mimeType, 'audio/pcm;rate=16000');
    assert.deepEqual([...Buffer.from(a.data, 'base64')], [1, 0, 2, 0]);

    ws.push({ serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.from([9, 0]).toString('base64') } }] }, inputTranscription: { text: 'yo' }, outputTranscription: { text: 'hello' } } });
    ws.push({ toolCall: { functionCalls: [{ id: 'c1', name: 'save_message', args: { message: 'm' } }] } });
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual([...got.audio[0]], [9, 0]);
    assert.deepEqual(got.heard, ['yo']);
    assert.deepEqual(got.said, ['hello']);
    assert.deepEqual(got.tools, [['save_message', { message: 'm' }]]);
    assert.deepEqual(ws.sent.at(-1).toolResponse.functionResponses[0], { id: 'c1', name: 'save_message', response: { done: 1 } });
    session.close();
});

test('gemini client: needs an api key', async () => {
    await assert.rejects(connectGeminiLive({ webSocket: FakeWS }), /API key/);
});

const makeCalls = () => {
    const events = new EventEmitter();
    const fed = [];
    const log = { accepted: [], ended: [], external: [] };
    const voip = {
        acceptCall: async (id) => log.accepted.push(id),
        endCall: async (id) => log.ended.push(id),
        setExternalAudioMode: (id, on) => log.external.push([id, on]),
        getFeedWatermarksMs: () => ({ pauseMs: 400, resumeMs: 150 }),
        getLiveBufferMs: () => 0,
        feedLiveAudio: (id, data) => fed.push([id, data])
    };
    return { events, voip, fed, log };
};

test('voice agent: answers, talks, saves a message, reports', async () => {
    const calls = makeCalls();
    const sent = [];
    let handlers;
    const ends = [];
    const messages = [];
    await attachVoiceAgent(calls, {
        greet: 'GREET',
        onMessage: (m) => messages.push(m.message),
        onEnd: (e) => ends.push(e),
        connect: async (_o, h) => {
            handlers = h;
            return { sendAudio: (b) => sent.push(['audio', b.length]), sendText: (t) => sent.push(['text', t]), close() {} };
        }
    });
    const call = { callId: 'c1', mediaType: 'audio', stateData: { state: 'incoming_ringing' } };
    calls.events.emit('voip_call_incoming', call);
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(calls.log.accepted, ['c1']);

    calls.events.emit('voip_call_state', { ...call, stateData: { state: 'active' } });
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(calls.log.external, [['c1', true]]);
    assert.deepEqual(sent[0], ['text', 'GREET']);

    calls.events.emit('voip_call_inbound_audio', { call, pcm: new Float32Array(320) });
    assert.deepEqual(sent[1], ['audio', 640]);

    handlers.heard('hello');
    handlers.audio(Buffer.alloc(4800)); // 100 ms at 24 kHz
    await new Promise((r) => setTimeout(r, 80));
    assert.ok(calls.fed.length >= 1 && calls.fed[0][0] === 'c1');
    assert.ok(calls.fed[0][1] instanceof Float32Array);

    await handlers.tool('save_message', { caller_name: 'A', message: 'call me' });
    assert.deepEqual(messages, ['call me']);

    calls.events.emit('voip_call_ended', call);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(ends.length, 1);
    assert.equal(ends[0].reason, 'ended');
    assert.deepEqual(ends[0].messages, [{ callerName: 'A', message: 'call me' }]);
    assert.equal(ends[0].transcript[0].text, 'hello');
    assert.deepEqual(calls.log.ended, []);
});

test('voice agent: skips video and group calls; interrupt clears queue; end_call hangs up', async () => {
    const calls = makeCalls();
    let handlers;
    await attachVoiceAgent(calls, {
        connect: async (_o, h) => {
            handlers = h;
            return { sendAudio() {}, sendText() {}, close() {} };
        }
    });
    calls.events.emit('voip_call_incoming', { callId: 'v', mediaType: 'video', stateData: {} });
    calls.events.emit('voip_call_incoming', { callId: 'g', mediaType: 'audio', groupJid: 'x@g.us', stateData: {} });
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(calls.log.accepted, []);

    const call = { callId: 'c2', mediaType: 'audio', stateData: {} };
    calls.events.emit('voip_call_incoming', call);
    await new Promise((r) => setTimeout(r, 5));
    calls.events.emit('voip_call_state', { ...call, stateData: { state: 'active' } });
    await new Promise((r) => setTimeout(r, 5));
    calls.voip.getLiveBufferMs = () => 9999; // full: nothing is fed
    handlers.audio(Buffer.alloc(4800));
    handlers.interrupted();
    calls.voip.getLiveBufferMs = () => 0;
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(calls.fed.length, 0);

    await handlers.tool('end_call', {});
    handlers.turn();
    await new Promise((r) => setTimeout(r, 1700));
    assert.deepEqual(calls.log.ended, ['c2']);
});
