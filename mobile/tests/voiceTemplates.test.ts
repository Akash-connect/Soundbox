import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VOICE_MODEL_ID,
  VOICE_LANGUAGES,
  VOICE_MODELS,
  buildAnnouncementText,
  filterAndFormatDeviceVoices,
  getVoiceActorBaseKey,
  getVoiceModelById,
  inferSystemVoiceGender,
  resolveTtsLocaleTag,
} from '../src/utils/voiceTemplates.ts';

test('provides strictly 2 voices (Female Voice and Male Voice) and migrates legacy profiles', () => {
  assert.equal(VOICE_MODELS.length, 2);
  assert.equal(VOICE_MODELS[0].id, 'female_voice');
  assert.equal(VOICE_MODELS[0].name, 'Female Voice');
  assert.equal(VOICE_MODELS[0].gender, 'female');
  assert.equal(VOICE_MODELS[1].id, 'male_voice');
  assert.equal(VOICE_MODELS[1].name, 'Male Voice');
  assert.equal(VOICE_MODELS[1].gender, 'male');

  for (const model of VOICE_MODELS) {
    assert.ok(model.rate > 0.5 && model.rate <= 1.5);
    assert.ok(model.pitch > 0.5 && model.pitch <= 1.5);
    assert.ok(model.fallbackPitch > 0.5 && model.fallbackPitch <= 1.5);
  }
  assert.equal(getVoiceModelById('classic').id, DEFAULT_VOICE_MODEL_ID);
  assert.equal(getVoiceModelById('warm_female').gender, 'female');
  assert.equal(getVoiceModelById('deep_male').gender, 'male');
  assert.equal(getVoiceModelById('vikram_bold').id, 'male_voice');
  assert.equal(getVoiceModelById('kabir_deep').id, 'male_voice');
  assert.equal(getVoiceModelById('meera_soft').id, 'female_voice');
});

test('generates announcements with payer names across all 11 supported languages', () => {
  assert.equal(VOICE_LANGUAGES.length, 11);
  const codes = VOICE_LANGUAGES.map((l) => l.code);
  for (const required of ['ml-IN', 'pa-IN', 'or-IN'] as const) {
    assert.ok(codes.includes(required), `Missing ${required}`);
  }
  assert.equal(resolveTtsLocaleTag('ml-IN'), 'ml-IN');

  for (const lang of VOICE_LANGUAGES) {
    const withPayer = buildAnnouncementText({
      amount: 250,
      appName: 'PhonePe',
      payerName: 'RAMESH KUMAR',
      language: lang.code,
      announceAppName: true,
      announcePayerName: true,
    });
    assert.ok(withPayer.length > 0, `Empty announcement for ${lang.code}`);
    assert.ok(withPayer.includes('250'), `Missing amount for ${lang.code}`);
    assert.ok(withPayer.includes('PhonePe'), `Missing app name for ${lang.code}`);
    assert.ok(
      withPayer.includes('Ramesh Kumar'),
      `Missing formatted payer name for ${lang.code}: ${withPayer}`
    );

    const placeholderSkipped = buildAnnouncementText({
      amount: 250,
      appName: 'PhonePe',
      payerName: 'UPI Customer',
      language: lang.code,
      announceAppName: true,
      announcePayerName: true,
    });
    assert.equal(
      placeholderSkipped.toLowerCase().includes('customer'),
      false,
      `Placeholder customer leaked in ${lang.code}: ${placeholderSkipped}`
    );
  }
});

