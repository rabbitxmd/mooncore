// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Call a number, play a file, hang up when it ends.
import makeWASocket from 'baileys' // or '@whiskeysockets/baileys', or your fork
import { attachCalls } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })
const calls = await attachCalls(sock)

const callId = await calls.voip.startCall({ peerJid: '919812345678@s.whatsapp.net' })
await calls.voip.loadAudio(callId, './song.mp3')

calls.events.on('voip_call_outbound_audio_finished', (call) => calls.voip.endCall(call.callId))
