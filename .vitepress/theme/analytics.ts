import type { CaptureResult, PostHogConfig } from 'posthog-js';

import {
  exceptionDimensions,
  observeErrors,
  pageviewReferrerKind,
} from './browser-telemetry.ts';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const buildRevisionPattern = /^[0-9a-f]{40}$/u;
const versionPattern = /^\d+\.\d+\.\d+$/u;

const UUID = uuidPattern;
const WEB_VITALS = ['CLS', 'FCP', 'INP', 'LCP'];
const SERVICE = 'recordings-listing';
const MAX_STRING_LENGTH = 64;
const SDK_STRINGS = ['$browser', '$device_type', '$os'];
const EVENTS = new Set([
  '$exception',
  '$pageview',
  '$web_vitals',
  'catalog_search',
  'favorite_toggled',
  'learnify_clicked',
  'result_clicked',
  'search_results_updated',
  'search_zero_results',
]);
const revision =
  typeof __APP_REVISION__ === 'undefined' ? undefined : __APP_REVISION__;

export type CaptureEvent = (
  event: EventName,
  properties: EventProperties,
  timestamp?: Date,
) => void;

export type CaptureSearchEvent = (
  event: SearchEventName,
  properties: SearchProperties,
  timestamp?: Date,
) => void;

export type SearchEventName =
  | 'catalog_search'
  | 'result_clicked'
  | 'search_results_updated'
  | 'search_zero_results';

export type SearchProperties = {
  position?: number;
  result_count?: number;
  search_id?: string;
  search_pending?: boolean;
};

type AnalyticsInput = {
  [key: string]: unknown;
  event: string;
  properties?: Record<string, unknown>;
  timestamp?: unknown;
  uuid?: unknown;
};
type AnalyticsSdk = {
  capture: (
    event: string,
    properties: EventProperties,
    options?: { timestamp?: Date },
  ) => unknown;
  init: (key: string, config: Partial<PostHogConfig>) => unknown;
};

type EventName =
  '$exception' | 'favorite_toggled' | 'learnify_clicked' | SearchEventName;
type EventProperties = SearchProperties & {
  $exception_list?: unknown;
  favorited?: boolean;
};
const copyIdentifiers = (
  input: Record<string, unknown>,
  properties: Record<string, unknown>,
) => {
  for (const field of [
    'distinct_id',
    '$device_id',
    '$session_id',
    '$window_id',
    'search_id',
  ]) {
    if (typeof input[field] === 'string' && UUID.test(input[field]))
      properties[field] = input[field];
  }
};

const copyCounts = (
  event: string,
  input: Record<string, unknown>,
  properties: Record<string, unknown>,
) => {
  for (const field of [
    'result_count',
    ...(event === 'result_clicked' ? ['position'] : []),
  ]) {
    const value = input[field];
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
      properties[field] = value;
  }
};

// Only the metric values: the `_event` objects carry URLs and DOM targets.
const copyWebVitals = (
  input: Record<string, unknown>,
  properties: Record<string, unknown>,
) => {
  let found = false;
  for (const metric of WEB_VITALS) {
    const key = `$web_vitals_${metric}_value`;
    const value = input[key];
    if (!(typeof value === 'number' && Number.isFinite(value) && value >= 0)) {
      continue;
    }

    properties[key] = value;
    found = true;
  }
  return found;
};

// Reduces the SDK's page URL to origin and pathname: no query, hash or credentials.
const pageProperties = (url: unknown): null | Record<string, string> => {
  if (typeof url !== 'string') return null;
  try {
    const { host, pathname, protocol } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    return {
      $current_url: `${protocol}//${host}${pathname}`,
      $host: host,
      $pathname: pathname,
    };
  } catch {
    return null;
  }
};

const copyDevice = (
  input: Record<string, unknown>,
  properties: Record<string, unknown>,
) => {
  for (const field of SDK_STRINGS) {
    const value = input[field];
    if (
      typeof value === 'string' &&
      value.length > 0 &&
      value.length <= MAX_STRING_LENGTH
    )
      properties[field] = value;
  }
};

// Fields specific to each allowed event; false drops an event that lacks them.
const copyEventFields = (
  event: string,
  input: Record<string, unknown>,
  properties: Record<string, unknown>,
) => {
  if (event === '$pageview' || event === '$web_vitals') {
    const page = pageProperties(input['$current_url']);
    if (page === null) return false;
    Object.assign(properties, page);
    if (event === '$web_vitals') return copyWebVitals(input, properties);
    properties['referrer_kind'] = pageviewReferrerKind(
      input['navigation_type'],
    );
    return true;
  }
  if (event === '$exception') {
    const exception = exceptionDimensions(input, SERVICE);
    if (exception === null) return false;
    Object.assign(properties, exception);
    return true;
  }
  if (event === 'learnify_clicked') return true;
  if (event === 'favorite_toggled') {
    if (typeof input['favorited'] !== 'boolean') return false;
    properties['favorited'] = input['favorited'];
    return true;
  }
  copyCounts(event, input, properties);
  if (
    event === 'result_clicked' &&
    typeof input['search_pending'] === 'boolean'
  )
    properties['search_pending'] = input['search_pending'];
  return true;
};

const ignoreCapture: CaptureEvent = () => {};

