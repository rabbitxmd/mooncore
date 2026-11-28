// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Answer every incoming call and play a greeting.
import makeWASocket from 'baileys' // or '@whiskeysockets/baileys', or your fork
import { attachCalls } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })
const calls = await attachCalls(sock)

calls.events.on('voip_call_incoming', async (call) => {
  await calls.voip.acceptCall(call.callId)
  await calls.voip.loadAudio(call.callId, './hello.mp3')
})
