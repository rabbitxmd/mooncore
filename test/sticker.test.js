import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachStickers, buildStickerExif, embedWebpExif, extractStickerMetadata, makeSticker } from '../src/index.js';

const simpleWebp = () => {
    const payload = Buffer.from([0x2f, 0, 0, 0, 0]);
    const chunk = Buffer.concat([Buffer.from('VP8L'), Buffer.from([payload.length, 0, 0, 0]), payload, Buffer.alloc(1)]);
    const header = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
    header.writeUInt32LE(4 + chunk.length, 4);
    return Buffer.concat([header, chunk]);
};

test('pack metadata round-trips through a WebP file', () => {
    const webp = embedWebpExif(simpleWebp(), buildStickerExif({ pack: 'Pack', author: 'Me', categories: ['😂'] }));
    assert.equal(webp.readUInt32LE(4), webp.length - 8);
    assert.equal(extractStickerMetadata(webp)['sticker-pack-name'], 'Pack');
});

test('attachStickers adds the two methods and detach removes them', () => {
    const sock = { sendMessage: async () => {} };
    const kit = attachStickers(sock);
    assert.deepEqual(kit.added, ['sendSticker', 'sendSoundSticker']);
    assert.equal(typeof sock.sendSticker, 'function');
    kit.detach();
    assert.equal(sock.sendSticker, undefined);
});

test('attachStickers leaves existing methods alone unless override is set', () => {
    const mine = async () => 'mine';
    const sock = { sendMessage: async () => {}, sendSticker: mine };
    const kit = attachStickers(sock);
    assert.equal(sock.sendSticker, mine);
    assert.deepEqual(kit.added, ['sendSoundSticker']);
    attachStickers(sock, { override: true });
    assert.notEqual(sock.sendSticker, mine);
});

test('sendSoundSticker requires audio before doing any work', async () => {
    const sock = { sendMessage: async () => {} };
    attachStickers(sock);
    await assert.rejects(sock.sendSoundSticker('1@s.whatsapp.net', './x.gif', {}), /needs \{ audio \}/);
});

test('makeSticker rejects an empty input', async () => {
    await assert.rejects(makeSticker(Buffer.alloc(0)), /empty|sharp/);
});
