/* eslint-disable camelcase -- PostHog property names are snake_case. */

// Uncaught browser errors, reported by type and code location only, and the
// kind of site a visit came from. Messages and referrers are never sent.

const ERROR_TYPE = /^[$A-Z_a-z][\w$]{0,63}$/u;
const FUNCTION_NAME = /^[$A-Z_a-z][\w$.]{0,127}$/u;
const FUNCTION_PREFIX = /^(?:async |new )+/u;
const LOCATION =
  /^(?<url>https?:\/\/[^\s()]+):(?<line>\d{1,7}):(?<column>\d{1,7})$/u;
const WEB_URL = /^https?:\/\//u;
// Where the build puts this site's scripts.
const SCRIPT_PATH = /^\/assets\/.+\.js$/u;
const V8_FRAME = /^\s+at /u;
const HEADER_NAME = /^[^:]+: $/u;
// `index-B1c2D3e4.js` (Vite) or `theme.B1c2D3e4.js` (VitePress).
const BUILD_HASH = /[.-][\w-]{8}(?=\.(?:lean\.)?js$)/u;
const RESIZE_OBSERVER = 'ResizeObserver loop';
const MAX_FRAMES = 30;
const MAX_EXCEPTIONS = 10;

type ErrorSource = Pick<Window, 'addEventListener' | 'removeEventListener'>;
type Exception = {
  mechanism: { handled: false; synthetic: false };
  stacktrace?: { frames: Frame[]; type: 'raw' };
  type: string;
  value: 'Redacted';
};
type Frame = {
  colno: number;
  filename: string;
  function: string;
  in_app: true;
  lineno: number;
  platform: 'web:javascript';
};
type ObserveOptions = { origin?: string; source?: ErrorSource };
type Properties = Record<string, unknown>;

const isRecord = (value: unknown): value is Properties =>
  typeof value === 'object' && value !== null;

const isPosition = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const pageOrigin = (): string =>
  typeof location === 'undefined' ? '' : location.origin;

// Origin and path of a built script of this site; undefined for anything else.
const ownFile = (value: unknown, origin: string): string | undefined => {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return WEB_URL.test(value) &&
      url.origin === origin &&
      SCRIPT_PATH.test(url.pathname)
      ? url.origin + url.pathname
      : undefined;
  } catch {
    return undefined;
  }
};

const safeFrame = (input: unknown, origin: string): Frame | undefined => {
  if (!isRecord(input)) return undefined;
  const filename = ownFile(input['filename'], origin);
  const { colno, function: name, lineno } = input;
  if (filename === undefined || !isPosition(lineno) || !isPosition(colno))
    return undefined;
  return {
    colno,
    filename,
    function: typeof name === 'string' && FUNCTION_NAME.test(name) ? name : '?',
    in_app: true,
    lineno,
    platform: 'web:javascript',
  };
};

const safeFrames = (frames: unknown[], origin: string): Frame[] =>
  frames
    .map((frame) => safeFrame(frame, origin))
    .filter((frame) => frame !== undefined)
    .slice(-MAX_FRAMES);

// The function name and location of `at name (url:1:2)` or `at url:1:2` (V8),
// `name@url:1:2` or `url:1:2` (Firefox, Safari).
const splitLine = (line: string): [string, string] => {
  if (line.startsWith('at ')) {
    const call = line.slice(3).replace(FUNCTION_PREFIX, '');
    const open = call.lastIndexOf(' (');
    return open !== -1 && call.endsWith(')')
      ? [call.slice(0, open), call.slice(open + 2, -1)]
      : ['', call];
  }
  // A colon before the `@` means that it belongs to a URL.
  const at = line.indexOf('@');
  return at === -1 || line.slice(0, at).includes(':')
    ? ['', line]
    : [line.slice(0, at), line.slice(at + 1)];
};

