// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
//
// Share an image or a video file into a video call. Needs ffmpeg with libx264 on the PATH.
// Usage: attach calls, place a video call (isVideo: true), then call shareScreen(...).

import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

async function* h264AccessUnits(input, { fps = 10, width = 640, height = 360, image = false } = {}) {
  const ff = spawn('ffmpeg', ['-v', 'error', ...(image ? ['-loop', '1'] : []), '-i', input, '-an',
    '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${fps},format=yuv420p`,
    '-c:v', 'libx264', '-profile:v', 'baseline', '-preset', 'veryfast', '-tune', 'zerolatency',
    '-x264-params', `aud=1:keyint=${fps * 2}:repeat-headers=1`, '-f', 'h264', 'pipe:1'],
    { stdio: ['ignore', 'pipe', 'inherit'] })
  // access-unit delimiters (NAL type 9) mark where one picture ends and the next begins
  const isAud = (b, i) => b[i] === 0 && b[i + 1] === 0 &&
    ((b[i + 2] === 1 && (b[i + 3] & 0x1f) === 9) || (b[i + 2] === 0 && b[i + 3] === 1 && (b[i + 4] & 0x1f) === 9))
  const find = (b, from) => { for (let i = from; i < b.length - 4; i++) if (isAud(b, i)) return i; return -1 }
  let buf = Buffer.alloc(0)
  try {
    for await (const chunk of ff.stdout) {
      buf = Buffer.concat([buf, chunk])
      for (let start = find(buf, 0); start !== -1; start = 0) {
        const next = find(buf, start + 4)
        if (next === -1) break
        yield buf.subarray(start, next)
        buf = buf.subarray(next)
      }
    }
    if (buf.length) yield buf
  } finally { ff.kill() }
}

/** Shares `source` into the call until it ends, `signal` aborts, or the call goes away. */
async function shareScreen(calls, callId, source, { fps = 10, image = false, signal } = {}) {
  await calls.voip.setScreenShare(callId, true)
  const t0 = Date.now()
  let frame = 0
  try {
    for await (const au of h264AccessUnits(source, { fps, image })) {
      if (signal?.aborted || !calls.voip.getCall(callId)) break
      const wait = t0 + (frame * 1000) / fps - Date.now()      // pace to real time
      if (wait > 0) await sleep(wait)
      calls.voip.feedLiveVideo(callId, au, Math.round((frame * 1e6) / fps))
      frame++
    }
  } finally {
    await calls.voip.setScreenShare(callId, false).catch(() => {})
  }
}

export { shareScreen, h264AccessUnits }

// Example:
//   const stop = new AbortController()
//   shareScreen(calls, callId, './slide.png', { image: true, signal: stop.signal })
//   // later: stop.abort()
