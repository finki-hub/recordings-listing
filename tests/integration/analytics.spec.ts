import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';

import type { Transport, WireEvent } from '../wire-types.ts';

import { required } from '../helpers.ts';
import {
  collectErrors,
  isolateNetwork,
  math,
  oop,
  openSearch,
  originalStar,
  readyResults,
} from './helpers.ts';

const mathRoutePattern = /matematika-1\.html$/u;
const oopRoutePattern = /objektno-orientirano-programiranje\.html#/u;
const pathPattern = /^\/courses\/[^?#]+\.html$/u;
const uuidPattern = /^[0-9a-f-]{36}$/u;
const webVitalsValuePattern = /^\$web_vitals_(?:CLS|FCP|INP|LCP)_value$/u;
const versionPattern = /^\d+\.\d+\.\d+$/u;
const analyticsEndpointPattern = /^http:\/\/127\.0\.0\.1:4188\/e\//u;

// Core Web Vitals report whenever the browser settles a metric, so they may
// or may not arrive; when they do, they carry only metric values.
const expectWebVitalsOnlyMetrics = (events: WireEvent[]) => {
  const vitals = events.filter((event) => event.event === '$web_vitals');
  for (const vital of vitals) {
    expect(vital.properties['$host']).toBe('127.0.0.1:4187');
    const metrics = Object.entries(vital.properties).filter(([name]) =>
      name.startsWith('$web_vitals_'),
    );
    for (const [name, value] of metrics) {
      expect(name).toMatch(webVitalsValuePattern);
      expect(typeof value === 'number' && value >= 0).toBe(true);
    }
  }
};

const persistedNames = async (context: BrowserContext, page: Page) => {
  const cookies = await context.cookies();
  const stored = await page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);
  return [...cookies.map(({ name }) => name), ...stored].filter((name) =>
    name.startsWith('ph_'),
  );
};

