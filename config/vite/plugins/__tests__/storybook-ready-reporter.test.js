/**
 * @file Tests for the Storybook ready-box interception.
 */

import {
  interceptReadyBox,
  isReadyBox,
  parseReadyUrls,
  portFromUrl,
  requestedPortFromArgv,
} from '../../../../.storybook/ready-reporter.js';

/**
 * A realistic payload from Storybook's startup box.
 *
 * @type {string}
 */
const READY_BOX = `Storybook ready!

- Local:                http://localhost:6007/
- On your network:      http://192.168.1.25:6007/`;

const UNEXPOSED = 'run with --host <ip> to expose to local network';
const WITHOUT_HOST = READY_BOX.replace('http://192.168.1.25:6007/', UNEXPOSED);
const WITH_TWO_ADDRESSES =
  READY_BOX + '\n                        https://[fd00::1]:6007/';

/**
 * Build an ANSI SGR sequence.
 *
 * Constructed rather than written literally so the escape character stays out of
 * the source, where it is invisible and easy to delete by accident.
 *
 * @param {number} code - SGR parameter.
 * @returns {string} Escape sequence.
 */
const sgr = (code) => `${String.fromCharCode(27)}[${code}m`;

describe('ready box detection', () => {
  it('recognizes the startup box', () => {
    expect(isReadyBox(READY_BOX)).toBe(true);
  });

  it('recognizes it through ansi styling', () => {
    expect(isReadyBox(`${sgr(32)}Storybook ready!${sgr(39)}`)).toBe(true);
  });

  it('leaves every other boxed message alone', () => {
    // Storybook boxes migration notices and error summaries too. This exists to
    // unify one visual element, not to take over Storybook's output.
    expect(isReadyBox('Migration required: run npx storybook upgrade')).toBe(
      false,
    );
    expect(isReadyBox(undefined)).toBe(false);
  });
});

describe('ready box parsing', () => {
  it('extracts the local and network urls', () => {
    expect(parseReadyUrls(READY_BOX)).toEqual({
      local: 'http://localhost:6007/',
      network: ['http://192.168.1.25:6007/'],
    });
  });

  it('recognizes the unexposed network from the no-host box', () => {
    expect(parseReadyUrls(WITHOUT_HOST)).toEqual({
      local: 'http://localhost:6007/',
      networkUnexposed: true,
    });
  });

  it('extracts all network addresses through ANSI styling', () => {
    const styled = WITH_TWO_ADDRESSES.replace(
      /https?:\/\/[^\n]+/g,
      (url) => sgr(36) + url + sgr(39),
    );
    expect(parseReadyUrls(styled)).toEqual({
      local: 'http://localhost:6007/',
      network: ['http://192.168.1.25:6007/', 'https://[fd00::1]:6007/'],
    });
  });

  it('keeps network addresses separate from other allowed hosts', () => {
    const box =
      WITH_TWO_ADDRESSES +
      '\n- Other allowed hosts:  storybook.example.com, allowed.example.com';
    expect(parseReadyUrls(box)).toEqual({
      local: 'http://localhost:6007/',
      network: ['http://192.168.1.25:6007/', 'https://[fd00::1]:6007/'],
    });
  });

  it.each(['network unavailable', 'ftp://example.com/', 'http://[broken'])(
    'omits an unrecognized network value (%s)',
    (value) => {
      const box = READY_BOX.replace('http://192.168.1.25:6007/', value);
      expect(parseReadyUrls(box)).toEqual({
        local: 'http://localhost:6007/',
      });
    },
  );

  it('tolerates a box with no network row', () => {
    const urls = parseReadyUrls(
      'Storybook ready!\n\n- Local: http://localhost:6006/',
    );
    expect(urls).toEqual({ local: 'http://localhost:6006/' });
  });

  it('returns nothing useful for an unparseable payload', () => {
    expect(parseReadyUrls('Storybook ready!')).toEqual({});
    expect(parseReadyUrls(42)).toEqual({});
  });

  it('reads the port out of a url', () => {
    expect(portFromUrl('http://localhost:6007/')).toBe('6007');
    expect(portFromUrl('not a url')).toBeUndefined();
    expect(portFromUrl(undefined)).toBeUndefined();
  });
});

describe('requested port', () => {
  it('reads the short and long flags', () => {
    expect(requestedPortFromArgv(['node', 'sb', 'dev', '-p', '6006'])).toBe(
      '6006',
    );
    expect(requestedPortFromArgv(['node', 'sb', 'dev', '--port', '7000'])).toBe(
      '7000',
    );
    expect(requestedPortFromArgv(['node', 'sb', 'dev', '--port=7001'])).toBe(
      '7001',
    );
  });

  it('returns nothing when no port was requested', () => {
    expect(requestedPortFromArgv(['node', 'sb', 'dev'])).toBeUndefined();
    expect(requestedPortFromArgv(['node', 'sb', '-p'])).toBeUndefined();
    expect(requestedPortFromArgv(undefined)).toBeUndefined();
  });
});