test('infers voice gender accurately across verified Google TTS, Samsung, and feature tags without guessing regional codes', () => {
  assert.equal(
    inferSystemVoiceGender({ identifier: 'en-in-x-ahp-local', name: 'en-in-x-ahp-local' }),
    'female'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'hi-in-x-hia-local', name: 'hi-in-x-hia-local' }),
    'female'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'hi-in-x-hid-local', name: 'hi-in-x-hid-local' }),
    'female'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'en-in-x-end-local', name: 'en-in-x-end-local' }),
    'male'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'hi-in-x-hie-local', name: 'hi-in-x-hie-local' }),
    'male'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'hi-in-x-cfn#male_3-local', name: 'hi-in-x-cfn#male_3-local' }),
    'male'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'ta-in-x-tag-local', name: 'ta-in-x-tag-local' }),
    'male'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'mr-in-x-mrb-local', name: 'mr-in-x-mrb-local' }),
    'unknown'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'gu-in-x-guc-local', name: 'gu-in-x-guc-local' }),
    'unknown'
  );
  assert.equal(
    inferSystemVoiceGender({
      identifier: 'custom-voice-1',
      name: 'Custom',
      features: ['female'],
    }),
    'female'
  );
  assert.equal(
    inferSystemVoiceGender({
      identifier: 'custom-voice-2',
      name: 'Custom',
      features: ['male'],
    }),
    'male'
  );
  assert.equal(
    inferSystemVoiceGender({ identifier: 'unknown-vendor-v1', name: 'unknown-vendor-v1' }),
    'unknown'
  );
});

test('deduplicates -local/-network twins while preserving distinct voice actors cleanly', () => {
  assert.equal(getVoiceActorBaseKey('en-in-x-ahp-local'), 'en-in-x-ahp');
  assert.equal(getVoiceActorBaseKey('en-in-x-ahp-network'), 'en-in-x-ahp');

  const formatted = filterAndFormatDeviceVoices(
    [
      {
        identifier: 'en-in-x-end-network',
        name: 'en-in-x-end-network',
        language: 'en-IN',
        quality: 'Enhanced',
        isNetworkRequired: true,
      },
      {
        identifier: 'en-in-x-ene-network',
        name: 'en-in-x-ene-network',
        language: 'en-IN',
        quality: 'Enhanced',
        isNetworkRequired: true,
      },
      {
        identifier: 'en-in-x-end-local',
        name: 'en-in-x-end-local',
        language: 'en-IN',
        quality: 'Default',
        isNetworkRequired: false,
      },
      {
        identifier: 'en-in-x-ahp-local',
        name: 'en-in-x-ahp-local',
        language: 'en-IN',
        quality: 'Enhanced',
        isNetworkRequired: false,
      },
      {
        identifier: 'vendor-generic-local',
        name: 'vendor-generic-local',
        language: 'en-IN',
        quality: 'Default',
        isNetworkRequired: false,
      },
      {
        identifier: 'hi-in-x-hia-local',
        name: 'hi-in-x-hia-local',
        language: 'hi-IN',
        quality: 'Default',
        isNetworkRequired: false,
      },
      {
        identifier: 'en-in-x-missing',
        name: 'en-in-x-missing',
        language: 'en-IN',
        quality: 'Default',
        features: ['notInstalled'],
      },
    ],
    'en-IN'
  );

  assert.equal(formatted.length, 4);
  assert.equal(formatted[0].identifier, 'en-in-x-ahp-local');
  assert.equal(formatted[0].displayName, 'Anjali (Female)');
  assert.equal(formatted[0].gender, 'female');
  assert.equal(formatted[0].isOffline, true);

  assert.equal(formatted[1].identifier, 'en-in-x-end-local');
  assert.equal(formatted[1].displayName, 'Siddharth (Male)');
  assert.equal(formatted[1].gender, 'male');
  assert.equal(formatted[1].isOffline, true);

  assert.equal(formatted[2].identifier, 'vendor-generic-local');
  assert.equal(formatted[2].displayName, 'System Voice 1');
  assert.equal(formatted[2].gender, 'unknown');

  assert.equal(formatted[3].identifier, 'en-in-x-ene-network');
  assert.equal(formatted[3].displayName, 'Dev (Male)');
  assert.equal(formatted[3].gender, 'male');
  assert.equal(formatted[3].isOffline, false);
});
