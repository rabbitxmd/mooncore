# Buttons and lists

Button messages and lists for any Baileys socket, including plain `@whiskeysockets/baileys`. Mooncore builds the
message, adds the `biz` node WhatsApp needs, and relays it with your socket's own `relayMessage`.

```js
import makeWASocket from '@whiskeysockets/baileys'
import { attachKit } from 'mooncore'

const sock = makeWASocket({ /* your auth and options */ })
const kit = attachKit(sock)          // adds sock.sendButtons, sendQuickReplies, sendList
```

Call `attachKit` once per socket. After a reconnect with a new socket, call `kit.detach()` on the old one and
`attachKit` on the new one. A name your socket already has is left alone, pass `{ override: true }` to replace it.

## Send buttons

```js
await sock.sendButtons(jid, {
  text: 'Choose one',
  footer: 'Mooncore',
  title: 'Menu',                                  // optional bold header line
  buttons: [
    { id: 'yes', text: 'Yes' },                   // quick reply
    { id: 'no', text: 'No' }
  ]
})
```

| Button | Result |
| :-- | :-- |
| `{ id, text }` or `'Text'` | quick reply, the tap comes back with `id` |
| `{ url, text }` | opens a link |
| `{ copy, text }` | copies a code |
| `{ call, text }` | calls a number |
| `{ sections, text }` | opens a list |
| `{ name, params }` | any other native flow |

Short form for quick replies: `sock.sendQuickReplies(jid, 'Pick one', ['Yes', 'No'])`.

Other options: `subtitle`, `mentions`, `quoted` (a message to reply to), and
`offer: { text, url, code, expiresAt }` for the "limited time offer" strip.

### Rules the client enforces

- At most 10 buttons when the first one is a quick reply, otherwise at most 3.
- Quick replies cannot be mixed with other button types in one message.
- Link, copy and call buttons draw everywhere. Some other flows only show on Android.

A message that breaks a rule shows as "this message is not supported". Mooncore still sends it, but logs the
problem if you pass `logger` to `attachKit`. `checkButtons(buttons)` returns the same list without sending.

## Send a list

```js
await sock.sendList(jid, {
  text: 'Pick a plan',
  button: 'Open menu',
  sections: [
    { title: 'Plans', rows: [
      { id: 'basic', title: 'Basic', description: 'Free' },
      { id: 'pro', title: 'Pro', description: '5 USD' }
    ] }
  ]
})
```

Rows can also be plain strings. Every section needs at least one row.

## Read the reply

```js
import { getButtonReply } from 'mooncore'

sock.ev.on('messages.upsert', ({ messages }) => {
  const reply = getButtonReply(messages[0])      // { id, text, type } or null
  if (reply?.id === 'yes') { /* ... */ }
})
```

`type` is `quick_reply`, `list` or the flow name. It also reads the older reply shapes (buttons, list, template).

## Build without sending

`buildButtons(options)` and `buildList(options)` return `{ message, problems }` if you want to relay it
yourself. `getBizNode(message)` returns the `biz` node for it.

## Not included yet

Image, video or document headers (they need media upload), carousels, and the older `buttonsMessage` and
`listMessage` types, which current WhatsApp clients mostly ignore.

Made by Rabbit Xmd · Mr Rabbit.
