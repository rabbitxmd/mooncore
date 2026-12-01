# Voice Agent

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

## What it does

1. Answers a private voice call (change this with `shouldAnswer(call)`).
2. When the call is live, opens a voice session and asks the assistant to greet the caller.
3. Streams the caller's voice to the service and plays the assistant's voice into the call.
   If the caller talks over the assistant, what is still queued is dropped.
4. Built-in tools: `save_message` (the caller leaves a message, delivered to `onMessage`) and
   `end_call` (the assistant hangs up after saying goodbye). Add your own with `tools` + `onTool`.
5. Hangs up after `maxCallMs` (default 5 minutes) or `silenceMs` without speech (default 45 s).

## Options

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

## Notes

- Audio is 16 kHz in the call, 24 kHz from the service; Mooncore converts between them.
- Calls need the optional audio packages from [Calls guide](CALLS.md).
- Model ids and limits belong to the service and may change; set `model` if yours differs.
- This is new: try it on a test number first.

Made by Rabbit Xmd · Mr Rabbit.
