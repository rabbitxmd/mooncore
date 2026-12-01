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

export interface VoiceAgentOptions {
    apiKey?: string;
    model?: string;
    voice?: string;
    instruction?: string;
    tools?: unknown[];
    greet?: string;
    maxCallMs?: number;
    silenceMs?: number;
    shouldAnswer?(call: any): boolean | Promise<boolean>;
    onTool?(name: string, args: Record<string, unknown>, call: any): unknown;
    onMessage?(info: { call: any; callerName?: string; message: string }): void | Promise<void>;
    onEnd?(info: { call: any; transcript: { who: 'caller' | 'assistant'; text: string }[]; messages: { callerName?: string; message: string }[]; reason: string }): void | Promise<void>;
    connect?: (options: any, handlers: any) => Promise<any>;
    logger?: any;
}
export interface VoiceAgent {
    sessions: Map<string, unknown>;
    stop(): void;
}
export declare function attachVoiceAgent(calls: BaileysCalls, options?: VoiceAgentOptions): Promise<VoiceAgent>;
export declare function loadAgent(): Promise<typeof import('./agent/index.js')>;
