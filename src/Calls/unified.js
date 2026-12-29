// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// One calls API over both engines. The native engine handles calls; the wasm engine is loaded the
// first time a call link, or a call you can invite people into, is asked for. A router hands every
// call stanza to exactly one of them: two readers would ack and decrypt the same stanza twice.

const ROUTED = new Set(['CB:call', 'CB:receipt']);

const callIdOf = (node) => (Array.isArray(node?.content) ? node.content[0] : undefined)?.attrs;

/** A socket view whose call stanzas come from the router instead of the real `ws`. */
function sideView(sock) {
    const handlers = new Map();
    const ws = {
        on(event, fn) {
            if (!ROUTED.has(event)) return sock.ws.on(event, fn);
            const set = handlers.get(event) ?? new Set();
            handlers.set(event, set.add(fn));
        },
        off(event, fn) {
            if (!ROUTED.has(event)) return (sock.ws.off ?? sock.ws.removeListener)?.call(sock.ws, event, fn);
            handlers.get(event)?.delete(fn);
        },
        removeListener(event, fn) {
            this.off(event, fn);
        },
        listenerCount: (event) => sock.ws.listenerCount?.(event) ?? 0,
        get isOpen() {
            return sock.ws.isOpen;
        }
    };
    const view = Object.create(sock);
    Object.defineProperty(view, 'ws', { value: ws });
    Object.defineProperty(view, 'setCallStanzaHandler', { value: undefined });
    return { view, deliver: (event, node) => handlers.get(event)?.forEach((fn) => fn(node)) };
}

export async function attachUnifiedCalls(sock, { attachNative, attachSide }) {
    const main = sideView(sock);
    const extra = sideView(sock);
    const sideIds = new Set();
    let side = null;
    let loading = null;
    let pending = 0; // wasm calls being set up, whose id is not known yet
    let detached = false;

    const native = await attachNative(main.view);
    const { events } = native;

    const route = (event) => (node) => {
        const attrs = callIdOf(node);
        const id = attrs?.['call-id'];
        const offer = node?.content?.[0]?.tag === 'offer';
        const forSide = side && id && (sideIds.has(id) || (pending > 0 && !offer && !native.voip.getCall(id)));
        (forSide ? extra : main).deliver(event, node);
    };
    const listeners = [...ROUTED].map((event) => [event, route(event)]);
    for (const [event, fn] of listeners) sock.ws.on(event, fn);

    function load() {
        loading ??= attachSide(extra.view).then(
            (result) => {
                if (detached) {
                    result.detach();
                    throw new Error('mooncore: calls were detached');
                }
                side = result;
                const emit = side.events.emit.bind(side.events);
                side.events.emit = (name, payload) => {
                    const id = payload?.callId ?? payload?.call?.callId;
                    if (id) sideIds.add(id);
                    events.emit(name, payload);
                    return emit(name, payload);
                };
                return side;
            },
            (error) => {
                loading = null;
                throw error;
            }
        );
        return loading;
    }

    async function place(run) {
        const engine = await load();
        pending++;
        try {
            const id = await run(engine.voip);
            sideIds.add(id);
            return id;
        } finally {
            pending--;
        }
    }

    const owner = (callId) => (side?.voip.getCall(callId) ? side.voip : native.voip);
    const needSide = (callId, name) => {
        if (side?.voip.getCall(callId)) return side.voip;
        throw new Error(`mooncore: ${name} needs a call from startCall({ invitable: true }) or joinCallLink`);
    };

    const own = {
        startCall({ invitable, ...options } = {}) {
            return invitable ? place((voip) => voip.startCall(options)) : native.voip.startCall(options);
        },
        joinCallLink: (link, options) => place((voip) => voip.joinCallLink(link, options)),
        createCallLink: async (media) => (await load()).voip.createCallLink(media),
        previewCallLink: async (link, media) => (await load()).voip.previewCallLink(link, media),
        getCall: (callId) => side?.voip.getCall(callId) ?? native.voip.getCall(callId),
        getCalls: () => [...native.voip.getCalls(), ...(side?.voip.getCalls() ?? [])],
        getFeedWatermarksMs: () => native.voip.getFeedWatermarksMs(),
        on: events.on.bind(events),
        off: events.off.bind(events),
        once: events.once.bind(events),
        dispose() {
            side?.voip.dispose();
            native.voip.dispose();
        }
    };
    for (const name of ['invite', 'ring', 'setApprovalRequired', 'admit', 'deny']) {
        own[name] = async (callId, ...args) => needSide(callId, name)[name](callId, ...args);
    }

    // Everything else takes a call id first: send it to the engine that holds that call.
    const voip = new Proxy(own, {
        get(target, name) {
            if (name in target) return target[name];
            if (name === 'then' || typeof native.voip[name] !== 'function') return undefined;
            return (callId, ...args) => {
                const engine = owner(callId);
                if (typeof engine[name] !== 'function') throw new Error(`mooncore: ${String(name)} is not available on this call`);
                return engine[name](callId, ...args);
            };
        }
    });

    return {
        voip,
        events,
        detach() {
            if (detached) return;
            detached = true;
            for (const [event, fn] of listeners) (sock.ws.off ?? sock.ws.removeListener)?.call(sock.ws, event, fn);
            side?.detach();
            native.detach();
        }
    };
}
