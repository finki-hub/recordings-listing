import assert from 'node:assert/strict';
import test from 'node:test';

import { analyticsConfig } from '../.vitepress/theme/analytics.ts';
import { attempt, encoded, key, PRIVATE } from './fixtures/analytics.ts';

test('web vitals allowlist keeps only metric values and reduced page fields', () => {
  const clean = analyticsConfig(key).before_send({
    event: '$web_vitals',
    properties: {
      $current_url: `https://user:secret@recordings.invalid/guides/page.html?q=${encoded}#${encoded}`,
      $host: PRIVATE,
      $pathname: PRIVATE,
      $web_vitals_CLS_value: 0.05,
      $web_vitals_FCP_value: -1,
      $web_vitals_INP_value: NaN,
      $web_vitals_LCP_event: { element: PRIVATE, url: PRIVATE },
      $web_vitals_LCP_value: 1_234.5,
      $web_vitals_TTFB_value: 10,
      query: PRIVATE,
    },
    uuid: attempt,
  });
  assert.deepEqual(clean, {
    event: '$web_vitals',
    properties: {
      $current_url: 'https://recordings.invalid/guides/page.html',
      $geoip_disable: true,
      $host: 'recordings.invalid',
      $lib: 'web',
      $pathname: '/guides/page.html',
      $process_person_profile: false,
      $web_vitals_CLS_value: 0.05,
      $web_vitals_LCP_value: 1_234.5,
      analytics_schema_version: 3,
      service: 'recordings-listing',
      token: key,
    },
    uuid: attempt,
  });
  for (const properties of [
    { $current_url: 'https://recordings.invalid/' },
    {
      $current_url: 'https://recordings.invalid/',
      $web_vitals_LCP_value: '1',
    },
    { $current_url: 'not a url', $web_vitals_LCP_value: 1 },
  ]) {
    assert.equal(
      analyticsConfig(key).before_send({
        event: '$web_vitals',
        properties,
        uuid: attempt,
      }),
      null,
    );
  }
});

test('config enables core web vitals without network timing or attribution', () => {
  assert.deepEqual(analyticsConfig(key).capture_performance, {
    network_timing: false,
    web_vitals: true,
    web_vitals_attribution: false,
  });
  assert.equal(analyticsConfig(key).disable_external_dependency_loading, true);
});