const parseLine = (value: string): Properties | undefined => {
  const [name, place] = splitLine(value.trim());
  const groups = LOCATION.exec(place)?.groups;
  return (
    groups && {
      colno: Number(groups['column']),
      filename: groups['url'],
      function: name,
      lineno: Number(groups['line']),
    }
  );
};

// The frame lines of a stack. V8 starts one with `Name: message`, which must
// never be read as frames, so a V8 stack is only used below a header that holds
// exactly this message. Firefox and Safari write no header.
const frameLines = (stack: string, message: unknown): string[] => {
  const lines = stack.split('\n');
  const [first = ''] = lines;
  if (!first.includes(': ') && lines.every((line) => !V8_FRAME.test(line)))
    return lines;
  if (typeof message !== 'string') return [];
  const height = message.split('\n').length;
  const header = lines.slice(0, height).join('\n');
  const name = header.slice(0, header.length - message.length);
  const isExact =
    message === ''
      ? !header.includes(': ') && !V8_FRAME.test(header)
      : header.endsWith(message) && (name === '' || HEADER_NAME.test(name));
  return isExact
    ? lines.slice(height).filter((line) => V8_FRAME.test(line))
    : [];
};

const errorType = (name: unknown): string =>
  typeof name === 'string' && ERROR_TYPE.test(name) ? name : 'Error';

const exceptionOf = (type: string, frames?: Frame[]): Exception => ({
  mechanism: { handled: false, synthetic: false },
  ...(frames && { stacktrace: { frames, type: 'raw' } }),
  type,
  value: 'Redacted',
});

// Undefined for an error raised outside this site's scripts (an extension).
const describeError = (error: Error, origin: string): Exception | undefined => {
  const { message, name, stack } = error;
  const type = errorType(name);
  if (typeof stack !== 'string' || stack === '') return exceptionOf(type);
  const calls: unknown[] = [];
  // PostHog lists the oldest call first; a stack starts at the newest one.
  for (const line of frameLines(stack, message)) calls.unshift(parseLine(line));
  const frames = safeFrames(calls, origin);
  return frames.length > 0 ? exceptionOf(type, frames) : undefined;
};

const fingerprintOf = (service: string, exception: Exception): string => {
  const newest = exception.stacktrace?.frames.at(-1);
  if (!newest) return `${service}:${exception.type}`;
  const file = newest.filename.split('/').at(-1) ?? '';
  return [
    service,
    exception.type,
    file.replace(BUILD_HASH, ''),
    newest.function,
  ].join(':');
};

// Tells apart the errors of one page load, also within one function.
const throwSiteOf = ({ stacktrace, type }: Exception): string => {
  const newest = stacktrace?.frames.at(-1);
  return newest
    ? [type, newest.filename, newest.lineno, newest.colno].join(':')
    : type;
};

// Rebuilds the exception from known fields; null drops the event.
export const exceptionDimensions = (
  input: Properties,
  service: string,
  origin = pageOrigin(),
): null | Properties => {
  const list = input['$exception_list'];
  const raw: unknown = Array.isArray(list) ? list[0] : undefined;
  if (!isRecord(raw)) return null;
  const { stacktrace } = raw;
  let frames: Frame[] | undefined;
  if (stacktrace !== undefined) {
    if (!isRecord(stacktrace) || !Array.isArray(stacktrace['frames']))
      return null;
    frames = safeFrames(stacktrace['frames'], origin);
    if (frames.length === 0) return null;
  }
  const exception = exceptionOf(errorType(raw['type']), frames);
  return {
    $exception_fingerprint: fingerprintOf(service, exception),
    $exception_list: [exception],
  };
};

const fromErrorEvent = (
  event: ErrorEvent,
  origin: string,
): Exception | undefined => {
  if (event.message.includes(RESIZE_OBSERVER)) return undefined;
  const error: unknown = event.error;
  const described =
    error instanceof Error ? describeError(error, origin) : undefined;
  if (described?.stacktrace) return described;
  // Without a usable stack, the browser still says where it was thrown, except
  // for a cross-origin error.
  const { colno, filename, lineno } = event;
  const frame = safeFrame({ colno, filename, lineno }, origin);
  if (!frame) return filename === '' ? described : undefined;
  const type = error instanceof Error ? errorType(error.name) : 'Error';
  return exceptionOf(type, [frame]);
};

