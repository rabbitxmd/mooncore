# Add Mooncore to your bot

Three steps. They are the same for any Baileys bot.

## 1. Install

```bash
npm i github:rabbitxmd/baileys      # recommended Baileys
npm i github:rabbitxmd/mooncore
```

## 2. Attach once per socket

Put it where your bot learns the connection is open, and undo it when the socket closes:

```js
import { attachCalls } from 'mooncore';

let calls;
sock.ev.on('connection.update', async ({ connection }) => {
    if (connection === 'open') calls = await attachCalls(sock);
    if (connection === 'close') calls?.detach();
});
```

## 3. Use it

```js
// from a command
const callId = await calls.voip.startCall({ peerJid: jid });
await calls.voip.loadAudio(callId, './song.mp3');

// answer with an AI assistant
import { attachVoiceAgent } from 'mooncore';
const agent = await attachVoiceAgent(calls, { apiKey: process.env.GEMINI_API_KEY });
```

Stop the assistant with `agent.stop()` (also do this when the socket closes).

## If something is missing

`attachCalls` throws a message that names what your Baileys lacks. Fix it with `adapters`
(see the README, Compatibility) or switch to RabbitXMD Baileys.

## Updating

```bash
npm i github:rabbitxmd/mooncore
```

Your calling code stays the same; updates to calls and the voice agent arrive through this one package.
