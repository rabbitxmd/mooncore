// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
export interface BitrateReport {
    lossPercent: number;
    rttMs: number;
    jitterMs: number;
}

export interface BitrateDecision {
    bitrate: number;
    packetLossPercent: number;
    state: 'down' | 'up' | 'hold';
}

export interface BitrateControllerOptions {
    min?: number;
    max?: number;
    start?: number;
    downFactor?: number;
    upStep?: number;
    goodReports?: number;
    lossHigh?: number;
    lossGood?: number;
    rttHighMs?: number;
    rttGoodMs?: number;
    jitterHighMs?: number;
    jitterGoodMs?: number;
    maxFecLossPercent?: number;
}

export declare const BITRATE_LIMITS: { readonly min: 6000; readonly max: 24000; readonly start: 15000 };
export declare function createBitrateController(options?: BitrateControllerOptions): {
    update(report: BitrateReport): BitrateDecision;
    current(): BitrateDecision;
};
