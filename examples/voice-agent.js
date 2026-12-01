// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// An AI assistant that answers WhatsApp calls and talks with the caller.
//   GEMINI_API_KEY=... node examples/voice-agent.js

import makeWASocket, { useMultiFileAuthState } from '@whiskeysockets/baileys';
import { attachCalls, attachVoiceAgent } from 'mooncore';

async function start() {
    const { state, saveCreds } = await useMultiFileAuthState('./auth');
    const sock = makeWASocket({ auth: state });
    sock.ev.on('creds.update', saveCreds);

    let calls;
    let agent;
    sock.ev.on('connection.update', async ({ connection }) => {
        if (connection === 'open') {
            calls = await attachCalls(sock);
            agent = await attachVoiceAgent(calls, {
                apiKey: process.env.GEMINI_API_KEY,
                instruction: 'You answer for Rabbit, who cannot pick up. Be brief and friendly, and take a message.',
                onMessage: ({ callerName, message }) => console.log('Message:', callerName ?? 'unknown', '-', message),
                onEnd: ({ reason, transcript }) => console.log('Call over (' + reason + '):', transcript.length, 'lines')
            });
        }
        if (connection === 'close') {
            agent?.stop();
            calls?.detach();
            start(); // new socket, attach again
        }
    });
}

start();
