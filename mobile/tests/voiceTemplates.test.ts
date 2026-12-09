import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VOICE_MODELS,
  filterAndFormatDeviceVoices,
} from '../src/utils/voiceTemplates.ts';

test('provides 5 free distinct Soundbox voice models', () => {
  assert.equal(VOICE_MODELS.length, 5);
  const ids = new Set(VOICE_MODELS.map((m) => m.id));
  assert.equal(ids.size, 5);
  assert.ok(ids.has('classic'));
});

test('filters and formats system TTS voices cleanly for active language', () => {
  const sampleVoices = [
    { identifier: 'en-in-x-end-local', name: 'en-in-x-end-local', language: 'en-IN', quality: 'Enhanced' },
    { identifier: 'en-in-x-enc-network', name: 'en-in-x-enc-network', language: 'en-IN', quality: 'Default' },
    { identifier: 'en-US-SMTf00', name: 'English US Male', language: 'en-US', quality: 'Default' },
    { identifier: 'hi-in-x-hia-local', name: 'hi-in-x-hia-local', language: 'hi-IN', quality: 'Enhanced' },
  ];

  const enFormatted = filterAndFormatDeviceVoices(sampleVoices, 'en-IN');
  assert.equal(enFormatted.length, 3);
  assert.equal(enFormatted[0].identifier, 'en-in-x-end-local');
  assert.equal(enFormatted[0].displayName, 'Aarav');
  assert.equal(enFormatted[0].isOffline, true);
  assert.match(enFormatted[0].subtitle, /Offline Free/);

  const hiFormatted = filterAndFormatDeviceVoices(sampleVoices, 'hi-IN');
  assert.equal(hiFormatted.length, 1);
  assert.equal(hiFormatted[0].identifier, 'hi-in-x-hia-local');
  assert.equal(hiFormatted[0].displayName, 'Aarav');
});
