import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  exceptionDimensions,
  observeErrors,
  pageviewReferrerKind,
  referrerKind,
} from '../.vitepress/theme/browser-telemetry.ts';

const ORIGIN = 'https://app.finki-hub.com';
const FILE = `${ORIGIN}/assets/index-B1c2D3e4.js`;

const errorWith = (stack: string, message = 'secret') => {
  const error = new Error(message);
  Object.defineProperties(error, {
    name: { value: 'TypeError' },
    stack: { value: stack },
  });
  return error;
};

const framesOf = (event: unknown) =>
  (
    event as {
      $exception_list: Array<{
        stacktrace: { frames: Array<Record<string, unknown>> };
      }>;
    }
  ).$exception_list[0]?.stacktrace.frames.map((frame) => [
    frame['function'],
    frame['filename'],
    frame['lineno'],
    frame['colno'],
  ]);

const observe = () => {
  const events: Array<Record<string, unknown>> = [];
  const listeners = new Map<string, (event: unknown) => void>();
  const stop = observeErrors(
    (event, properties) => {
      events.push({ event, ...properties });
    },
    {
      origin: ORIGIN,
      source: {
        addEventListener: (type: string, listener: unknown) => {
          listeners.set(type, listener as (event: unknown) => void);
        },
        removeEventListener: (type: string) => {
          listeners.delete(type);
        },
      },
    },
  );
  return {
    events,
    fail: (error: unknown, extra = {}) => {
      listeners.get('error')?.({ error, filename: '', message: '', ...extra });
    },
    listeners,
    reject: (reason: unknown) => {
      listeners.get('unhandledrejection')?.({ reason });
    },
    stop,
  };
};

