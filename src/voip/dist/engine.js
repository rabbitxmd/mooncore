// The engine behind `createCallManager`: the Calls kit, shaped into what the manager and Call classes drive.
import { attachCalls } from '../../Calls/index.js';

const RETRY_MS = [3000, 10000, 30000];
const RESUME_MS = 10 * 60 * 1000;
const RESUME_AFTER_MS = 5000;
const DROPPED = ['invisible', 'relay_lost', 'failed', 'setup_failed', 'timeout'];
/** Group calls cut off by a closed socket, by account, for the manager of the next socket. */
const saved = new Map();

const userOf = jid => String(jid || '').split('@')[0].split(':')[0];

const queue = () => {
  const items = [];
  const waiting = [];
  let closed = false;
  return {
    push(value) {
      if (closed) return;
      if (waiting.length) return waiting.shift()(value);
      items.push(value);
      if (items.length > 100) items.shift();
    },
    next: () => (items.length ? Promise.resolve(items.shift()) : closed ? Promise.resolve(null) : new Promise(r => waiting.push(r))),
    close() {
      closed = true;
      waiting.splice(0).forEach(r => r(null));
    },
  };
};

// The object mooncore/voip's Call class drives, in place of the WASM call.
function wasmCall(ctx, id) {
  const { calls } = ctx;
  let info = calls.voip.getCall(id);
  if (!info) throw new Error('Call already ended');
  const peer = info.peerJid;
  const creator = info.callCreator;
  const isGroup = () => (calls.voip.getCall(id) || info).isGroupCall; // a 1:1 call turns group on invite
  const groupJid = info.groupJid;
  const events = queue();
  const audio = queue();
  const video = queue();
  let ended = false;
  let hungUp = false;
  let rejoining = false;
  let muted = false;
  let finish;
  const done = new Promise(r => (finish = r));

  const live = () => calls.voip.getCall(id) || info;
  const roster = () => (live().groupComposition?.participants || []).map(p => ({ ...p }));
  const update = () => {
    if (isGroup()) events.push({ type: 'groupUpdated', update: { groupJid, participants: roster() } });
    events.push({ type: 'mediaConnected' });
  };
  const external = () => { try { calls.voip.setExternalAudioMode(id, true); } catch (error) { ctx.warn(error); } };

  const call = {
    id,
    peer: isGroup() ? `${id}@call` : peer,
    creator,
    groupJid,
    get group() { return isGroup(); },
    get info() { return live(); },
    phase() {
      if (ended) return 'ended';
      if (rejoining) return 'connecting';
      if (live().inWaitingRoom) return 'waiting';
      const state = live().stateData.state;
      return { initiating: 'calling', ringing: 'ringing', incoming_ringing: 'connecting', connecting: 'connecting', active: 'active', on_hold: 'active' }[state] || 'connecting';
    },
    mediaConnected: () => !ended && live().stateData.state === 'active',
    nextEvent: events.next,
    pullPcm: audio.next,
    pullVideo: video.next,
    waitEnded: () => done,
    pushPcm(frame) {
      if (ended || rejoining) return false;
      const pcm = new Float32Array(frame.length);
      for (let i = 0; i < frame.length; i++) pcm[i] = frame[i] / 32768;
      try { calls.voip.feedLiveAudio(id, pcm); } catch (_) { return false; } // counted as dropped
      return true;
    },
    pushVideo: (data, timestamp) => !ended && calls.voip.feedLiveVideo(id, data, Math.round(timestamp / 0.09)) > 0,
    isMuted: () => muted,
    async setMuted(value) {
      muted = !!value;
      calls.voip.setMute(id, muted);
    },
    groupState: () => (isGroup() ? { snapshot: { groupJid, participants: roster() } } : undefined),
    setHandRaised: raised => calls.voip.setHandRaised(id, raised),
    sendReaction(emoji) { if (emoji) calls.voip.sendReaction(id, emoji); },
    startVideo: () => (isGroup() ? calls.voip.setVideoEnabled(id, true) : calls.voip.requestVideoUpgrade(id)),
    resumeVideo: () => call.startVideo(),
    acceptVideo: () => calls.voip.acceptVideoUpgrade(id),
    reRequestVideoUpgrade: () => calls.voip.requestVideoUpgrade(id),
    async stopVideo() { if (isGroup()) await calls.voip.setVideoEnabled(id, false); },
    startScreenShare: () => calls.voip.setScreenShare(id, true),
    stopScreenShare: () => calls.voip.setScreenShare(id, false),
    requestPeerKeyframe() {},
    setVideoFec() {},
    async setVideoOrientation() {},
    videoStates: () => undefined,
    mediaStats: () => '',
    stats: () => ({}),
    inviteParticipant: jid => calls.voip.inviteParticipant(id, jid),
    ringParticipant: jid => calls.voip.ringParticipant(id, jid),
    setApprovalRequired: required => calls.voip.setApprovalRequired(id, required),
    admitWaitingUser: jid => calls.voip.admitWaitingUser(id, jid),
    denyWaitingUser: jid => calls.voip.denyWaitingUser(id, jid),
    async terminate() {
      hungUp = true;
      await calls.voip.endCall(id);
      call.finish();
    },

    update,
    audio(pcm) {
      const frame = new Int16Array(pcm.length);
      for (let i = 0; i < pcm.length; i++) frame[i] = Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32768)));
      audio.push(frame);
    },
    video(frame, from) {
      const device = from || peer;
      video.push({ data: frame.data, keyframe: frame.keyFrame, orientation: 0, sender: userOf(device), device, timestamp: frame.timestamp });
    },
    peerVideo(change, from) {
      // 3 asks a group call, 11 a 1:1 call, to turn video on
      events.push({ type: 'peerVideoStateChanged', source: from || peer, state: change.state, upgradeRequest: change.state === 3 || change.state === 11 });
    },
    waiting(room) {
      events.push({ type: 'waitingRoomUpdated', room });
    },
    finish() {
      if (ended) return;
      ended = true;
      ctx.active.delete(id);
      events.close();
      audio.close();
      video.close();
      finish();
    },
    // auto reconnect: a group call that dropped us is joined again, on the same Call object
    async ended(last) {
      info = last;
      const reason = last.stateData.endReason;
      if (hungUp || ctx.closed || !isGroup() || !DROPPED.includes(reason)) return call.finish();
      if (rejoining) return;
      rejoining = true;
      ctx.log(`${id} dropped (${reason}), rejoining`);
      for (const delay of RETRY_MS) {
        await new Promise(r => setTimeout(r, delay));
        if (hungUp || ctx.closed || ended) break;
        try {
          if (info.linkToken) {
            await calls.voip.joinCallLink(info.linkToken, { isVideo: info.mediaType === 'video' });
          } else {
            calls.voip.manager.joinableCalls.remember(info, 'left');
            await calls.voip.joinCall(id);
          }
          rejoining = false;
          external();
          if (muted) calls.voip.setMute(id, true);
          ctx.log(`${id} rejoined`);
          return update();
        } catch (error) { ctx.warn(error); }
      }
      call.finish();
    },
  };

  ctx.active.set(id, call);
  external();
  setImmediate(() => (calls.voip.getCall(id) ? update() : call.finish()));
  return call;
}

