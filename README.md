<div align="center">

<img src="./assets/logo.png" alt="Mooncore — Powered by RabbitXMD" width="360">

**Calls for any Baileys socket.**

WhatsApp calls, done right: voice, video, group, live audio and screen share.

[Install](#install) · [Quick start](#quick-start) · [Features](#features) · [Usage](#what-you-can-do) · [Recommended Baileys](#recommended-baileys) · [Compatibility](#compatibility) · [Calls guide](./CALLS.md) · [FAQ](#faq)

</div>

> **Made by Rabbit Xmd · Mr Rabbit.** Don't claim this code.

---

Mooncore adds WhatsApp calling to the Baileys you already run. It never imports
Baileys. It only reads a few functions off the socket you hand it, so `baileys`, `@whiskeysockets/baileys`
and forks all work.

## Features

| | |
| --- | --- |
| 📞 **Calls** | Voice, video and group calls. Place, answer, reject, join and leave. |
| 🎵 **Live audio** | Play files or stream PCM into a call, and hear the other side. |
| 🎥 **Video & screen share** | Camera and screen share as H.264 frames. |
| 🙋 **In-call controls** | Reactions, raise hand, mute, participant list. |
| 🧩 **Drop-in** | One call: `attachCalls(sock)`. Loads only when used. |
| 🛡️ **Safe by design** | Checks your socket first and names exactly what is missing. |
| 🔌 **Adapters** | Plug in your own functions when a Baileys build names them differently. |
| 📦 **Zero setup** | Media packages install with it. No extra steps. |

## What you can do

| Task | Call |
| --- | --- |
| Place a call | `calls.voip.startCall({ peerJid })` |
| Place a video call | `calls.voip.startCall({ peerJid, isVideo: true })` |
| Ring a group | `calls.voip.startCall({ groupJid, participants })` |
| Answer or reject | `acceptCall(id)` · `rejectCall(id)` |
| Play audio | `loadAudio(id, file)` · `feedLiveAudio(id, pcm)` |
| React, hand, mute | `sendReaction` · `setHandRaised` · `setMute` |
| Join or leave a group call | `joinCall(id)` · `leaveCall(id)` |
| Share a screen | `setScreenShare(id, true)` + `feedLiveVideo` |

Every method and event is listed in the [Calls guide](./CALLS.md).

## How it works

1. `attachCalls(sock)` checks the socket and hooks the `CB:call` stanza.
2. Call signalling, encryption keys and media are handled inside Mooncore, using your socket's own
   session and encryption functions.
3. You get `calls.voip` to control calls and `calls.events` to react to them.

## Recommended Baileys

Mooncore runs on any Baileys, but it is built and tuned for
**[RabbitXMD Baileys](https://github.com/rabbitxmd/baileys)**, the Baileys distribution from the same
maintainer. Use the two together for the smoothest setup.

| | RabbitXMD Baileys | Mooncore |
| --- | --- | --- |
| Role | The WhatsApp socket and protocol layer | Calling on top of any socket |
| Install | `npm i github:rabbitxmd/baileys` | `npm i github:rabbitxmd/mooncore` |
| Works alone | Yes | Needs a Baileys socket |

```bash
npm i github:rabbitxmd/baileys
npm i github:rabbitxmd/mooncore
```

```js
import makeWASocket from '@whiskeysockets/baileys'   // resolves to RabbitXMD Baileys when installed from the repo above
import { attachCalls } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })
const calls = await attachCalls(sock)
```

> `@whiskeysockets/baileys` is the import name RabbitXMD Baileys keeps so existing bots work without
> edits. Install it from the repository URL above, not from the npm registry.

## Install

```bash
npm i github:rabbitxmd/mooncore
```

Node 20 or newer. The media packages (`@roamhq/wrtc`, `libmlow-wasm-fork`, `ffmpeg-static`) install
with it.

## Quick start

```js
import makeWASocket from 'baileys'            // or '@whiskeysockets/baileys', or your fork
import { attachCalls } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })
const calls = await attachCalls(sock)

// place a call and play a file
const callId = await calls.voip.startCall({ peerJid: '919812345678@s.whatsapp.net' })
await calls.voip.loadAudio(callId, './song.mp3')

// answer incoming calls
calls.events.on('voip_call_incoming', (call) => calls.voip.acceptCall(call.callId))
```

After a reconnect creates a new socket, call `calls.detach()` on the old result and `attachCalls` on the
new socket. More in the [Calls guide](./CALLS.md) and in [`examples/`](./examples).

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

Read from the socket: `authState`, `ws` (`CB:call`), `sendNode`, `assertSessions`, `getUSyncDevices`,
`signalRepository.encryptMessage / decryptMessage`, and optionally `signalRepository.lidMapping`.

## FAQ

**Do I have to use RabbitXMD Baileys?**
No. Any Baileys with the functions listed under [Compatibility](#compatibility) works. RabbitXMD Baileys is
the recommended pairing.

**Does it change my Baileys?**
No. Mooncore only adds listeners and reads functions from the socket. Remove `attachCalls` and nothing
is left behind.

**Does it slow down startup?**
No. The call module loads the first time you call `attachCalls`.

**What happens after a reconnect?**
Call `detach()` on the old result and `attachCalls` on the new socket.

## Status

Early release. The socket layer is covered by automated tests. Try calls between two of your own numbers
before using them in production.

## License

MIT. See [LICENSE](./LICENSE). The call module includes third-party MIT code; see
[LICENSE.calls](./LICENSE.calls).

<div align="center">

Dream · Create · Explore

Made by Rabbit Xmd · Mr Rabbit

</div>

## Voice Agent

Answer calls with an AI assistant that talks to the caller, takes messages and reports back. See [AGENT.md](AGENT.md).