describe('observeErrors', () => {
  it('reports the type and own frames, oldest first, without the message', () => {
    const { events, fail } = observe();
    fail(
      errorWith(
        [
          'TypeError: secret',
          `    at save (${FILE}?q=secret:1:20)`,
          '    at chrome-extension://abc/content.js:3:4',
          `    at async run (${FILE}:5:6)`,
        ].join('\n'),
      ),
    );

    assert.deepEqual(events, [
      {
        $exception_list: [
          {
            mechanism: { handled: false, synthetic: false },
            stacktrace: {
              frames: [
                {
                  colno: 6,
                  filename: FILE,
                  function: 'run',
                  in_app: true,
                  lineno: 5,
                  platform: 'web:javascript',
                },
                {
                  colno: 20,
                  filename: FILE,
                  function: 'save',
                  in_app: true,
                  lineno: 1,
                  platform: 'web:javascript',
                },
              ],
              type: 'raw',
            },
            type: 'TypeError',
            value: 'Redacted',
          },
        ],
        event: '$exception',
      },
    ]);
    assert.ok(!JSON.stringify(events).includes('secret'));
  });

  it('parses Firefox and Safari stacks', () => {
    const { events, reject } = observe();
    reject(errorWith(`save@${FILE}:1:20\n${FILE}:5:6\n[native code]`));

    assert.ok(JSON.stringify(events).includes('"function":"save"'));
    assert.ok(JSON.stringify(events).includes('"lineno":5'));
  });

  it('ignores extensions, cross-origin scripts and ResizeObserver loops', () => {
    const { events, fail, reject } = observe();
    fail(errorWith('TypeError: secret\n    at chrome-extension://a/b.js:1:2'));
    fail(
      errorWith(`TypeError: secret\n    at f (${ORIGIN}.evil.test/a.js:1:2)`),
    );
    fail(undefined, { message: 'Script error.' });
    fail(undefined, {
      filename: FILE,
      message: 'ResizeObserver loop limit exceeded',
    });
    reject(errorWith('Error: secret\n    at moz-extension://a/b.js:1:2'));

    assert.deepEqual(events, []);
  });

  it('reports a rejection that is not an error by type only', () => {
    const { events, reject } = observe();
    reject({ secret: true });

    assert.deepEqual(events, [
      {
        $exception_list: [
          {
            mechanism: { handled: false, synthetic: false },
            type: 'UnhandledRejection',
            value: 'Redacted',
          },
        ],
        event: '$exception',
      },
    ]);
  });

  it('keeps frames that contain the message', () => {
    const { events, fail } = observe();
    const stack = `httpSave@${FILE}:1:20\nrun@${FILE}:5:6`;
    for (const message of ['assets', 'httpSave', FILE]) {
      const { events: own, fail: failOwn } = observe();
      failOwn(errorWith(stack, message));
      assert.deepEqual(framesOf(own[0]), [
        ['run', FILE, 5, 6],
        ['httpSave', FILE, 1, 20],
      ]);
    }
    fail(errorWith(`TypeError: a\n    at httpRequest (${FILE}:1:2)`, 'a'));

    assert.deepEqual(framesOf(events[0]), [['httpRequest', FILE, 1, 2]]);
  });

  it('never reads a frame from the message', () => {
    const { events, fail } = observe();
    const message = `a\n    at secret (${FILE}:1:2)`;
    fail(errorWith(`Error: ${message}\n    at f (${FILE}:3:4)`, message));

    assert.deepEqual(framesOf(events[0]), [['f', FILE, 3, 4]]);
  });

  it('gives anonymous functions no name', () => {
    const { events, fail } = observe();
    fail(errorWith(`Error: secret\n    at async ${FILE}:1:2`));

    assert.deepEqual(framesOf(events[0]), [['?', FILE, 1, 2]]);
  });

  for (const line of [
    `at f (https://a.test/b.js?u=${FILE}:1:2)`,
    `at https://a.test/b.js?u=${FILE}:1:2`,
    `f@https://a.test/b.js?u=${FILE}:1:2`,
    `https://a.test/@${FILE}:1:2`,
    `at f (${ORIGIN}/courses/secret:1:2)`,
    `at eval (eval at f (${FILE}:1:2), <anonymous>:1:1)`,
  ])
    it(`ignores ${line}`, () => {
      const { events, fail } = observe();
      fail(errorWith(line));

      assert.deepEqual(events, []);
    });

  it('sends a repeated error once, also within one function', () => {
    const { events, fail } = observe();
    for (const column of [1, 1, 2, 1])
      fail(errorWith(`Error: secret\n    at f (${FILE}:1:${String(column)})`));

    assert.equal(events.length, 2);
  });

  it('sends ten different errors per page load, until stopped', () => {
    const { events, fail, listeners, stop } = observe();
    for (let index = 0; index < 20; index += 1)
      fail(errorWith(`Error: secret\n    at f (${FILE}:${String(index)}:2)`));

    assert.equal(events.length, 10);

    stop();

    assert.equal(listeners.size, 0);
  });

  it('never throws', () => {
    const { events, fail } = observe();
    const hostile = new Error('secret');
    Object.defineProperty(hostile, 'stack', {
      get: () => {
        throw new Error('trap');
      },
    });

    assert.doesNotThrow(() => {
      fail(hostile);
    });
    assert.deepEqual(events, []);
  });
});

const exception = (frame: Record<string, unknown>) => ({
  $exception_list: [
    {
      extra: 'secret',
      stacktrace: { frames: [frame], type: 'raw' },
      type: 'TypeError',
      value: 'secret',
    },
  ],
  secret: 'secret',
});