// Reconstruct both levels: SDK defaults, persisted properties and caller-supplied
// nested objects must never become an accidental expansion of this contract.
export const analyticsConfig = (
  key: string,
  host = 'https://eu.i.posthog.com',
) => ({
  advanced_disable_feature_flags: true,
  advanced_disable_flags: true,
  advanced_disable_toolbar_metrics: true,
  api_host: host,
  autocapture: false,
  before_send(event: AnalyticsInput | null) {
    if (!event || !EVENTS.has(event.event)) return null;
    const input = event.properties ?? {};
    const properties: Record<string, unknown> = {
      $geoip_disable: true,
      $lib: 'web',
      $process_person_profile: false,
      analytics_schema_version: 3,
      service: SERVICE,
      token: key,
    };
    copyIdentifiers(input, properties);
    if (
      typeof input['$lib_version'] === 'string' &&
      versionPattern.test(input['$lib_version'])
    )
      properties['$lib_version'] = input['$lib_version'];
    copyDevice(input, properties);
    if (!copyEventFields(event.event, input, properties)) return null;
    if (typeof revision === 'string' && buildRevisionPattern.test(revision))
      properties['app_revision'] = revision;
    const clean: {
      event: string;
      properties: Record<string, unknown>;
      timestamp?: Date;
      uuid?: string;
    } = { event: event.event, properties };
    if (typeof event.uuid === 'string' && UUID.test(event.uuid))
      clean.uuid = event.uuid;
    if (
      event.timestamp instanceof Date &&
      Number.isFinite(event.timestamp.getTime())
    )
      clean.timestamp = event.timestamp;
    return clean;
  },
  capture_dead_clicks: false,
  capture_exceptions: false,
  capture_heatmaps: false,
  capture_pageleave: false,
  capture_pageview: 'history_change' as const,
  capture_performance: {
    network_timing: false,
    web_vitals: true,
    web_vitals_attribution: false,
  },
  disable_capture_url_hashes: true,
  disable_conversations: true,
  disable_external_dependency_loading: true,
  disable_product_tours: true,
  disable_scroll_properties: true,
  disable_session_recording: true,
  disable_surveys: true,
  disable_web_experiments: true,
  enable_recording_console_log: false,
  logs: { beforeSend: () => null, captureConsoleLogs: false },
  metrics: { beforeSend: () => null, network: false },
  opt_in_site_apps: false,
  // Page memory only: no cookies or localStorage, so visits are not linked.
  persistence: 'memory' as const,
  person_profiles: 'never' as const,
  rageclick: false,
  remote_config_refresh_interval_ms: 0,
  respect_dnt: true,
  save_campaign_params: false,
  save_referrer: false,
});
export const initAnalytics = (
  sdk: AnalyticsSdk,
  key: string,
  host?: string,
): CaptureEvent => {
  if (!key) return ignoreCapture;
  try {
    const config = analyticsConfig(key, host);
    sdk.init(key, {
      ...config,
      before_send(event) {
        const clean = config.before_send({ ...event });
        // The SDK supplies a generated UUID. Discard malformed envelopes rather
        // than returning a value that violates its required UUID contract.
        return clean?.uuid
          ? ({ ...clean, uuid: clean.uuid } satisfies CaptureResult)
          : null;
      },
    });
    return (event, properties, timestamp) => {
      try {
        sdk.capture(event, properties, timestamp ? { timestamp } : undefined);
      } catch {
        /* Analytics must not interrupt navigation. */
      }
    };
  } catch {
    return ignoreCapture;
  }
};
// Events captured before the SDK loads wait here, keeping their capture time.
// The cap bounds memory if loading stalls.
const MAX_QUEUED_EVENTS = 50;

export const loadAnalytics = (
  load: () => Promise<AnalyticsSdk>,
  key: string,
  host?: string,
): CaptureEvent => {
  if (!key) return ignoreCapture;
  let capture: CaptureEvent | undefined;
  const queue: Array<[EventName, EventProperties, Date]> = [];
  const start = async () => {
    try {
      capture = initAnalytics(await load(), key, host);
    } catch {
      capture = ignoreCapture;
    }
    for (const [event, properties, timestamp] of queue.splice(0))
      capture(event, properties, timestamp);
  };
  void start();
  return (event, properties) => {
    if (capture) {
      capture(event, properties);
      return;
    }
    if (queue.length >= MAX_QUEUED_EVENTS) queue.shift();
    // eslint-disable-next-line unicorn/prefer-temporal -- The SDK accepts a Date timestamp.
    queue.push([event, properties, new Date()]);
  };
};

export const resolveBuildRevision = (
  env: Record<string, string | undefined>,
) => {
  const pagesRevision = env['CF_PAGES_COMMIT_SHA'];
  const githubRevision =
    env['GITHUB_ACTIONS'] === 'true' ? env['GITHUB_SHA'] : undefined;
  const value =
    typeof pagesRevision === 'string' && pagesRevision.length > 0
      ? pagesRevision
      : githubRevision;
  return typeof value === 'string' && buildRevisionPattern.test(value)
    ? value
    : undefined;
};

// Reports errors and Learnify callout clicks; favorites are captured where
// they are toggled.
export const attachPageAnalytics = (capture: CaptureEvent): (() => void) => {
  const stopErrors = observeErrors((_event, properties) => {
    capture('$exception', properties);
  }, SERVICE);
  const click = (event: MouseEvent) => {
    // Primary clicks, and middle clicks that open a new tab.
    if (event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
    if (
      event.target instanceof Element &&
      event.target.closest('a[data-learnify-callout]')
    )
      capture('learnify_clicked', {});
  };
  document.addEventListener('click', click);
  document.addEventListener('auxclick', click);
  return () => {
    stopErrors();
    document.removeEventListener('click', click);
    document.removeEventListener('auxclick', click);
  };
};