/**
 * `manager` receives incoming calls and notices. `options` go to `attachCalls`.
 */
export function createKitEngine(sock, manager, options = {}) {
  const calls = attachCalls(sock, { maxConcurrentCalls: 3, ...options });
  const ctx = {
    calls,
    active: new Map(),
    offers: new Set(),
    closed: false,
    log: message => sock.logger?.info?.(`voip: ${message}`),
    warn: error => manager.reportError(error),
  };
  const resumable = new Map();
  const account = () => userOf(sock.user?.id || sock.authState?.creds?.me?.id);
  const announce = action => {
    try { manager.dispatch(action, new Set()); } catch (error) { ctx.warn(error); }
  };

  calls.events.on('voip_call_incoming', info => {
    const running = ctx.active.get(info.callId);
    if (running) return running.update();
    ctx.offers.add(info.callId);
    announce({
      from: info.peerJid,
      group: info.isGroupCall ? { groupJid: info.groupJid, participants: info.groupComposition?.participants || [] } : undefined,
      action: {
        type: 'offer', call_id: info.callId, call_creator: info.callCreator, caller_pn: info.callerPn,
        is_video: info.mediaType === 'video', is_group: info.isGroupCall, group_jid: info.groupJid,
      },
    });
  });
  const on = (event, handle) => calls.events.on(event, payload => {
    const running = ctx.active.get(payload.call.callId);
    if (running) handle(running, payload);
  });
  calls.events.on('voip_call_state', info => ctx.active.get(info.callId)?.update());
  on('voip_call_participants_changed', running => running.update());
  on('voip_call_inbound_audio', (running, { pcm }) => running.audio(pcm));
  on('voip_call_inbound_video', (running, { frame, participantJid }) => running.video(frame, participantJid));
  on('voip_call_peer_video_state', (running, { change, participantJid }) => running.peerVideo(change, participantJid));
  on('voip_call_waiting_room', (running, { room }) => running.waiting(room));
  calls.events.on('voip_call_ended', info => {
    const reason = info.stateData.endReason;
    const running = ctx.active.get(info.callId);
    if (running) return void running.ended(info).catch(ctx.warn);
    if (!ctx.offers.delete(info.callId)) return;
    const elsewhere = { accepted_elsewhere: 'accepted', rejected_elsewhere: 'rejected' }[reason];
    if (elsewhere) {
      try { manager.notice({ type: 'endedElsewhere', call_id: info.callId, outcome: elsewhere, from: info.peerJid }); } catch (error) { ctx.warn(error); }
    } else {
      announce({ from: info.peerJid, action: { type: 'terminate', call_id: info.callId, reason } });
    }
  });
  calls.events.on('voip_call_error', ctx.warn);

  const start = async callOptions => wasmCall(ctx, await calls.voip.startCall(callOptions));
  const lidOf = async jid => (String(jid).endsWith('@lid') ? jid : (await sock.signalRepository.lidMapping?.getLIDForPN(jid)) || jid);

  const engine = {
    call: (jid, video) => start({ peerJid: jid, isVideo: video }),
    async groupCallById(jid, video) {
      const meta = await sock.groupMetadata(jid);
      const own = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(userOf));
      const participants = [];
      for (const p of meta.participants) {
        if ([p.id, p.lid, p.phoneNumber].some(x => x && own.has(userOf(x)))) continue;
        const lid = p.lid || (String(p.id).endsWith('@lid') ? p.id : await sock.signalRepository.lidMapping?.getLIDForPN(p.id));
        if (lid) participants.push({ jid: lid });
      }
      return start({ groupJid: jid, participants, isVideo: video });
    },
    async groupCall(targets, group, video) {
      const participants = [];
      for (const jid of targets) participants.push({ jid: await lidOf(jid) });
      return start({ groupJid: group, participants, isVideo: video });
    },
    async accept(id) {
      const info = calls.voip.getCall(id);
      if (info?.canAccept) await calls.voip.acceptCall(id);
      else if (resumable.has(id)) {
        calls.voip.manager.joinableCalls.restore(resumable.get(id));
        await calls.voip.joinCall(id);
        resumable.delete(id);
      } else throw new Error('Call is no longer ringing');
      ctx.offers.delete(id);
      return wasmCall(ctx, id);
    },
    async reject(id) { if (calls.voip.getCall(id)) await calls.voip.rejectCall(id); },
    rejectCall: id => engine.reject(id),
    callLink: async (link, media) => wasmCall(ctx, await calls.voip.joinCallLink(link, { isVideo: media === 'video' })),
    createCallLink: media => calls.voip.createCallLink(media),
    async previewCallLink(link, media) {
      const { approvalRequired, ...preview } = await calls.voip.previewCallLink(link, media);
      return { ...preview, waitingRoomEnabled: approvalRequired };
    },
    disconnect() {
      if (ctx.closed) return;
      ctx.closed = true;
      clearTimeout(timer);
      // remember the group calls we were in, to join them again after the socket reconnects
      for (const running of [...ctx.active.values()]) {
        if (running.group && !running.info.linkToken) {
          const joinable = calls.voip.manager.joinableCalls;
          joinable.remember(running.info, 'left');
          const call = joinable.get(running.id);
          if (call) {
            if (!saved.has(account())) saved.set(account(), new Map());
            saved.get(account()).set(running.id, { call, at: Date.now() });
          }
        }
        running.finish();
      }
      calls.voip.dispose();
      calls.detach();
    },
  };

  // After a reconnect, offer the saved calls again, once the host has added its listeners.
  const timer = setTimeout(() => {
    const mine = saved.get(account());
    saved.delete(account());
    for (const [id, { call, at }] of mine || []) {
      if (Date.now() - at > RESUME_MS) continue;
      resumable.set(id, call);
      announce({
        from: call.callCreator,
        action: { type: 'offer', call_id: id, call_creator: call.callCreator, is_video: false, is_group: true, group_jid: call.groupJid },
      });
    }
  }, options.resumeAfterMs ?? RESUME_AFTER_MS);
  timer.unref?.();
  return engine;
}