describe('exceptionDimensions', () => {
  it('rebuilds the exception and its fingerprint without the build hash', () => {
    const result = exceptionDimensions(
      exception({
        colno: 2,
        context_line: 'secret',
        filename: `${FILE}?q=secret#secret`,
        function: 'secret value',
        lineno: 1,
      }),
      'app',
      ORIGIN,
    );

    assert.deepEqual(result, {
      $exception_fingerprint: 'app:TypeError:index.js:?',
      $exception_list: [
        {
          mechanism: { handled: false, synthetic: false },
          stacktrace: {
            frames: [
              {
                colno: 2,
                filename: FILE,
                function: '?',
                in_app: true,
                lineno: 1,
                platform: 'web:javascript',
              },
            ],
            type: 'raw',
          },
          type: 'TypeError',
          value: 'Redacted',
        },
      ],
    });
  });

  for (const filename of [
    `https://a.test/b.js?u=${FILE}`,
    `blob:${FILE}`,
    `${ORIGIN}/courses/secret`,
    `${ORIGIN}/secret.js`,
    `${ORIGIN}/assets/data.json`,
  ])
    it(`drops an exception located in ${filename}`, () => {
      assert.equal(
        exceptionDimensions(
          exception({ colno: 1, filename, lineno: 1 }),
          'app',
          ORIGIN,
        ),
        null,
      );
    });

  it('drops events without a usable exception', () => {
    const foreign = { colno: 1, filename: 'https://a.test/b.js', lineno: 1 };

    assert.equal(exceptionDimensions({}, 'app', ORIGIN), null);
    assert.equal(
      exceptionDimensions({ $exception_list: ['x'] }, 'app', ORIGIN),
      null,
    );
    assert.equal(exceptionDimensions(exception(foreign), 'app', ORIGIN), null);
  });

  it('replaces an unsafe type', () => {
    assert.equal(
      exceptionDimensions(
        { $exception_list: [{ type: 'secret value' }] },
        'app',
        ORIGIN,
      )?.['$exception_fingerprint'],
      'app:Error',
    );
  });
});

describe('referrerKind', () => {
  for (const [referrer, kind] of [
    ['', 'direct'],
    ['https://finki-hub.com/', 'internal'],
    ['https://courses.finki-hub.com/?q=secret', 'internal'],
    ['https://finki.ukim.mk/', 'finki'],
    ['https://courses.finki.ukim.mk/', 'finki'],
    ['https://discord.com/channels/1', 'discord'],
    ['https://www.google.com/', 'search'],
    ['https://www.google.com.mk/', 'search'],
    ['https://classroom.google.com/', 'other'],
    ['https://gemini.google.com/', 'ai'],
    ['https://l.facebook.com/', 'social'],
    ['https://notfinki-hub.com/', 'other'],
    ['https://finki-hub.com.evil.test/', 'other'],
    ['not a url', 'other'],
  ] as const) {
    it(`maps ${referrer} to ${kind}`, () => {
      assert.equal(referrerKind(referrer), kind);
    });
  }
});

describe('pageviewReferrerKind', () => {
  it('counts in-app navigation as internal', () => {
    assert.equal(pageviewReferrerKind('pushState'), 'internal');
    assert.equal(pageviewReferrerKind(undefined), 'direct');
  });
});

describe('native V8 stacks', () => {
  it('never reads a message as a frame', () => {
    const { events, fail } = observe();
    const message = `x\n    at secret (${FILE}:1:1)`;
    const CustomError = class extends Error {};
    Object.defineProperty(CustomError.prototype, 'name', {
      value: 'Custom Error',
    });
    const named = new CustomError(message);
    const changed = new Error(message);
    // V8 writes the header when the error is made.
    assert.ok(changed.stack?.includes('at secret'));
    changed.message = 'changed';
    fail(named);
    fail(changed);
    fail(errorWith(`yx\n    at secret (${FILE}:1:1)`, 'x'));

    assert.deepEqual(events, []);
  });

  it('uses the event location for an error without a usable stack', () => {
    const { events, fail } = observe();
    const place = { colno: 3, filename: FILE };
    fail(errorWith(''), { ...place, lineno: 1 });
    fail(errorWith(''), { ...place, lineno: 2 });
    fail('thrown text', { ...place, lineno: 3 });
    fail(errorWith(''), {
      ...place,
      filename: 'https://cdn.example/assets/app.js',
      lineno: 4,
    });

    assert.equal(events.length, 3);
  });

  it('ignores a page URL inside a foreign location', () => {
    const { events, fail } = observe();
    fail(errorWith(`blob:https://x.example/a@${FILE}:1:2`));
    fail(errorWith(`moz-extension://a/b.js?u=@${FILE}:1:2`));

    assert.deepEqual(events, []);
  });
});
