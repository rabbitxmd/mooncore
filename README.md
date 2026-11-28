<div align="center">

# 🌙 Mooncore

**Extra power for any Baileys socket.**

Calls today. More modules on the way.

[Install](#install) · [Quick start](#quick-start) · [Features](#features) · [Compatibility](#compatibility) · [Calls guide](./CALLS.md)

</div>

> **Made by Rabbit Xmd · Mr Rabbit.** Don't claim this code.

---

Mooncore works beside the Baileys you already run and adds what plain Baileys cannot do. It never imports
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

## Status

Mooncore is in early release. The socket layer is covered by automated tests; calls should be tried
between two of your own numbers before production use.

## License

MIT. See [LICENSE](./LICENSE). The call module includes third-party MIT code; see
[LICENSE.calls](./LICENSE.calls).

<div align="center">

Made by Rabbit Xmd · Mr Rabbit

</div>
