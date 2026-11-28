<h1 align="center">🌙 Mooncore</h1>

<p align="center">
Extra features for <b>any Baileys</b> socket. Calls first, more coming.
</p>

> **Made by Rabbit Xmd · Mr Rabbit.** Don't claim this code. Do not remove this credit.

Mooncore sits next to the Baileys you already use and adds things plain Baileys can't do on its own. It
never imports Baileys. It reads a few functions off the `sock` you give it, so `baileys`,
`@whiskeysockets/baileys` and forks all work.

> **Status: early.** The socket side is covered by offline tests. Calls have **not** yet been run against
> a live WhatsApp call, so try it between two of your own numbers first.

## What is inside

| Feature | State | Guide |
| --- | --- | --- |
| 📞 Calls: voice, video, group, audio, react, hand, mute, screen share | available | [CALLS.md](./CALLS.md) |
| More modules | coming | |

## Install

```bash
npm i github:rabbitxmd/mooncore
```

Node 20 or newer. The media packages (`@roamhq/wrtc`, `libmlow-wasm-fork`, `ffmpeg-static`) are optional
dependencies and come with it. You do not install them yourself.

## Quick start

```js
import makeWASocket from 'baileys'            // or '@whiskeysockets/baileys', or your fork
import { attachCalls } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })

const calls = await attachCalls(sock)

// call someone
const callId = await calls.voip.startCall({ peerJid: '919812345678@s.whatsapp.net' })
await calls.voip.loadAudio(callId, './song.mp3')

calls.events.on('voip_call_outbound_audio_finished', (call) => calls.voip.endCall(call.callId))

// answer calls that come in
calls.events.on('voip_call_incoming', (call) => calls.voip.acceptCall(call.callId))
```

After a reconnect creates a new socket, call `calls.detach()` on the old one and `attachCalls` on the new.

## Will it work on my Baileys?

```js
import { checkSocket } from 'mooncore'
console.log(checkSocket(sock))   // { ok, missing, optionalMissing }
```

`attachCalls` checks this itself and tells you exactly which function is missing. If your build names
something differently you can plug in your own with the `adapters` option. Details in
[CALLS.md](./CALLS.md#check-your-baileys-first).

## Known limits

- Not yet verified on a real WhatsApp call: audio, video, group calls and every in-call feature.
- Joining a group voice chat is uncertain. A group call can be joined only after it was declined, rung out
  or left; a call that is still ringing must be accepted instead.
- `attachCalls` and Baileys both answer `<call>` stanzas. Not known to hurt, but unconfirmed.

## Tests

```bash
npm test
```

## Credits

Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.

The call module contains third-party code under the MIT licence; its notice is in
[LICENSE.calls](./LICENSE.calls). Mooncore is MIT ([LICENSE](./LICENSE)).