describe('ready box interception', () => {
  /**
   * Build a fake Storybook logger with a recording box method.
   *
   * @returns {{logger: object, boxed: string[], lines: string[], infos: Array}} Harness.
   */
  function createHarness() {
    const boxed = [];
    const lines = [];
    const infos = [];
    const logger = {
      logBox: (message) => {
        boxed.push(message);
      },
      info: (...args) => infos.push(args),
    };

    return { logger, boxed, lines, infos };
  }

  it('replaces the ready box with the emulsify block', async () => {
    const { logger, boxed, lines } = createHarness();

    const installed = interceptReadyBox({
      logger,
      write: (line) => lines.push(line),
      colorEnabled: false,
      unicodeEnabled: true,
    });
    logger.logBox(READY_BOX);
    await Promise.resolve();

    expect(installed).toBe(true);
    expect(boxed).toEqual([]);

    const output = lines.join('\n');
    expect(lines.slice(0, 5)).toEqual([
      '',
      '  ── storybook ' + '─'.repeat(41),
      '',
      '  ✓ ready',
      '',
    ]);
    expect(lines.at(-1)).toContain('network');
    expect(output).toContain('http://localhost:6007/');
    expect(output).toContain('http://192.168.1.25:6007/');
    expect(output).not.toMatch(/[▄▀]/);
    expect(output).not.toContain('Storybook ready!');
  });

  it('renders a dim hint when Storybook is not exposed to the network', async () => {
    const { logger, lines } = createHarness();
    interceptReadyBox({
      logger,
      write: (line) => lines.push(line),
      colorEnabled: true,
      unicodeEnabled: false,
    });
    logger.logBox(WITHOUT_HOST);
    await Promise.resolve();

    const hint = 'add --host to share on your network';
    expect(lines.join('\n')).toContain(sgr(2) + hint + sgr(22));
  });

  it('omits the network row when its text is unrecognized', async () => {
    const { logger, lines } = createHarness();
    interceptReadyBox({
      logger,
      write: (line) => lines.push(line),
      colorEnabled: false,
      unicodeEnabled: false,
    });
    logger.logBox(READY_BOX.replace('http://192.168.1.25:6007/', 'blocked'));
    await Promise.resolve();

    expect(lines.join('\n')).toContain('http://localhost:6007/');
    expect(lines.join('\n')).not.toContain('network');
  });

  it('prints each network URL under the same aligned column', async () => {
    const { logger, lines } = createHarness();
    interceptReadyBox({
      logger,
      write: (line) => lines.push(line),
      colorEnabled: false,
      unicodeEnabled: false,
    });
    logger.logBox(WITH_TWO_ADDRESSES);
    await Promise.resolve();

    expect(lines).toEqual(
      expect.arrayContaining([
        '      local      http://localhost:6007/',
        '      network    http://192.168.1.25:6007/',
        '                 https://[fd00::1]:6007/',
      ]),
    );
  });

  it('passes through a ready heading with an unrecognized local address row', () => {
    const { logger, boxed, lines } = createHarness();
    interceptReadyBox({ logger, write: (line) => lines.push(line) });
    const message = READY_BOX.replace('- Local:', '- Loopback:');
    logger.logBox(message);

    expect(boxed).toEqual([message]);
    expect(lines).toEqual([]);
  });

  it('calls the original logger only once when a fallback box fails to log', () => {
    const error = new Error('stream closed');
    const logBox = jest.fn(() => {
      throw error;
    });
    const logger = { logBox };
    interceptReadyBox({ logger });
    const message = READY_BOX.replace('- Local:', '- Loopback:');

    expect(() => logger.logBox(message)).toThrow(error);
    expect(logBox).toHaveBeenCalledTimes(1);
  });

  it('passes other boxed messages through untouched', () => {
    const { logger, boxed, lines } = createHarness();

    interceptReadyBox({
      logger,
      write: (line) => lines.push(line),
      colorEnabled: false,
    });
    logger.logBox('Something else entirely', { rounded: true });

    expect(boxed).toEqual(['Something else entirely']);
    expect(lines).toEqual([]);
  });

  const STARTUP_TIMING = '1.04 s for manager and 340 ms for preview';

  it.each([
    ['340 ms', '890 ms', '340 ms', '890 ms'],
    ['1.04 s', '340 ms', '1.04 s', '340 ms'],
    ['1 min 2.5 s', '2 min', '62.50 s', '120.00 s'],
  ])(
    'folds underlined startup timings (%s and %s) into one ready block',
    async (manager, preview, expectedManager, expectedPreview) => {
      const { logger, boxed, lines, infos } = createHarness();
      interceptReadyBox({
        logger,
        write: (line) => lines.push(line),
        colorEnabled: false,
        unicodeEnabled: false,
      });
      const timing =
        sgr(4) +
        manager +
        sgr(24) +
        ' for manager and ' +
        sgr(4) +
        preview +
        sgr(24) +
        ' for preview';
      logger.logBox(READY_BOX);
      logger.info(timing);
      await Promise.resolve();

      expect(boxed).toEqual([]);
      expect(lines.filter((line) => line.includes('✓ ready'))).toEqual([
        '  ✓ ready · manager ' +
          expectedManager +
          ' · preview ' +
          expectedPreview,
      ]);
      expect(infos).toEqual([]);
    },
  );

  it('only consumes the first matching timing line after a box', () => {
    const { logger, infos } = createHarness();
    interceptReadyBox({ logger, write: () => {} });

    logger.info(STARTUP_TIMING);
    logger.logBox(READY_BOX);
    logger.info('Unrelated info', { detail: true });
    logger.info('3 days for manager and 5 hours for preview');
    logger.info(STARTUP_TIMING);
    logger.info(STARTUP_TIMING);

    expect(infos).toEqual([
      [STARTUP_TIMING],
      ['Unrelated info', { detail: true }],
      ['3 days for manager and 5 hours for preview'],
      [STARTUP_TIMING],
    ]);
  });

  it('leaves timings after an unrecognized box to Storybook', () => {
    const { logger, boxed, lines, infos } = createHarness();
    interceptReadyBox({ logger, write: (line) => lines.push(line) });
    const message = READY_BOX.replace(
      'Storybook ready!',
      'Is Storybook ready?',
    );

    logger.logBox(message);
    logger.info(STARTUP_TIMING);

    expect(boxed).toEqual([message]);
    expect(lines).toEqual([]);
    expect(infos).toEqual([[STARTUP_TIMING]]);
  });

  it('renders on the next tick if no timing line arrives', async () => {
    const { logger, lines, infos } = createHarness();
    interceptReadyBox({
      logger,
      write: (line) => lines.push(line),
      colorEnabled: false,
    });
    logger.logBox(READY_BOX);
    expect(lines).toEqual([]);

    await Promise.resolve();
    expect(lines[3]).toBe('  ✓ ready');
    logger.info(STARTUP_TIMING);
    expect(infos).toEqual([[STARTUP_TIMING]]);
  });

  it('retains the timing line and raw box if the ready block cannot be written', () => {
    const { logger, boxed, infos } = createHarness();
    interceptReadyBox({
      logger,
      write: () => {
        throw new Error('stream closed');
      },
    });
    logger.logBox(READY_BOX);
    logger.info(STARTUP_TIMING);

    expect(boxed).toEqual([READY_BOX]);
    expect(infos).toEqual([[STARTUP_TIMING]]);
  });

  it('warns when storybook resolved a port it was not asked for', () => {
    // `--ci` makes Storybook fall forward silently, so a stale session on the
    // requested port would otherwise send the developer to the wrong instance.
    const { logger, lines } = createHarness();

    interceptReadyBox({
      logger,
      requestedPort: '6006',
      write: (line) => lines.push(line),
      colorEnabled: false,
      unicodeEnabled: true,
    });
    logger.logBox(READY_BOX);
    logger.info(STARTUP_TIMING);

    expect(lines[3]).toBe(
      '  ! ready · manager 1.04 s · preview 340 ms · port 6006 in use, using 6007',
    );
  });

  it('stays quiet when the resolved port matches the request', async () => {
    const { logger, lines } = createHarness();

    interceptReadyBox({
      logger,
      requestedPort: '6007',
      write: (line) => lines.push(line),
      colorEnabled: false,
    });
    logger.logBox(READY_BOX);
    await Promise.resolve();

    expect(lines.join('\n')).not.toContain('in use');
  });

  it('falls back to storybook’s own box when rendering throws', async () => {
    const boxed = [];
    const logger = {
      logBox: (message) => {
        boxed.push(message);
      },
    };

    interceptReadyBox({
      logger,
      write: () => {
        throw new Error('stream closed');
      },
      colorEnabled: false,
    });
    logger.logBox(READY_BOX);
    await Promise.resolve();

    // A failure here must not cost the developer the URLs they need.
    expect(boxed).toEqual([READY_BOX]);
  });

  it('declines to wrap a logger without a box method', () => {
    expect(interceptReadyBox({ logger: {} })).toBe(false);
    expect(interceptReadyBox({})).toBe(false);
    expect(interceptReadyBox()).toBe(false);
  });
});
