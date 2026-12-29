import test from 'node:test';
import assert from 'node:assert/strict';
import * as mooncore from '../src/index.js';

test('voip names come from the package root, without needing baileys to import', () => {
    for (const name of ['createCallManager', 'createAudioPlayer', 'createAudioResource', 'createVideoResource', 'entersState'])
        assert.equal(typeof mooncore[name], 'function', name);
    assert.equal(mooncore.CallStatus.Active, 'active');
});