// Reports uncaught errors: one per throw site and at most ten per page load.
export const observeErrors = (
  capture: (event: string, properties: Properties) => void,
  { origin = pageOrigin(), source = globalThis }: ObserveOptions = {},
): (() => void) => {
  const seen = new Set<string>();

  const report = (describe: () => Exception | undefined) => {
    try {
      const exception = describe();
      if (!exception || seen.size >= MAX_EXCEPTIONS) return;
      const throwSite = throwSiteOf(exception);
      if (seen.has(throwSite)) return;
      seen.add(throwSite);
      capture('$exception', { $exception_list: [exception] });
    } catch {
      // Reporting an error must never raise another one.
    }
  };
  const onError = (event: ErrorEvent) => {
    report(() => fromErrorEvent(event, origin));
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    report(() => {
      const reason: unknown = event.reason;
      return reason instanceof Error
        ? describeError(reason, origin)
        : exceptionOf('UnhandledRejection');
    });
  };

  source.addEventListener('error', onError);
  source.addEventListener('unhandledrejection', onRejection);
  return () => {
    source.removeEventListener('error', onError);
    source.removeEventListener('unhandledrejection', onRejection);
  };
};

// Checked in order: Gemini is AI although google.com is a search engine.
const REFERRER_DOMAINS = [
  ['internal', ['finki-hub.com']],
  ['finki', ['finki.ukim.mk']],
  ['discord', ['discord.com', 'discord.gg', 'discordapp.com']],
  [
    'ai',
    [
      'chat.mistral.ai',
      'chatgpt.com',
      'claude.ai',
      'copilot.microsoft.com',
      'deepseek.com',
      'gemini.google.com',
      'grok.com',
      'openai.com',
      'perplexity.ai',
    ],
  ],
  [
    'search',
    [
      'bing.com',
      'duckduckgo.com',
      'ecosia.org',
      'kagi.com',
      'qwant.com',
      'search.brave.com',
      'search.yahoo.com',
      'startpage.com',
      'yandex.com',
      'yandex.ru',
    ],
  ],
  [
    'social',
    [
      'facebook.com',
      'instagram.com',
      'linkedin.com',
      'lnkd.in',
      'messenger.com',
      'reddit.com',
      't.co',
      't.me',
      'threads.com',
      'threads.net',
      'tiktok.com',
      'twitter.com',
      'x.com',
      'youtube.com',
    ],
  ],
] as const;
// Exact hosts, so Classroom or Gmail do not count as a search.
const GOOGLE_SEARCH = /^(?:w{3}\.)?google\.(?:[a-z]{2,3}|com?\.[a-z]{2})$/u;

// How the SDK marks a pageview made by the site's own router.
const NAVIGATION_TYPES: ReadonlySet<unknown> = new Set([
  'popstate',
  'pushState',
  'replaceState',
]);

export const referrerKind = (
  referrer = typeof document === 'undefined' ? '' : document.referrer,
): string => {
  if (referrer === '') return 'direct';
  let host: string;
  try {
    host = new URL(referrer).hostname;
  } catch {
    return 'other';
  }
  if (GOOGLE_SEARCH.test(host)) return 'search';
  const match = REFERRER_DOMAINS.find(([, domains]) =>
    domains.some((domain) => host === domain || host.endsWith(`.${domain}`)),
  );
  return match?.[0] ?? 'other';
};

// A pageview made inside the site did not come from the document's referrer.
export const pageviewReferrerKind = (navigationType: unknown): string =>
  NAVIGATION_TYPES.has(navigationType) ? 'internal' : referrerKind();
