<div align="center">

<img src="./assets/banner.png" alt="Mooncore. Calls and AI voice agents for any Baileys socket." width="100%">

<br>

[![version](https://img.shields.io/badge/version-0.3.0-111111?style=flat-square)](./package.json)
[![node](https://img.shields.io/badge/node-%E2%89%A5%2020-111111?style=flat-square)](#install)
[![license](https://img.shields.io/badge/license-MIT-111111?style=flat-square)](./LICENSE)
[![baileys](https://img.shields.io/badge/works%20with-any%20Baileys-111111?style=flat-square)](#recommended-baileys)

[**Install**](#install) &nbsp;·&nbsp; [**Quick start**](#quick-start) &nbsp;·&nbsp; [**Voice agent**](./docs/AGENT.md) &nbsp;·&nbsp; [**Calls guide**](./docs/CALLS.md) &nbsp;·&nbsp; [**Buttons**](./docs/BUTTONS.md) &nbsp;·&nbsp; [**Add to your bot**](./docs/BOT.md)

</div>

<br>

Mooncore adds WhatsApp calling, an AI voice agent, and button and list messages to the Baileys you already run. It never imports Baileys. It only reads a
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
import { attachCalls } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })
const calls = await attachCalls(sock)

// place a call and play a file
const callId = await calls.voip.startCall({ peerJid: '919812345678@s.whatsapp.net' })
await calls.voip.loadAudio(callId, './song.mp3')

// answer incoming calls
calls.events.on('voip_call_incoming', (call) => calls.voip.acceptCall(call.callId))
```

After a reconnect creates a new socket, run `calls.detach()` on the old result and `attachCalls` on the new socket.

## Voice agent

An assistant that answers calls and talks with the caller.

```js
import { attachCalls, attachVoiceAgent } from 'mooncore'

const calls = await attachCalls(sock)
await attachVoiceAgent(calls, {
  apiKey: process.env.GEMINI_API_KEY,
  instruction: 'You answer for Rabbit. Be brief and take a message.',
  onMessage: ({ callerName, message }) => console.log(callerName, message)
})
```

It greets the caller, talks in real time, saves messages and hangs up when the conversation ends.
Options and tools are in the [Voice agent guide](./docs/AGENT.md).

## Buttons and lists

Works on plain Baileys too. Mooncore adds the `biz` node WhatsApp needs, which stock Baileys leaves out.

```js
import { attachKit } from 'mooncore'

attachKit(sock)
await sock.sendButtons(jid, { text: 'Choose one', buttons: [{ id: 'yes', text: 'Yes' }, { url: 'https://example.com', text: 'Site' }] })
await sock.sendList(jid, { text: 'Menu', button: 'Open', sections: [{ title: 'Plans', rows: ['Basic', 'Pro'] }] })
```

Details, reply reading and the client rules are in the [Buttons guide](./docs/BUTTONS.md).

## Common tasks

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

Every method and event is in the [Calls guide](./docs/CALLS.md).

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

Gemini Live by default. Pass your own `connect` function to use another provider. See the [Voice agent guide](./docs/AGENT.md).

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
