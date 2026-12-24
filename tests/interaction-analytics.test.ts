import assert from 'node:assert/strict';
import test from 'node:test';

import { analyticsConfig } from '../.vitepress/theme/analytics.ts';
import { attempt, key, PRIVATE } from './fixtures/analytics.ts';

test('interaction events keep only their own fields and the device', () => {
  const clean = (event: string, properties: Record<string, unknown>) =>
    analyticsConfig(key).before_send({
      event,
      properties: {
        $browser: 'Firefox',
        $browser_version: PRIVATE,
        $device_type: 'Mobile',
        $os: 'x'.repeat(65),
        link: PRIVATE,
        ...properties,
      },
      uuid: attempt,
    })?.properties;
  const base = {
    $browser: 'Firefox',
    $device_type: 'Mobile',
    $geoip_disable: true,
    $lib: 'web',
    $process_person_profile: false,
    analytics_schema_version: 3,
    service: 'recordings-listing',
    token: key,
  };
  assert.deepEqual(clean('favorite_toggled', { favorited: false }), {
    ...base,
    favorited: false,
  });
  assert.equal(clean('favorite_toggled', { favorited: PRIVATE }), undefined);
  assert.deepEqual(clean('learnify_clicked', {}), base);
  assert.deepEqual(
    clean('$pageview', { $current_url: 'https://recordings.invalid/a.html' }),
    {
      ...base,
      $current_url: 'https://recordings.invalid/a.html',
      $host: 'recordings.invalid',
      $pathname: '/a.html',
      referrer_kind: 'direct',
    },
  );
  assert.deepEqual(
    clean('$exception', {
      $exception_list: [{ type: 'UnhandledRejection', value: PRIVATE }],
    }),
    {
      ...base,
      $exception_fingerprint: 'recordings-listing:UnhandledRejection',
      $exception_list: [
        {
          mechanism: { handled: false, synthetic: false },
          type: 'UnhandledRejection',
          value: 'Redacted',
        },
      ],
    },
  );
});
