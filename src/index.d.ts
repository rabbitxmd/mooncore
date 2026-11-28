import type { AttachCallsOptions, BaileysCalls } from './calls/index.js';
import type { SocketAdapters, SocketCheck } from './socket.js';

export type { SocketAdapters, SocketCheck } from './socket.js';
export type { AttachCallsOptions, BaileysCalls, PinoLike, BaileysSocketLike, BaileysNode } from './calls/index.js';

export interface MooncoreCallOptions extends AttachCallsOptions {
    /** Your own versions of socket functions that your Baileys build names differently. */
    adapters?: SocketAdapters;
}

export declare function checkSocket(sock: unknown, adapters?: SocketAdapters): SocketCheck;
export declare function attachCalls(sock: any, options?: MooncoreCallOptions): Promise<BaileysCalls>;
export declare function loadCalls(): Promise<typeof import('./calls/index.js')>;
