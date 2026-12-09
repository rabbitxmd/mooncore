// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Adapts the MLow encode bitrate and FEC loss target to the network. Pure logic: no timers, no I/O.
// Feed it one report per second (or per RTCP receiver report) and apply the result to the encoder.
//
// Rules:
// - Congestion (loss, RTT or jitter over its limit) lowers the bitrate at once, by a fraction.
// - Recovery is slow: the bitrate goes up one step only after `goodReports` clean reports in a row.
// - Anything in between holds, so the bitrate does not bounce around.

export const BITRATE_LIMITS = Object.freeze({ min: 6_000, max: 24_000, start: 15_000 });

const DEFAULTS = Object.freeze({
    ...BITRATE_LIMITS,
    downFactor: 0.8,
    upStep: 1_000,
    goodReports: 3,
    lossHigh: 5,
    lossGood: 1,
    rttHighMs: 400,
    rttGoodMs: 150,
    jitterHighMs: 60,
    jitterGoodMs: 20,
    maxFecLossPercent: 25
});

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * @param {Partial<typeof DEFAULTS>} [options]
 * @returns {{ update(report: { lossPercent: number, rttMs: number, jitterMs: number }): { bitrate: number, packetLossPercent: number, state: 'down' | 'up' | 'hold' }, current(): { bitrate: number, packetLossPercent: number } }}
 */
export function createBitrateController(options = {}) {
    const config = { ...DEFAULTS, ...options };
    if (!(config.min > 0) || config.min > config.max) throw new RangeError('bitrate min must be > 0 and <= max');
    let bitrate = clamp(config.start, config.min, config.max);
    let loss = 0;
    let goodStreak = 0;

    const output = (state) => ({
        bitrate,
        packetLossPercent: clamp(Math.ceil(loss * 2), 0, config.maxFecLossPercent),
        state
    });

    return {
        update({ lossPercent = 0, rttMs = 0, jitterMs = 0 } = {}) {
            loss = clamp(Number(lossPercent) || 0, 0, 100);
            const congested = loss > config.lossHigh || rttMs > config.rttHighMs || jitterMs > config.jitterHighMs;
            const clean = loss < config.lossGood && rttMs < config.rttGoodMs && jitterMs < config.jitterGoodMs;

            if (congested) {
                goodStreak = 0;
                const lowered = clamp(Math.floor(bitrate * config.downFactor), config.min, config.max);
                const changed = lowered !== bitrate;
                bitrate = lowered;
                return output(changed ? 'down' : 'hold');
            }
            if (clean) {
                goodStreak++;
                if (goodStreak >= config.goodReports && bitrate < config.max) {
                    bitrate = clamp(bitrate + config.upStep, config.min, config.max);
                    goodStreak = 0;
                    return output('up');
                }
            } else {
                goodStreak = 0;
            }
            return output('hold');
        },
        current() {
            return output('hold');
        }
    };
}
