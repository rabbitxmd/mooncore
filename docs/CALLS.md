# Calls

Voice, video and group calls for any Baileys socket.

**Contents:** [Setup](#setup) · [Place a call](#place-a-call) · [Incoming calls](#incoming-calls) ·
[Audio](#audio) · [Group calls](#group-calls) · [In-call controls](#in-call-controls) · [Video](#video) ·
[Screen share](#screen-share) · [API](#api) · [Events](#events) · [Options](#options) · [Troubleshooting](#troubleshooting)

## Setup

```bash
npm i github:rabbitxmd/mooncore
```

```js
import makeWASocket from 'baileys'                 // or '@whiskeysockets/baileys', or your fork
import { attachCalls, loadCalls } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })
const calls = await attachCalls(sock)              // { voip, events, detach }
const { EndCallReason } = await loadCalls()        // enums: EndCallReason, CallState, WA_VIDEO_STATE, ...
```

- `calls.voip` is the call API. `calls.events` is an `EventEmitter` carrying every `voip_*` event.
- Attach once per socket. After a reconnect, call `calls.voip.dispose()` and `calls.detach()` on the old
  result, then `attachCalls` on the new socket.
- `attachCalls` verifies the socket first. See [Compatibility](./README.md#compatibility).

## Place a call

```js
const callId = await calls.voip.startCall({ peerJid: '919812345678@s.whatsapp.net' })

calls.events.on('voip_call_state', (call) => console.log(call.callId, call.stateData.state))
await calls.voip.endCall(callId)
```

Options: `isVideo`, `audioFile`, `peerDevices`. One call can be live at a time by default; raise
`maxConcurrentCalls` for more.

## Incoming calls

```js
calls.events.on('voip_call_incoming', async (call) => {
  await calls.voip.acceptCall(call.callId)
  // or: await calls.voip.rejectCall(call.callId, EndCallReason.Declined)
})
```

`call.isGroupCall`, `call.groupJid`, `call.mediaType`, `call.canAccept` and `call.canReject` describe the
offer. `calls.voip.getCalls()` lists tracked calls; `getCall(callId)` returns one or `null`.

## Audio

**Play a file** (needs ffmpeg; converted to 16 kHz mono before sending):

```js
await calls.voip.loadAudio(callId, './hello.mp3')
calls.events.on('voip_call_outbound_audio_finished', (call) => calls.voip.endCall(call.callId))
```

Call it after `startCall` (or after `acceptCall`); it plays once the call is active.

**Live audio** (a microphone, TTS, another call, a stream), 16 kHz mono `Float32Array`:

```js
calls.voip.setExternalAudioMode(callId, true)
const bufferedMs = calls.voip.feedLiveAudio(callId, pcmChunk)

const { pauseMs, resumeMs } = calls.voip.getFeedWatermarksMs()   // backpressure: pause above pauseMs
calls.voip.getLiveBufferMs(callId)
```

**Hear the other side:**

```js
calls.events.on('voip_call_inbound_audio', ({ call, pcm }) => {
  // Float32Array, 16 kHz mono
})
```

## Group calls

Ring a group. Participants must be **LIDs** (`...@lid`), and you leave yourself out:

```js
const meta = await sock.groupMetadata(groupJid)
const me = new Set([sock.user.id, sock.user.lid].filter(Boolean).map((j) => j.split('@')[0].split(':')[0]))

const participants = []
for (const p of meta.participants) {
  const user = p.id.split('@')[0].split(':')[0]
  if (me.has(user)) continue
  const lid = p.lid || await sock.signalRepository.lidMapping.getLIDForPN(p.id)
  if (lid) participants.push({ jid: lid })
}

const callId = await calls.voip.startCall({ groupJid, participants })
```

An incoming group call arrives on `voip_call_incoming` with `call.isGroupCall`; answer it with `acceptCall`.

**Who is on the call** is `call.groupComposition`, and every change is an event:

```js
calls.events.on('voip_call_participants_changed', ({ call, diff }) => {
  console.log('joined', diff.added.map((p) => p.jid))
  console.log('left', diff.removed.map((r) => r.jid))
})
```

**Leave or end.** On a group call `endCall` and `leaveCall` do the same thing: they take *you* off the call.
Nobody can end a group call for everyone; it ends when the last member leaves.

```js
await calls.voip.leaveCall(callId)     // throws on a 1:1 call
```

**Join a call in progress** that you declined, missed, left or were dropped from:

```js
await calls.voip.joinCall(callId)
```

It only knows calls whose offer reached your account, and throws otherwise. Example, join one you missed:

```js
calls.events.on('voip_call_ended', async (call) => {
  if (call.isGroupCall && call.stateData.endReason === EndCallReason.Timeout) {
    await calls.voip.joinCall(call.callId)
  }
})
```

A ring you let go unanswered is ended by the server after about 45 seconds while the call carries on for
the others. If another member rings you again, a new `voip_call_incoming` arrives with the same call id.
Inviting or removing someone mid-call is not supported.

## In-call controls

### React

An emoji reaction on a live call. Needs the call to be active.

```js
calls.voip.sendReaction(callId, '❤️')      // true if it went out, false if the call is not active yet

calls.events.on('voip_call_reaction', ({ call, reaction, participantJid }) => {
  console.log(participantJid, 'reacted', reaction.reaction)   // the glyph itself
})
```

Reactions are momentary: nothing is stored on the call, so a missed event cannot be read back.

### Raise hand

Durable state: the others keep seeing your hand until you lower it.

```js
await calls.voip.setHandRaised(callId, true)
await calls.voip.setHandRaised(callId, false)

calls.events.on('voip_call_hand_raise', ({ call, participantJid, raised }) => {
  console.log(participantJid, raised ? 'raised a hand' : 'lowered a hand')
  console.log('hands up:', [...call.raisedHands])
})
```

Your own state is `call.stateData.handRaised`. The call must be active, otherwise it is a no-op.

### Mute

```js
calls.voip.setMute(callId, true)     // mic off, the other side sees it
calls.voip.setMute(callId, false)

calls.events.on('voip_call_peer_mute', ({ call, muted, participantJid }) => { /* ... */ })
```

On a 1:1 call the other side's state is also `call.stateData.peerAudioMuted`.

Asking **someone else** to mute works on group calls only:

```js
await calls.voip.requestParticipantMute(callId, participantDeviceJid)   // they decide

calls.events.on('voip_call_mute_requested', ({ call, participantJid }) => {
  calls.voip.setMute(call.callId, true)      // nothing is applied for you; comply yourself
})
```

## Video

**Turn a voice call into video** (1:1). It is a handshake and nothing is sent before the peer accepts:

```js
import { loadCalls } from 'mooncore'
const { WA_VIDEO_UPGRADE_RESULT, WA_VIDEO_STATE } = await loadCalls()

const result = await calls.voip.requestVideoUpgrade(callId)
if (result === WA_VIDEO_UPGRADE_RESULT.Accepted) {
  calls.voip.feedLiveVideo(callId, h264AccessUnit, timestampUs)
}
```

Results: `accepted`, `rejected`, `rejected_by_timeout`, `error`, `timeout`. It gives up after about five
seconds. `cancelVideoUpgrade(callId)` withdraws a request before it is answered.

**Answer the other side's request:**

```js
calls.events.on('voip_call_peer_video_state', async ({ call, change }) => {
  if (change.state === WA_VIDEO_STATE.UpgradeRequestV2) {
    await calls.voip.acceptVideoUpgrade(call.callId)    // or rejectVideoUpgrade
  }
})
```

Answer within about five seconds, or the peer withdraws. After you accept, `feedLiveVideo` returns `0`
until the peer's camera is on (three seconds at most), then the stream starts at your next key frame.

**Group calls:** `setVideoEnabled(callId, true|false)` is your camera; `requestVideoUpgrade` asks the
server to make the whole call a video call, and every member then gets `voip_call_video_upgraded`.

**Frames in, frames out.** The picture is **H.264 Annex-B access units**, in both directions. Nothing
captures a camera for you: no frames fed means no picture.

```js
calls.events.on('voip_call_inbound_video', ({ call, frame, participantJid }) => { /* one H.264 AU per frame */ })
```

`setVideoSubscriptions(callId, subs | null)` chooses whose video you ask for, but is not sent to the relay
yet; video arrives without it.

## Screen share

A screen share is video: encode what you want to show as H.264 and feed it into the call.

```js
calls.events.on('voip_call_screen_share', ({ participantJid, share }) => {
  console.log(participantJid, share.state, share.screenWidth, share.screenHeight)
})

await calls.voip.setScreenShare(callId, true)             // the call must already carry video
calls.voip.feedLiveVideo(callId, h264AccessUnit, timestampUs)
await calls.voip.setScreenShare(callId, false)
```

A ready helper that turns an image or video file into access units and paces them is in
[`examples/screen-share.js`](../examples/screen-share.js). To share a live desktop, feed `feedLiveVideo`
from your own capture source the same way.

`feedLiveVideo` returns the number of RTP packets sent. `0` means video is not active yet or is waiting
for the next key frame.

## API

`calls.voip`:

| Method | What it does |
| --- | --- |
| `startCall({ peerJid, isVideo?, audioFile?, peerDevices? })` | Place a 1:1 call, returns `callId` |
| `startCall({ groupJid, participants, isVideo? })` | Place a group call (participants are LIDs) |
| `acceptCall(callId)` / `rejectCall(callId, reason?)` | Answer or decline an incoming call |
| `endCall(callId, reason?)` | Hang up (on a group call, step out) |
| `leaveCall(callId)` / `joinCall(callId)` | Leave a group call that goes on / join one in progress |
| `loadAudio(callId, path)` | Play a file into the call (ffmpeg) |
| `setExternalAudioMode(callId, on)` / `feedLiveAudio(callId, pcm)` | Live PCM input; returns buffered ms |
| `getLiveBufferMs(callId)` / `getFeedWatermarksMs()` | Backpressure for the live feed |
| `setMute(callId, muted)` | Mute or unmute yourself |
| `requestParticipantMute(callId, jid)` | Ask a group participant to mute |
| `sendReaction(callId, emoji)` | Emoji reaction; `false` if nothing went out |
| `setHandRaised(callId, raised)` | Raise or lower your hand |
| `requestVideoUpgrade(callId)` | Ask to make the call video; resolves with the outcome |
| `acceptVideoUpgrade(callId)` / `rejectVideoUpgrade(callId)` | Answer the peer's request |
| `cancelVideoUpgrade(callId)` | Withdraw your request |
| `setVideoEnabled(callId, on)` | Camera on/off on a group call |
| `setVideoSubscriptions(callId, subs \| null)` | Choose whose video to ask for (not sent to the relay yet) |
| `feedLiveVideo(callId, h264AU, timestampUs)` | Send a video frame; returns packets sent (`0` = not active or held) |
| `setScreenShare(callId, sharing)` | Start or stop a screen share |
| `getCall(callId)` / `getCalls()` | Call snapshots |
| `on` / `off` / `once` | Manager-level events |
| `dispose()` | Tear down the coordinator and destroy every call |

`EndCallReason`: `user_ended`, `declined`, `timeout`, `busy`, `cancelled`, `failed`, `relay_lost`,
`setup_failed`, `invisible`, `do_not_disturb`, `accepted_elsewhere`, `rejected_elsewhere`, `unknown`.

## Events

All on `calls.events`:

| Event | Payload | When |
| --- | --- | --- |
| `voip_call_incoming` | `CallInfo` | An offer arrived |
| `voip_call_state` | `CallInfo` | State change |
| `voip_call_ended` | `CallInfo` | Call finished (`call.stateData.endReason`) |
| `voip_call_inbound_audio` | `{ call, pcm }` | Decoded peer audio, 16 kHz mono |
| `voip_call_outbound_audio_finished` | `CallInfo` | A loaded file finished playing |
| `voip_call_peer_mute` | `{ call, muted, participantJid? }` | Someone muted or unmuted |
| `voip_call_mute_requested` | `{ call, participantJid, requestState }` | Someone asked you to mute |
| `voip_call_reaction` | `{ call, reaction, participantJid? }` | Emoji reaction |
| `voip_call_hand_raise` | `{ call, participantJid, raised }` | Hand raised or lowered |
| `voip_call_peer_video_state` | `{ call, change, participantJid? }` | Video state change; also the upgrade request |
| `voip_call_video_upgraded` | `{ call, participantJid }` | A group call became video |
| `voip_call_inbound_video` | `{ call, frame, participantJid? }` | One H.264 access unit |
| `voip_call_inbound_video_rtp` | `{ call, packet, participantJid? }` | Raw video RTP packet |
| `voip_call_screen_share` | `{ call, share, participantJid? }` | Screen-share state |
| `voip_call_participants_changed` | `{ call, diff }` | Group roster change |
| `voip_call_participant_media` | `{ call, participantJid, receiving }` | A member's media started or stopped |
| `voip_call_participant_audio` | `{ call, participantJid, pcm }` | One member's audio before the mix (`participantAudio` option) |
| `voip_call_error` | `Error` | Engine error |

## Options

```js
const calls = await attachCalls(sock, {
  logger,                       // your pino logger; silent when omitted
  maxConcurrentCalls: 2,        // default 1
  participantAudio: true,       // emit voip_call_participant_audio (costs a copy per frame)
  useOriginalRelayPort: true,   // relay port choice; the default is picked per account type
  logLevel: 'warn',             // cap the chatty call diagnostics
})
```

Other options (`mlowRed`, `mlowCompanionModel`, `useRawUdpTransport`, `media: { mode: 'remote' }`) are
advanced; see `src/calls/core/WaVoipCoordinator.d.ts`.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Rings, but no audio | `npm ls @roamhq/wrtc libmlow-wasm-fork`. A missing package is reported on `voip_call_error`. |
| `ffmpeg not found` | Install `ffmpeg`, or confirm `ffmpeg-static` installed. Only audio files need it. |
| Group call rings nobody | Participants must be LIDs, and you leave yourself out. |
| Second call refused | One call at a time by default. End the other or raise `maxConcurrentCalls`. |
| No picture | Video needs H.264 frames fed with `feedLiveVideo`. |

---

Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
