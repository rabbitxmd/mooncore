// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// One calls handle that outlives the socket: listeners and the voice agent are set up once, and
// each new socket is handed to `use()`.

import { EventEmitter } from 'node:events';

export function createCallSession(attach, options = {}) {
    const events = new EventEmitter();
    let current = null; // the engine attached to the open socket
    let socket = null;
    let unwatch = () => {};
    let generation = 0;
    const forwarders = new Map();

    // The engine only produces some events (inbound audio) while someone listens, so mirror
    // exactly the names listened to here.
    function forward(name) {
        if (!current || forwarders.has(name) || name === 'newListener') return;
        const listener = (payload) => events.emit(name, payload);
        forwarders.set(name, listener);
        current.events.on(name, listener);
    }
    events.on('newListener', forward);

    function drop() {
        generation++;
        const old = current;
        if (!old) return;
        current = null;
        const calls = old.voip.getCalls();
        for (const [name, listener] of forwarders) old.events.off(name, listener);
        forwarders.clear();
        // Calls cannot survive their socket: report them ended so sessions get cleaned up.
        for (const call of calls) events.emit('voip_call_ended', call);
        try {
            if (old.engine !== 'wasm') old.voip.dispose();
            old.detach();
        } catch (error) {
            events.emit('voip_call_error', error);
        }
    }

    async function open(sock) {
        if (current) return;
        const mine = ++generation;
        try {
            const next = await attach(sock, options);
            // The socket closed or was replaced while attaching.
            if (mine !== generation) return next.detach();
            current = next;
            for (const name of events.eventNames()) forward(name);
            events.emit('ready');
        } catch (error) {
            if (mine === generation) events.emit('voip_call_error', error);
        }
    }

    const voip = new Proxy(
        {},
        {
            get(_, name) {
                if (name === 'then') return undefined;
                return (...args) => {
                    if (!current) throw new Error(`mooncore: calls are not connected (voip.${String(name)})`);
                    return current.voip[name](...args);
                };
            }
        }
    );

    return {
        voip,
        events,
        get connected() {
            return current !== null;
        },
        /** Call once for every socket you create, right after `makeWASocket`. */
        use(sock) {
            if (sock === socket) return;
            unwatch();
            drop();
            socket = sock;
            const onUpdate = ({ connection }) => {
                if (connection === 'open') open(sock);
                else if (connection === 'close') drop();
            };
            sock.ev.on('connection.update', onUpdate);
            unwatch = () => sock.ev.off('connection.update', onUpdate);
        },
        detach() {
            unwatch();
            drop();
            socket = null;
        }
    };
}
