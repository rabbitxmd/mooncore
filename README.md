<div align="center">

<img src="./assets/banner.png" alt="Mooncore — calls and AI voice agents for Baileys" width="100%">

<br><br>

[![version](https://img.shields.io/badge/version-0.3.0-7C5CFC?style=for-the-badge)](./package.json)
[![node](https://img.shields.io/badge/Node.js-%E2%89%A5%2020-242938?style=for-the-badge&logo=nodedotjs)](#requirements)
[![license](https://img.shields.io/badge/license-MIT-242938?style=for-the-badge)](./LICENSE)

### Build richer WhatsApp bots on the Baileys socket you already use.

Calls, interactive messages, stickers, and AI voice agents — in one focused toolkit.

[Get started](#get-started) · [Explore features](#features) · [Examples](#examples) · [Compatibility](#compatibility)

</div>

<br>

<div align="center">
<img src="./assets/features.png" alt="Mooncore features" width="100%">
</div>

## Why Mooncore

Mooncore adds useful capabilities to your Baileys socket without replacing it. Attach only the features
you need, use the socket and authentication you already have, and detach cleanly when the connection closes.

| Interactive messages | WhatsApp calls | AI voice agent | Stickers |
| :-- | :-- | :-- | :-- |
| Buttons, quick replies, lists | Voice, video, group calls, links | Gemini Live by default | Static, animated, sound |

## Get started

### Requirements

- Node.js 20 or newer
- An existing Baileys socket (any compatible build)

```bash
npm install github:rabbitxmd/mooncore
```

Call media uses optional packages such as `@roamhq/wrtc`, `libmlow-wasm-fork`,
`ffmpeg-static`, and `node-datachannel`. They are installed with Mooncore when supported by your
platform. See [Troubleshooting](#troubleshooting) if call media cannot initialize.

### Quick start

```js
import { attachKit, attachCalls } from 'mooncore'

// `sock` is your connected Baileys socket.
const kit = attachKit(sock)
const calls = await attachCalls(sock)

await sock.sendQuickReplies(jid, 'What can I help with?', ['Support', 'Pricing'])

const callId = await calls.voip.startCall({
  peerJid: '919812345678@s.whatsapp.net'
})

calls.events.on('voip_call_incoming', async (call) => {
  await calls.voip.acceptCall(call.callId)
})
```

Attach once for each socket. On reconnect, detach the old integrations and attach them to the new socket:

```js
kit.detach()
calls.voip.dispose()
calls.detach()
```

## Features

### Buttons and lists

`attachKit(sock)` adds `sendButtons`, `sendQuickReplies`, and `sendList` to the socket.

```js
await sock.sendButtons(jid, {
  text: 'Choose an option',
  footer: 'Mooncore',
  buttons: [
    { id: 'help', text: 'Get help' },
    { url: 'https://example.com', text: 'Visit our site' }
  ]
})

await sock.sendList(jid, {
  text: 'Choose a plan',
  button: 'View plans',
  sections: [{
    title: 'Plans',
    rows: [
      { id: 'basic', title: 'Basic', description: 'For getting started' },
      { id: 'pro', title: 'Pro', description: 'For growing teams' }
    ]
  }]
})
```

Read a user's selection with `getButtonReply(message)`. Buttons support quick replies, links, copy,
call, lists, and native flows. WhatsApp limits and platform support vary by button type.

### Voice, video, and group calls

`attachCalls(sock)` returns `{ voip, events, detach }`. The `voip` manager starts and controls calls;
`events` is an `EventEmitter` for call state and media events.

```js
import { attachCalls, loadCalls } from 'mooncore'

const calls = await attachCalls(sock)
const { EndCallReason } = await loadCalls()

calls.events.on('voip_call_incoming', async (call) => {
  await calls.voip.acceptCall(call.callId)
})

const callId = await calls.voip.startCall({
  peerJid: '919812345678@s.whatsapp.net'
})

await calls.voip.loadAudio(callId, './hello.mp3')
await calls.voip.endCall(callId)
```

| Need | Main methods |
| :-- | :-- |
| Start or answer | `startCall`, `acceptCall`, `rejectCall` |
| Hang up or join | `endCall`, `leaveCall`, `joinCall` |
| Audio | `loadAudio`, `setExternalAudioMode`, `feedLiveAudio` |
| Call controls | `setMute`, `sendReaction`, `setHandRaised` |
| Video | `requestVideoUpgrade`, `setVideoEnabled`, `feedLiveVideo` |
| Inspect calls | `getCall`, `getCalls` |

For live audio, send 16 kHz mono `Float32Array` samples with `feedLiveAudio`. Live video uses H.264
Annex-B access units; Mooncore does not capture a camera or desktop for you. Group-call participants
must be LIDs. More examples: [`place-call.js`](./examples/place-call.js),
[`answer-calls.js`](./examples/answer-calls.js), and [`screen-share.js`](./examples/screen-share.js).

### Call links and invitations

Use `createCallManager(sock)` for a higher-level API covering call links, invitations, and ringing. It runs on
the same call engine as `attachCalls`, so use one of the two per socket:

```js
import { createCallManager } from 'mooncore'

const manager = await createCallManager(sock)
const call = await manager.place(jid)

const link = await manager.createCallLink('audio')
await manager.previewCallLink(link.url)
await manager.joinCallLink(link.url)

manager.on('incoming', (incoming) => incoming.accept())
```

The manager also supports group calls, call invites, reactions, and waiting rooms. A group call that drops
this side is joined again, also after the socket reconnects.

### Stickers

`attachStickers(sock)` adds `sendSticker` and `sendSoundSticker` to your socket:

```js
import { attachStickers } from 'mooncore'

const stickers = attachStickers(sock)
await sock.sendSticker(jid, './sticker.webp', {
  pack: 'My Pack',
  author: 'My Bot',
  type: 'crop'
})
```

Use `makeSticker(input, options)` to create a sticker without sending it. Image processing needs `sharp`;
video conversion needs ffmpeg. Sound stickers require a Baileys build that supports `audioSticker`.

### AI voice agent

`attachVoiceAgent(calls, options)` answers eligible private voice calls and speaks with the caller
through Gemini Live by default.

```js
import { attachCalls, attachVoiceAgent } from 'mooncore'

const calls = await attachCalls(sock)
const agent = await attachVoiceAgent(calls, {
  apiKey: process.env.GEMINI_API_KEY,
  instruction: 'You are a helpful assistant. Keep answers brief.',
  onMessage: ({ callerName, message }) => {
    console.log('Message from', callerName, message)
  }
})

// When your bot shuts down:
agent.stop()
```

Customize the model, voice, greeting, answer rules, and tools with `VoiceAgentOptions`. Provide a
custom `connect` function to use another voice service. See the complete
[`voice-agent.js` example](./examples/voice-agent.js).

## Compatibility

Mooncore works with Baileys builds that expose the socket methods needed by its call module. `attachCalls`
checks compatibility before attaching and reports missing methods.

```js
import { checkSocket } from 'mooncore'

const report = checkSocket(sock)
if (!report.ok) console.error('Missing socket methods:', report.missing)
```

If your Baileys build uses different method names, pass adapters to `attachCalls`:

```js
const calls = await attachCalls(sock, {
  adapters: {
    sendNode: (node) => sock.mySendNode(node)
  }
})
```

Mooncore is built and tested with [RabbitXMD Baileys](https://github.com/rabbitxmd/baileys), but it
does not require it.

## Examples

| Example | What it shows |
| :-- | :-- |
| [`place-call.js`](./examples/place-call.js) | Starting a call and sending audio |
| [`answer-calls.js`](./examples/answer-calls.js) | Handling incoming calls |
| [`screen-share.js`](./examples/screen-share.js) | Sending video during a call |
| [`voice-agent.js`](./examples/voice-agent.js) | Connecting an AI voice agent |

## Troubleshooting

| Symptom | Check |
| :-- | :-- |
| Call media does not initialize | Confirm optional media packages installed for your platform; listen for `voip_call_error`. |
| `ffmpeg` is not found | Install ffmpeg or verify `ffmpeg-static`; file-based audio and video conversion need it. |
| Group call does not ring participants | Provide participant LIDs and exclude your own account. |
| Video does not appear | Feed H.264 Annex-B frames with `feedLiveVideo`; Mooncore does not capture video. |

## License

Mooncore is MIT licensed. See [LICENSE](./LICENSE). The call module includes third-party MIT code;
see [LICENSE.calls](./LICENSE.calls).

<div align="center">

<br>

**Dream · Create · Explore**

Made by Rabbit Xmd · Mr Rabbit

</div>
