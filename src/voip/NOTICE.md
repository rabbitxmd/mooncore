The manager, call, player and receiver classes come from baileys-voip 0.1.3 (MIT)
https://github.com/WhiskeySockets/Baileys/tree/master/packages/voip

Its WASM engine is not part of Mooncore. `dist/engine.js` runs these classes on the Mooncore
Calls engine (`src/Calls`), the same one `attachCalls` uses, so there is one call engine.
Use one of the two APIs per socket, not both.

The `dialRelay` option of the original package has no effect here.
