<div align="center">

<img src="./assets/banner.png" alt="Mooncore. Calls and AI voice agents for any Baileys socket." width="100%">

<br>

[![version](https://img.shields.io/badge/version-0.3.0-111111?style=flat-square)](./package.json)
[![node](https://img.shields.io/badge/node-%E2%89%A5%2020-111111?style=flat-square)](#install)
[![license](https://img.shields.io/badge/license-MIT-111111?style=flat-square)](./LICENSE)
[![baileys](https://img.shields.io/badge/works%20with-any%20Baileys-111111?style=flat-square)](#recommended-baileys)

[**Install**](#install) &nbsp;·&nbsp; [**Quick start**](#quick-start) &nbsp;·&nbsp; [**Buttons**](#buttons-and-lists) &nbsp;·&nbsp; [**Calls**](#calls) &nbsp;·&nbsp; [**Voice agent**](#voice-agent) &nbsp;·&nbsp; [**Commands**](#bot-command-menu) &nbsp;·&nbsp; [**Add to your bot**](#add-mooncore-to-your-bot)

</div>

<br>

Mooncore adds button and list messages, WhatsApp calling and an AI voice agent to the Baileys you already run. It never imports Baileys. It only reads a
few functions off the socket you give it, so `baileys`, `@whiskeysockets/baileys` and forks all work.

<img src="./assets/features.png" alt="Features" width="100%">

<br>

## Install

```bash
npm i github:rabbitxmd/mooncore
```

Node 20 or newer. The media packages (`@roamhq/wrtc`, `libmlow-wasm-fork`, `ffmpeg-static`) install with it.

## Quick start

```js
import makeWASocket from '@whiskeysockets/baileys'
import { attachKit, attachCalls } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })

// buttons and lists
attachKit(sock)
await sock.sendButtons(jid, { text: 'Choose one', buttons: [{ id: 'yes', text: 'Yes' }, { url: 'https://example.com', text: 'Site' }] })

// calls
const calls = await attachCalls(sock)
const callId = await calls.voip.startCall({ peerJid: '919812345678@s.whatsapp.net' })
await calls.voip.loadAudio(callId, './song.mp3')
calls.events.on('voip_call_incoming', (call) => calls.voip.acceptCall(call.callId))
```

After a reconnect creates a new socket, run `detach()` on the old results and attach again on the new socket.

## Buttons and lists

Button messages and lists for any Baileys socket, including plain `@whiskeysockets/baileys`. Mooncore builds the message, adds the `biz` node WhatsApp needs, and relays it with your socket's own `relayMessage`.

```js
import makeWASocket from '@whiskeysockets/baileys'
import { attachKit } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })
const kit = attachKit(sock)          // adds sock.sendButtons, sendQuickReplies, sendList
```

Call `attachKit` once per socket. After a reconnect with a new socket, call `kit.detach()` on the old one and
`attachKit` on the new one. A name your socket already has is left alone, pass `{ override: true }` to replace it.

### Send buttons

```js
await sock.sendButtons(jid, {
  text: 'Choose one',
  footer: 'Mooncore',
  title: 'Menu',                                  // optional bold header line
  buttons: [
    { id: 'yes', text: 'Yes' },                   // quick reply
    { id: 'no', text: 'No' }
  ]
})
```

| Button | Result |
| :-- | :-- |
| `{ id, text }` or `'Text'` | quick reply, the tap comes back with `id` |
| `{ url, text }` | opens a link |
| `{ copy, text }` | copies a code |
| `{ call, text }` | calls a number |
| `{ sections, text }` | opens a list |
| `{ name, params }` | any other native flow |

Short form for quick replies: `sock.sendQuickReplies(jid, 'Pick one', ['Yes', 'No'])`.

Other options: `subtitle`, `mentions`, `quoted` (a message to reply to), and
`offer: { text, url, code, expiresAt }` for the "limited time offer" strip.

#### Rules the client enforces

- At most 10 buttons when the first one is a quick reply, otherwise at most 3.
- Quick replies cannot be mixed with other button types in one message.
- Link, copy and call buttons draw everywhere. Some other flows only show on Android.

A message that breaks a rule shows as "this message is not supported". Mooncore still sends it, but logs the
problem if you pass `logger` to `attachKit`. `checkButtons(buttons)` returns the same list without sending.

### Send a list

```js
await sock.sendList(jid, {
  text: 'Pick a plan',
  button: 'Open menu',
  sections: [
    { title: 'Plans', rows: [
      { id: 'basic', title: 'Basic', description: 'Free' },
      { id: 'pro', title: 'Pro', description: '5 USD' }
    ] }
  ]
})
```

Rows can also be plain strings. Every section needs at least one row.

### Read the reply

```js
import { getButtonReply } from 'mooncore'

sock.ev.on('messages.upsert', ({ messages }) => {
  const reply = getButtonReply(messages[0])      // { id, text, type } or null
  if (reply?.id === 'yes') { /* ... */ }
})
```

`type` is `quick_reply`, `list` or the flow name. It also reads the older reply shapes (buttons, list, template).

### Build without sending

`buildButtons(options)` and `buildList(options)` return `{ message, problems }` if you want to relay it
yourself. `getBizNode(message)` returns the `biz` node for it.

### Not included yet

Image, video or document headers (they need media upload), carousels, and the older `buttonsMessage` and
`listMessage` types, which current WhatsApp clients mostly ignore.

## Stickers

`attachStickers(sock)` adds `sendSticker` and `sendSoundSticker` to the socket. Stickers are made from an
image, GIF, video or SVG, with the pack name, author, emojis and a 1 MB size limit embedded.

```js
import { attachStickers } from 'mooncore';

attachStickers(sock);
await sock.sendSticker(jid, './cat.mp4', { pack: 'My Pack', author: 'Me', type: 'crop' });
await sock.sendSoundSticker(jid, './dance.gif', { audio: './bruh.mp3', pack: 'My Pack' });
```

- `makeSticker(input, options)` returns `{ sticker, isAnimated, width, height }` if you want to send it yourself.
- Types: `default`, `crop`, `full` (uses `background`), `circle`, `rounded`.
- Needs `sharp` for images, and ffmpeg for videos (`FFMPEG_PATH`, or `setFfmpegPath()`).
- Sound stickers need a Baileys build that supports `audioSticker`.

## Calls

Voice, video and group calls for any Baileys socket.

### Setup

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

### Place a call

```js
const callId = await calls.voip.startCall({ peerJid: '919812345678@s.whatsapp.net' })

calls.events.on('voip_call_state', (call) => console.log(call.callId, call.stateData.state))
await calls.voip.endCall(callId)
```

Options: `isVideo`, `audioFile`, `peerDevices`. One call can be live at a time by default; raise
`maxConcurrentCalls` for more.

### Incoming calls

```js
calls.events.on('voip_call_incoming', async (call) => {
  await calls.voip.acceptCall(call.callId)
  // or: await calls.voip.rejectCall(call.callId, EndCallReason.Declined)
})
```

`call.isGroupCall`, `call.groupJid`, `call.mediaType`, `call.canAccept` and `call.canReject` describe the
offer. `calls.voip.getCalls()` lists tracked calls; `getCall(callId)` returns one or `null`.

### Audio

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

### Call info and participants

`calls.voip.getCalls()` lists tracked calls, `calls.voip.getCall(callId)` returns one or `null`.
Every call object has:

| Field | Meaning |
| :-- | :-- |
| `callId`, `peerJid`, `callCreator`, `callerPn` | Call id and who is on the other side |
| `direction` | `incoming` or `outgoing` |
| `mediaType` | `audio` or `video` |
| `isGroupCall`, `groupJid`, `joinable` | Group call details |
| `isRinging`, `isActive`, `isEnded` | Quick state checks |
| `createdAt` | When the call was tracked |
| `stateData.state` | `initiating`, `ringing`, `incoming_ringing`, `connecting`, `active`, `on_hold`, `ended` |
| `stateData.connectedAt`, `endedAt`, `durationSecs`, `endReason` | Timing and how it ended |
| `stateData.audioMuted`, `peerAudioMuted`, `videoOff`, `handRaised`, `screenSharing` | Current controls |
| `raisedHands` | Devices with a hand up |
| `groupComposition.participants` | Group roster: `jid`, `devices`, `state` |
| `participantMedia` | Per device: `audioMuted`, `video`, `screenShare`, `receiving` |

**How many are in the call** (group calls; a 1:1 call has no roster):

```js
const call = calls.voip.getCall(callId)
const roster = call?.groupComposition?.participants ?? []
const connected = roster.filter((p) => p.state === 'connected')   // includes you, if listed
console.log(connected.length, connected.map((p) => p.jid))
```

The roster also lists people who are not connected, such as `invited`, `rejected` or `timedout`,
so filter by `state` before counting.

### Group calls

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

### In-call controls

#### React

An emoji reaction on a live call. Needs the call to be active.

```js
calls.voip.sendReaction(callId, '❤️')      // true if it went out, false if the call is not active yet

calls.events.on('voip_call_reaction', ({ call, reaction, participantJid }) => {
  console.log(participantJid, 'reacted', reaction.reaction)   // the glyph itself
})
```

Reactions are momentary: nothing is stored on the call, so a missed event cannot be read back.

#### Raise hand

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

#### Mute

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

### Video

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

### Screen share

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

### API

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

### Events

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

### Options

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

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Rings, but no audio | `npm ls @roamhq/wrtc libmlow-wasm-fork`. A missing package is reported on `voip_call_error`. |
| `ffmpeg not found` | Install `ffmpeg`, or confirm `ffmpeg-static` installed. Only audio files need it. |
| Group call rings nobody | Participants must be LIDs, and you leave yourself out. |
| Second call refused | One call at a time by default. End the other or raise `maxConcurrentCalls`. |
| No picture | Video needs H.264 frames fed with `feedLiveVideo`. |

---

Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.

### Common tasks

| Task | Call |
| :-- | :-- |
| Place a voice call | `calls.voip.startCall({ peerJid })` |
| Place a video call | `calls.voip.startCall({ peerJid, isVideo: true })` |
| Ring a group | `calls.voip.startCall({ groupJid, participants })` |
| Answer or reject | `acceptCall(id)` · `rejectCall(id)` |
| Play audio | `loadAudio(id, file)` · `feedLiveAudio(id, pcm)` |
| React, raise hand, mute | `sendReaction` · `setHandRaised` · `setMute` |
| Join or leave a group call | `joinCall(id)` · `leaveCall(id)` |
| Share a screen | `setScreenShare(id, true)` + `feedLiveVideo` |

Every method and event is in the [Calls](#calls).

## Call links, invites and ring (`mooncore/voip`)

You normally do not need this: `calls.voip` already covers links, invite and ring (see
[Everything in one place](#everything-in-one-place)). This is the lower level API, based on `baileys-voip` (MIT, see [NOTICE](./src/voip/NOTICE.md)). It adds call links,
inviting and ringing people, and waiting-room controls. It needs `node-datachannel` for the media relay.

```bash
npm i node-datachannel
```

```js
import { createCallManager } from 'mooncore/voip'

const manager = createCallManager(sock)

const call = await manager.place(jid)                  // { video: true } for video
await manager.placeGroupCall(groupJid)                 // rings every member

const link = await manager.createCallLink('audio')     // or 'video'
await manager.previewCallLink(url)                     // look without joining
await manager.joinCallLink(url)

await call.invite(otherJid)                            // add someone to the call
await call.ring(otherJid)                              // ring them again
await call.raiseHand()
call.react('🔥')
await call.hangup()

manager.on('incoming', (incoming) => incoming.accept())  // or incoming.reject()
```

### Call info, status and participants

`manager.active` holds calls in progress and `manager.ringing` holds calls ringing on this device
(both are maps by call id). `manager.get(callId)` returns one call.

| On a call | Meaning |
| :-- | :-- |
| `id`, `peer`, `creator`, `direction` | Who and which way |
| `kind`, `isGroup` | `direct` or `group` |
| `status` | `offering`, `ringing`, `waiting`, `connecting`, `active`, `ended` |
| `state.endReason` | Set when ended: `by` is `local`, `peer`, `media` or `connection` |
| `muted`, `videoEnabled`, `videoStates` | Current media |
| `participants` | Connected members of a group call, you included. Empty on a 1:1 call |
| `groupState` | Full roster, waiting room, raised hands, screen shares |
| `waitingRoom` | Waiting room of a call link |
| `stats()` | Media counters |

```js
console.log(call.participants.length, call.participants.map((p) => p.jid))
const everyone = call.groupState?.snapshot?.participants ?? []   // also invited, ringing, ...

call.on('participantJoin', (p) => console.log('joined', p.jid))
call.on('participantLeave', (p) => console.log('left', p.jid))
call.on('stateChange', (before, after) => console.log(before.status, '->', after.status))
```

An incoming call has `id`, `from`, `caller`, `callerPn`, `name`, `isVideo`, `isGroup`, `groupJid`
and `participants`.

### More controls

| Call method | What it does |
| :-- | :-- |
| `setMuted(true)` | Mute yourself |
| `startVideo()` / `stopVideo()` / `resumeVideo()` | Your camera |
| `acceptVideo()` | Accept a video upgrade request |
| `startScreenShare()` / `stopScreenShare()` | Mark your video as a screen share |
| `setApprovalRequired(true)` | Call link: turn on the waiting room |
| `admit(jid)` / `deny(jid)` | Call link: let someone in or turn them away |

### Events

| On | Events |
| :-- | :-- |
| `manager` | `incoming`, `missed`, `endedElsewhere`, `groupCallNotice`, `error` |
| `call` | `stateChange`, `rosterUpdate`, `participantJoin`, `participantLeave`, `handRaised`, `reaction`, `screenShare`, `waitingRoom`, `videoUpgradeRequest`, `peerVideo`, `error` |

### Stay connected across reconnects

`createCalls()` gives one handle that outlives the socket. Set up your listeners and the voice agent once,
then call `calls.use(sock)` right after every `makeWASocket`. Calls attach when the connection opens and
detach when it closes. Live calls end with the socket and are reported on `voip_call_ended`.

```js
import { createCalls, attachVoiceAgent } from 'mooncore'

const calls = createCalls()                  // takes the attachCalls options
calls.events.on('voip_call_incoming', (call) => console.log('incoming', call.callId))
await attachVoiceAgent(calls, { apiKey: process.env.GEMINI_API_KEY })

function start() {
  const sock = makeWASocket({ /* your auth and options */ })
  calls.use(sock)
  // call start() again from your own reconnect logic
}
```

`calls.connected` says whether calls are ready, and `ready` fires on `calls.events` each time they are.
`calls.voip` methods throw while disconnected.

### Everything in one place

Call links, invite and ring are on the same `calls.voip` as everything else. You do not pick anything.

```js
const calls = createCalls()                                   // or await attachCalls(sock)

await calls.voip.startCall({ peerJid: jid })                  // normal call
const link = await calls.voip.createCallLink('audio')
await calls.voip.joinCallLink(link.url)

const id = await calls.voip.startCall({ peerJid: jid, invitable: true })
await calls.voip.invite(id, otherJid)                         // add someone
await calls.voip.ring(id, otherJid)                           // ring them again
```

- Links, invite and ring need `node-datachannel`, and `baileys` importable under that name.
- `invite`, `ring`, `admit` and `deny` work on calls from `joinCallLink` or `startCall({ invitable: true })`,
  not on incoming or normal calls.
- On those calls `joinCall`, participant mute requests and `feedLiveVideo` are not available.
- They play audio with ffmpeg on PATH, or at `FFMPEG_PATH`.

## Bot command menu

Commands of the **Farina XMD** bot, which is built with Mooncore. The command handlers are part of the bot,
not of this package.

### 📞 Call and media

| Command | What it does |
| :-- | :-- |
| `!call number, song` | Voice call with a song |
| `!vcall number, song` | Video call with a song video |
| `!cplay song` | Play a song in the call |
| `!cvideo name/link` | Play a video in the call |
| `!cq song / list / clear` | Song queue |
| `!cskip` | Next queued song |
| `!cstop` | Stop playback |
| `!cmute / !cunmute` | Mute or unmute the bot |

### 👥 Group call

| Command | What it does |
| :-- | :-- |
| `!groupcall [video]` | Start a group call |
| `!vc call` | Group video call |
| `!vcon / !vcoff` | Accept calls from this group only |
| `!autovc on/off` | Auto join group calls |
| `!cwho` | Who is in the call |
| `!callinvite number` | Invite to the call |
| `!hand up/down` | Raise or lower hand |
| `!cleave` | Leave the call |

### 🔔 Ring

| Command | What it does |
| :-- | :-- |
| `!ring number` | Ring once |
| `!ringtry number` | Ring up to 5 times |
| `!ringall` | Ring group members once |
| `!ringstop` | Stop ringing |

### 🔗 Link and join

| Command | What it does |
| :-- | :-- |
| `!createclink audio/video` | Create a call link |
| `!linkinfo link` | Preview a call link |
| `!joincall link` | Join with a link |
| `!calls` | Show call IDs |
| `!joinid ID` | Join a ringing call |
| `!creject ID` | Decline a call |

### ✨ Reaction

| Command | What it does |
| :-- | :-- |
| `!callreact 🔥` | React once in the call |
| `!callreact loop 🔥😘🌻` | React in a loop |
| `!callreact off` | Stop the loop |

### 🛡️ Privacy

| Command | What it does |
| :-- | :-- |
| `!anticall on/off` | Reject direct calls |
| `!missed` | Missed call list |
| `!record on/off/status` | Record with consent |
| `!record consent` | Give your consent |

## Voice agent

Let your bot answer WhatsApp calls and talk with the caller through an AI voice service. The default
provider is the Gemini Live API.

```js
import { attachCalls, attachVoiceAgent } from 'mooncore';

const calls = await attachCalls(sock);
const agent = await attachVoiceAgent(calls, {
    apiKey: process.env.GEMINI_API_KEY,
    instruction: 'You answer for Rabbit, who cannot pick up. Be brief, take a message.',
    onMessage: ({ callerName, message }) => console.log('message:', callerName, message),
    onEnd: ({ transcript, reason }) => console.log('call over:', reason, transcript)
});

// later: agent.stop();
```

### What it does

1. Answers a private voice call (change this with `shouldAnswer(call)`).
2. When the call is live, opens a voice session and asks the assistant to greet the caller.
3. Streams the caller's voice to the service and plays the assistant's voice into the call.
   If the caller talks over the assistant, what is still queued is dropped.
4. Built-in tools: `save_message` (the caller leaves a message, delivered to `onMessage`) and
   `end_call` (the assistant hangs up after saying goodbye). Add your own with `tools` + `onTool`.
5. Hangs up after `maxCallMs` (default 5 minutes) or `silenceMs` without speech (default 45 s).

### Options

| option | meaning |
| --- | --- |
| `apiKey` | Gemini API key |
| `model` | Live model id (default `gemini-3.8-live`) |
| `voice` | prebuilt voice name (default `Kore`) |
| `instruction` | the assistant's role and style |
| `greet` | what the assistant is asked to do first |
| `shouldAnswer(call)` | return `false` to leave a call alone |
| `tools`, `onTool(name, args, call)` | your own function tools |
| `onMessage`, `onEnd` | results |
| `connect` | replace the voice service with your own provider |

### Notes

- Audio is 16 kHz in the call, 24 kHz from the service; Mooncore converts between them.
- Calls need the optional audio packages from [Calls guide](#calls).
- Model ids and limits belong to the service and may change; set `model` if yours differs.
- This is new: try it on a test number first.

## Add Mooncore to your bot

Three steps. They are the same for any Baileys bot.

### 1. Install

```bash
npm i github:rabbitxmd/baileys      # recommended Baileys
npm i github:rabbitxmd/mooncore
```

### 2. Attach once per socket

Put it where your bot learns the connection is open, and undo it when the socket closes:

```js
import { attachCalls } from 'mooncore';

let calls;
sock.ev.on('connection.update', async ({ connection }) => {
    if (connection === 'open') calls = await attachCalls(sock);
    if (connection === 'close') calls?.detach();
});
```

### 3. Use it

```js
// from a command
const callId = await calls.voip.startCall({ peerJid: jid });
await calls.voip.loadAudio(callId, './song.mp3');

// answer with an AI assistant
import { attachVoiceAgent } from 'mooncore';
const agent = await attachVoiceAgent(calls, { apiKey: process.env.GEMINI_API_KEY });
```

Stop the assistant with `agent.stop()` (also do this when the socket closes).

### If something is missing

`attachCalls` throws a message that names what your Baileys lacks. Fix it with `adapters`
(see the README, Compatibility) or switch to RabbitXMD Baileys.

### Updating

```bash
npm i github:rabbitxmd/mooncore
```

Your calling code stays the same; updates to calls and the voice agent arrive through this one package.

## Recommended Baileys

Mooncore runs on any Baileys. It is built and tuned for
**[RabbitXMD Baileys](https://github.com/rabbitxmd/baileys)**, from the same maintainer.

| | RabbitXMD Baileys | Mooncore |
| :-- | :-- | :-- |
| Role | The WhatsApp socket and protocol layer | Calls and voice agent on top of any socket |
| Install | `npm i github:rabbitxmd/baileys` | `npm i github:rabbitxmd/mooncore` |
| Works alone | Yes | Needs a Baileys socket |

RabbitXMD Baileys keeps the `@whiskeysockets/baileys` import name so existing bots need no edits. Install it
from the repository URL above, not from the npm registry.

## How it works

1. `attachCalls(sock)` checks the socket and hooks the `CB:call` stanza.
2. Signalling, encryption keys and media run inside Mooncore, using your socket's own session and encryption functions.
3. You get `calls.voip` to control calls and `calls.events` to react to them.
4. `attachVoiceAgent(calls)` builds on those events to run a conversation.

## Compatibility

```js
import { checkSocket } from 'mooncore'

checkSocket(sock)   // { ok: true, missing: [], optionalMissing: [...] }
```

`attachCalls` runs this check itself and names any function your Baileys lacks. If a build names one
differently, supply your own:

```js
await attachCalls(sock, {
  adapters: { sendNode: (node) => sock.myOwnSend(node) }
  // also: assertSessions, getUSyncDevices, encryptMessage, decryptMessage
})
```

<details>
<summary>What Mooncore reads from the socket</summary>

<br>

`authState`, `ws` (`CB:call`), `sendNode`, `assertSessions`, `getUSyncDevices`,
`signalRepository.encryptMessage / decryptMessage`, and optionally `signalRepository.lidMapping`.

</details>

## FAQ

<details>
<summary><b>Do I have to use RabbitXMD Baileys?</b></summary>

<br>

No. Any Baileys with the functions listed above works. RabbitXMD Baileys is the recommended pairing.

</details>

<details>
<summary><b>Does it change my Baileys?</b></summary>

<br>

No. Mooncore adds listeners and reads functions from the socket. Remove `attachCalls` and nothing is left behind.

</details>

<details>
<summary><b>Does it slow down startup?</b></summary>

<br>

No. The call module loads the first time you call `attachCalls`.

</details>

<details>
<summary><b>Which AI service does the voice agent use?</b></summary>

<br>

Gemini Live by default. Pass your own `connect` function to use another provider. See the [Voice agent](#voice-agent).

</details>

## Status

Version 0.2. Socket checks, call signalling and the voice agent are covered by automated tests. Calls and the
voice agent run on live WhatsApp audio, so try them on your own numbers first.

## License

MIT. See [LICENSE](./LICENSE). The call module includes third-party MIT code, see [LICENSE.calls](./LICENSE.calls).

<br>

<div align="center">

**Dream · Create · Explore**

Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.

</div>
