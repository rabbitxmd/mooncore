import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachKit, buildButtons, buildList, checkButtons, getBizNode, getButtonReply, toNativeButton } from '../src/index.js';

const stub = () => {
    const sent = [];
    return { sent, relayMessage: async (jid, message, options) => { sent.push({ jid, message, options }); } };
};

test('short button forms become native flow buttons', () => {
    assert.deepEqual(toNativeButton({ id: 'a', text: 'A' }), { name: 'quick_reply', buttonParamsJson: '{"display_text":"A","id":"a"}' });
    assert.equal(toNativeButton('Yes').name, 'quick_reply');
    assert.equal(toNativeButton({ url: 'https://x.y', text: 'Go' }).name, 'cta_url');
    assert.equal(JSON.parse(toNativeButton({ copy: 'CODE', text: 'Copy' }).buttonParamsJson).copy_code, 'CODE');
    assert.equal(JSON.parse(toNativeButton({ call: '9199', text: 'Call' }).buttonParamsJson).phone_number, '9199');
    assert.equal(toNativeButton({ name: 'x', params: { a: 1 } }).buttonParamsJson, '{"a":1}');
    assert.throws(() => toNativeButton({ text: 'nothing' }), /needs one of/);
});

test('buildButtons makes an interactive message', () => {
    const { message, problems } = buildButtons({ text: 'Pick', footer: 'f', title: 'T', buttons: ['A', 'B'], mentions: ['1@s.whatsapp.net'] });
    const m = message.interactiveMessage;
    assert.equal(m.body.text, 'Pick');
    assert.equal(m.footer.text, 'f');
    assert.equal(m.header.title, 'T');
    assert.equal(m.nativeFlowMessage.buttons.length, 2);
    assert.equal(m.nativeFlowMessage.messageVersion, 1);
    assert.deepEqual(m.contextInfo.mentionedJid, ['1@s.whatsapp.net']);
    assert.deepEqual(problems, []);
    assert.throws(() => buildButtons({ text: 'x', buttons: [] }), /non-empty/);
});

test('client rules are reported, not thrown', () => {
    const mixed = buildButtons({ text: 'x', buttons: [{ id: 'a' }, { url: 'https://x.y' }] });
    assert.match(mixed.problems.join(' '), /cannot be mixed/);
    const many = buildButtons({ text: 'x', buttons: [{ url: 'https://a.b' }, { url: 'https://c.d' }, { url: 'https://e.f' }, { url: 'https://g.h' }] });
    assert.match(many.problems.join(' '), /at most 3/);
    assert.equal(checkButtons([{ name: 'quick_reply' }, { name: 'quick_reply' }]).ok, true);
    assert.match(checkButtons([{ name: 'mpm' }]).problems[0], /Android/);
});

test('buildList makes one single_select button', () => {
    const { message } = buildList({ text: 'Menu', button: 'Open', sections: [{ title: 'S', rows: ['One', { id: '2', title: 'Two', description: 'd' }] }] });
    const b = message.interactiveMessage.nativeFlowMessage.buttons;
    assert.equal(b.length, 1);
    assert.equal(b[0].name, 'single_select');
    const p = JSON.parse(b[0].buttonParamsJson);
    assert.equal(p.title, 'Open');
    assert.deepEqual(p.sections[0].rows[0], { id: 'One', title: 'One' });
    assert.equal(p.sections[0].rows[1].description, 'd');
    assert.throws(() => buildList({ text: 'x', sections: [{ title: 's', rows: [] }] }), /at least one row/);
});

test('biz node: mixed for normal buttons, named for special flows', () => {
    const quick = getBizNode(buildButtons({ text: 'x', buttons: ['A'] }).message);
    assert.equal(quick.tag, 'biz');
    assert.equal(quick.content[0].content[0].attrs.name, 'mixed');
    assert.equal(quick.content[1].tag, 'quality_control');
    const named = getBizNode({ interactiveMessage: { nativeFlowMessage: { buttons: [{ name: 'mpm' }] } } });
    assert.equal(named.content[0].content[0].attrs.name, 'mpm');
});

test('sendButtons relays with a biz node and a message id', async () => {
    const sock = stub();
    const kit = attachKit(sock);
    assert.deepEqual(kit.added.sort(), ['sendButtons', 'sendInteractiveButtons', 'sendList', 'sendQuickReplies']);
    const res = await sock.sendButtons('1@s.whatsapp.net', { text: 'hi', buttons: [{ id: 'a', text: 'A' }] });
    const { jid, message, options } = sock.sent[0];
    assert.equal(jid, '1@s.whatsapp.net');
    assert.ok(message.interactiveMessage);
    assert.ok(message.messageContextInfo.messageSecret.length === 32);
    assert.ok(message.messageContextInfo.deviceListMetadata.recipientKeyHash);
    assert.match(options.messageId, /^3EB0[0-9A-F]{36}$/);
    assert.equal(options.additionalNodes.filter((n) => n.tag === 'biz').length, 1);
    assert.equal(res.key.id, options.messageId);
});

test('a biz node the caller passes is not doubled, and group sends skip the 1:1 hash', async () => {
    const sock = stub();
    attachKit(sock);
    await sock.sendQuickReplies('1@g.us', 'pick', ['x'], {}, { additionalNodes: [{ tag: 'biz', attrs: {} }] });
    assert.equal(sock.sent[0].options.additionalNodes.filter((n) => n.tag === 'biz').length, 1);
    assert.equal(sock.sent[0].message.messageContextInfo.deviceListMetadata.recipientKeyHash, undefined);
});

test('names the socket already has are kept unless override is set', () => {
    const own = () => 'mine';
    const sock = { ...stub(), sendButtons: own };
    const kit = attachKit(sock);
    assert.equal(sock.sendButtons, own);
    assert.ok(!kit.added.includes('sendButtons'));
    const forced = attachKit(sock, { override: true });
    assert.notEqual(sock.sendButtons, own);
    forced.detach();
    assert.equal(sock.sendButtons, undefined);
});

test('detach removes only what the kit added', () => {
    const sock = stub();
    const kit = attachKit(sock);
    kit.detach();
    assert.equal(sock.sendList, undefined);
    assert.equal(typeof sock.relayMessage, 'function');
});

test('getButtonReply reads every reply shape', () => {
    assert.deepEqual(getButtonReply({ message: { interactiveResponseMessage: { nativeFlowResponseMessage: { name: 'quick_reply', paramsJson: '{"id":"a","display_text":"A"}' } } } }), { id: 'a', text: 'A', type: 'quick_reply', params: { id: 'a', display_text: 'A' } });
    const list = getButtonReply({ interactiveResponseMessage: { nativeFlowResponseMessage: { name: 'single_select', paramsJson: '{"id":"r1","title":"Row"}' } } });
    assert.equal(list.id, 'r1');
    assert.equal(list.type, 'list');
    assert.equal(getButtonReply({ buttonsResponseMessage: { selectedButtonId: 'b', selectedDisplayText: 'B' } }).id, 'b');
    assert.equal(getButtonReply({ listResponseMessage: { title: 'T', singleSelectReply: { selectedRowId: 'x' } } }).id, 'x');
    assert.equal(getButtonReply({ ephemeralMessage: { message: { templateButtonReplyMessage: { selectedId: 't' } } } }).id, 't');
    assert.equal(getButtonReply({ conversation: 'hi' }), null);
});