test('real modal emits private-safe installed SDK wire with settled keyboard-click linkage', async ({
  context,
  page,
}) => {
  const assetsDir = new URL('../../.vitepress/dist/assets/', import.meta.url);
  const files = await readdir(assetsDir, { recursive: true });
  const assets = files.filter((name) => name.endsWith('.js'));
  const bundles = await Promise.all(
    assets.map((name) =>
      readFile(new URL(name.replaceAll('\\', '/'), assetsDir), 'utf8'),
    ),
  );
  const builtJavaScript = bundles.join('\n');
  for (const value of [
    'phc_integration_test_only',
    'http://127.0.0.1:4188',
    'catalog_search',
  ]) {
    expect(
      builtJavaScript.includes(value),
      `production bundle contains ${value}`,
    ).toBe(true);
  }
  const events: WireEvent[] = [];
  const wires: string[] = [];
  const transports: Transport[] = [];
  // The SDK intentionally drops webdriver/HeadlessChrome client-hint traffic.
  // Emulate a human browser's bot hints only; capture and transport stay real.
  await context.addInitScript(() => {
    Object.defineProperties(navigator, {
      userAgentData: { get: () => null },
      webdriver: { get: () => false },
    });
  });
  await isolateNetwork(context, { events, transports, wires });
  const errors = collectErrors(page);
  const sentinel = 'qzxv938472privatepersonqzxv938472';
  const encoded = encodeURIComponent(sentinel);
  await page.goto(`${oop}?integration-private=${encoded}#${encoded}`);
  let input = await openSearch(page);
  await input.fill(sentinel);
  await readyResults(page);
  await expect(page.locator('.VPLocalSearchBox .no-results')).toBeVisible();
  await expect
    .poll(
      () =>
        events.filter((event) => event.event === 'search_zero_results').length,
      { timeout: 15_000 },
    )
    .toBe(1);
  await page
    .getByRole('button', { exact: true, name: 'Исчисти пребарување' })
    .click();
  await expect(input).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.locator('.VPLocalSearchBox')).toHaveCount(0);
  input = await openSearch(page);
  await input.fill('oop');
  await readyResults(page);
  await expect(
    page.locator(`.VPLocalSearchBox .result[href^="${oop}"]`),
  ).toHaveCount(1);
  await expect
    .poll(
      () =>
        events.filter(
          (event) =>
            event.event === 'catalog_search' &&
            (event.properties.result_count ?? 0) > 0,
        ).length,
      { timeout: 15_000 },
    )
    .toBe(1);
  await input.press('Enter');
  await expect(page).toHaveURL(oopRoutePattern);
  await expect
    .poll(
      () => events.filter((event) => event.event === 'result_clicked').length,
      { timeout: 15_000 },
    )
    .toBe(1);

  // A hash-only result jump keeps the path, so only a real route change adds a pageview.
  await page.locator(`.VPSidebar a[href="${math}"]`).first().click();
  await expect(page).toHaveURL(mathRoutePattern);
  await expect
    .poll(() => events.filter((event) => event.event === '$pageview').length, {
      timeout: 15_000,
    })
    .toBe(2);
  const pageviews = events.filter((event) => event.event === '$pageview');
  expect(
    pageviews.map((event) => event.properties['$current_url']),
    'initial load and the client-side route change, without query or hash',
  ).toEqual([`http://127.0.0.1:4187${oop}`, `http://127.0.0.1:4187${math}`]);
  for (const pageview of pageviews) {
    expect(pageview.properties['$host']).toBe('127.0.0.1:4187');
    expect(pageview.properties['$pathname']).toMatch(pathPattern);
    expect('$referrer' in pageview.properties).toBe(false);
  }
  expectWebVitalsOnlyMetrics(events);
  const searchEvents = events.filter(
    (event) => event.event !== '$pageview' && event.event !== '$web_vitals',
  );
  const attempts = searchEvents.filter(
    (event) => event.event === 'catalog_search',
  );
  expect(attempts).toHaveLength(2);
  const successful = required(
    attempts.find((event) => (event.properties.result_count ?? 0) > 0),
  );
  const empty = required(
    attempts.find((event) => event.properties.result_count === 0),
  );
  const click = required(
    searchEvents.find((event) => event.event === 'result_clicked'),
  );
  expect(click.properties.search_id).toBe(successful.properties.search_id);
  expect(click.properties.search_pending).toBe(false);
  expect(click.properties.position).toBe(0);
  expect(click.properties.result_count).toBe(
    successful.properties.result_count,
  );
  expect(empty.properties.search_id).not.toBe(successful.properties.search_id);
  expect(
    required(
      searchEvents.find((event) => event.event === 'search_zero_results'),
    ).properties.search_id,
  ).toBe(empty.properties.search_id);
  for (const event of searchEvents) {
    expect(
      Object.keys(event).filter(
        (key) =>
          !['event', 'offset', 'properties', 'timestamp', 'uuid'].includes(key),
      ),
    ).toEqual([]);
    expect([
      'catalog_search',
      'search_results_updated',
      'search_zero_results',
      'result_clicked',
    ]).toContain(event.event);
    expect(event.properties.token).toBe('phc_integration_test_only');
    expect(event.properties.analytics_schema_version).toBe(3);
    expect(event.properties.service).toBe('recordings-listing');
    expect(event.properties.$process_person_profile).toBe(false);
    expect(event.properties).toMatchObject({
      $geoip_disable: true,
      $lib: 'web',
      $lib_version: expect.stringMatching(versionPattern),
    });
    expect(event.properties.search_id).toMatch(uuidPattern);
    expect(Number.isSafeInteger(event.properties.result_count)).toBe(true);
    expect(event.properties.result_count).toBeGreaterThanOrEqual(0);
    const allowed = new Set([
      '$browser',
      '$current_url',
      '$device_id',
      '$device_type',
      '$geoip_disable',
      '$host',
      '$lib',
      '$lib_version',
      '$os',
      '$pathname',
      '$process_person_profile',
      '$session_id',
      '$window_id',
      'analytics_schema_version',
      'app_revision',
      'distinct_id',
      'position',
      'result_count',
      'search_id',
      'search_pending',
      'service',
      'token',
    ]);
    expect(
      Object.keys(event.properties).filter((key) => !allowed.has(key)),
    ).toEqual([]);
  }
  expect(wires.length).toBeGreaterThan(0);
  expect(transports.some(({ compressed }) => compressed)).toBe(true);
  for (const { url } of transports)
    expect(url).toMatch(analyticsEndpointPattern);
  for (const wire of wires) {
    for (const privateValue of [
      sentinel,
      encoded,
      'integration-private',
      'example.test',
      'query',
      'result_id',
      '$set',
    ]) {
      expect(wire).not.toContain(privateValue);
    }
  }
  // Memory persistence: the SDK leaves no cookie or web storage behind.
  expect(await persistedNames(context, page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('errors, favorites and Learnify clicks reach the wire without content', async ({
  context,
  page,
}) => {
  const events: WireEvent[] = [];
  const wires: string[] = [];
  await context.addInitScript(() => {
    Object.defineProperties(navigator, {
      userAgentData: { get: () => null },
      webdriver: { get: () => false },
    });
  });
  await isolateNetwork(context, { events, transports: [], wires });
  await page.goto(oop);
  await originalStar(page, oop).click();
  // sourceURL makes the inline script look like one of the site's own chunks.
  const script = 'http://127.0.0.1:4187/assets/failing.B1c2D3e4.js';
  await page.addScriptTag({
    content: `setTimeout(function failingTask() { throw new RangeError('private-message'); }, 0);
//# sourceURL=${script}`,
  });
  await page.locator('a[data-learnify-callout]').click({ button: 'middle' });

  const sent = (name: string) =>
    events.find(({ event }) => event === name)?.properties;
  await expect
    .poll(
      () => ['favorite_toggled', 'learnify_clicked', '$exception'].filter(sent),
      { timeout: 15_000 },
    )
    .toEqual(['favorite_toggled', 'learnify_clicked', '$exception']);
  expect(sent('favorite_toggled')?.['favorited']).toBe(true);
  expect(sent('$exception')).toMatchObject({
    $exception_fingerprint:
      'recordings-listing:RangeError:failing.js:failingTask',
    $exception_list: [
      {
        stacktrace: {
          frames: [
            {
              filename: script,
              function: 'failingTask',
            },
          ],
        },
        type: 'RangeError',
        value: 'Redacted',
      },
    ],
  });
  expect(sent('$pageview')?.['referrer_kind']).toBe('direct');
  expect(wires.join('\n')).not.toContain('private-message');
});
