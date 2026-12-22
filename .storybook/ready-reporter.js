/**
 * @file Route Storybook's startup announcement through the Emulsify reporter.
 *
 * `npm run develop` runs Vite and Storybook side by side under `concurrently`.
 * Once the reporter quiets Vite and Rolldown, Storybook's rounded box is the
 * only remaining block drawn in another tool's visual language, which makes one
 * command look like two.
 *
 * ## Why interception rather than `--quiet`
 *
 * Storybook has a switch for this: `outputStartupInformation()` is called behind
 * `options.quiet ||`, so `storybook dev --quiet` removes the box outright. It was
 * not used, for two reasons.
 *
 * The first is distribution. The `storybook` script lives in each consuming
 * project's `package.json`, so `--quiet` would make a cosmetic improvement
 * depend on every consumer editing a script — and a project that did not would
 * get no improvement at all. Interception ships with the package.
 *
 * The second is that the box carries information nothing else does. Consumers
 * run `storybook dev --ci`, and `--ci` makes Storybook fall forward to the next
 * free port without prompting. The resolved port only appears in the box. A
 * developer whose previous session is still holding 6006 would otherwise open
 * the requested port and see a stale instance, with nothing anywhere saying so.
 * Parsing the box is what makes {@link renderReady}'s port drift warning
 * possible.
 *
 * ## Failure behavior
 *
 * Everything here is best-effort. `storybook/internal/node-logger` is an
 * internal subpath and the box payload is a formatted string, so both can change
 * between Storybook releases. Every failure path leaves Storybook's own logger
 * untouched, which means the worst outcome is the box that prints today.
 */

import { stripVTControlCharacters as stripAnsi } from 'node:util';

import {
  createStyler,
  supportsColor,
  supportsUnicode,
} from '../config/vite/plugins/reporter/format.js';
import { renderReady } from '../config/vite/plugins/reporter/render.js';

const LOCAL_ROW_PATTERN = /^[ \t]*-[ \t]*Local:[ \t]*(.*)$/im;
// Storybook indents additional network addresses below the first, without labels.
const NETWORK_ROW_PATTERN =
  /^[ \t]*-[ \t]*On your network:[ \t]*(.*(?:\r?\n[ \t]+https?:\/\/\S+[ \t]*)*)$/im;
const HTTP_URL_PATTERN = /^https?:\/\/\S+$/i;
const NETWORK_UNEXPOSED = 'run with --host <ip> to expose to local network';

/**
 * Identifies the startup box among every other boxed message Storybook draws.
 *
 * @type {RegExp}
 */
const READY_PATTERN = /^Storybook ready![ \t]*(?:\r?\n|$)/i;

const UNIT_MILLISECONDS = {
  h: 3_600_000,
  min: 60_000,
  s: 1_000,
  ms: 1,
  μs: 0.001,
  µs: 0.001,
  ns: 0.000_001,
};
const DURATION_PART = String.raw`\d+(?:\.\d+)? (?:h|min|ms|s|[μµ]s|ns)`;
const PRETTY_DURATION = `(?:${DURATION_PART})(?: ${DURATION_PART})*`;
const STARTUP_TIMING_PATTERN = new RegExp(
  `^(${PRETTY_DURATION}) for manager and (${PRETTY_DURATION}) for preview$`,
);

function durationMilliseconds(duration) {
  const parts = duration.split(' ');
  let milliseconds = 0;
  for (let index = 0; index < parts.length; index += 2) {
    milliseconds += Number(parts[index]) * UNIT_MILLISECONDS[parts[index + 1]];
  }
  return milliseconds;
}

function parseStartupTimings(message) {
  if (typeof message !== 'string') return undefined;

  const match = STARTUP_TIMING_PATTERN.exec(stripAnsi(message).trim());
  if (!match) return undefined;

  const managerMs = durationMilliseconds(match[1]);
  const previewMs = durationMilliseconds(match[2]);
  if (Number.isFinite(managerMs) && Number.isFinite(previewMs)) {
    return { managerMs, previewMs };
  }
  return undefined;
}

/**
 * Extract the local and network URLs from a startup box payload.
 *
 * @param {string} message - Box contents.
 * @returns {{local?: string, network?: string[], networkUnexposed?: boolean}} Parsed URLs and network state.
 */
export function parseReadyUrls(message) {
  const urls = {};
  if (typeof message !== 'string') return urls;

  const plain = stripAnsi(message);
  const local = LOCAL_ROW_PATTERN.exec(plain)?.[1].trim();
  if (isHttpUrl(local)) urls.local = local;

  const network = NETWORK_ROW_PATTERN.exec(plain)?.[1].trim();
  if (network === NETWORK_UNEXPOSED) {
    urls.networkUnexposed = true;
  } else if (network) {
    const [first, ...rest] = network.split(/\r?\n/).map((line) => line.trim());
    if (isHttpUrl(first)) urls.network = [first, ...rest.filter(isHttpUrl)];
  }

  return urls;
}

function isHttpUrl(value) {
  return HTTP_URL_PATTERN.test(value) && URL.canParse(value);
}

/**
 * Read the port out of a URL.
 *
 * @param {string|undefined} url - URL to inspect.
 * @returns {string|undefined} Port, when present.
 */
export function portFromUrl(url) {
  if (!url) return undefined;

  try {
    const { port } = new URL(url);
    return port || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Determine whether a boxed message is Storybook's startup announcement.
 *
 * @param {string} message - Box contents.
 * @returns {boolean} TRUE when the message is the ready box.
 */
export function isReadyBox(message) {
  return typeof message === 'string' && READY_PATTERN.test(stripAnsi(message));
}

/**
 * Replace Storybook's startup box with the Emulsify ready panel.
 *
 * Storybook logs manager and preview timings immediately after its ready box.
 * Hold that box for the accompanying info message. Other boxed messages and
 * info messages pass through to Storybook, including migration notices and
 * error summaries.
 *
 * @param {{
 *   logger?: {logBox?: Function, info?: Function},
 *   requestedPort?: string|number,
 *   write?: (line: string) => void,
 *   colorEnabled?: boolean,
 *   unicodeEnabled?: boolean
 * }} [options] - Interception options.
 * @returns {boolean} TRUE when the logger was wrapped.
 */
export function interceptReadyBox({
  logger,
  requestedPort,
  write = (line) => process.stdout.write(`${line}\n`),
  colorEnabled,
  unicodeEnabled,
} = {}) {
  if (typeof logger?.logBox !== 'function') return false;

  const styler = createStyler(
    colorEnabled === undefined ? supportsColor() : colorEnabled,
  );
  const unicode =
    unicodeEnabled === undefined ? supportsUnicode() : unicodeEnabled;

  const originalLogBox = logger.logBox.bind(logger);
  const originalInfo =
    typeof logger.info === 'function' && logger.info.bind(logger);
  let pendingReady;

  function renderPendingReady(timings) {
    if (!pendingReady) return false;

    const { message, boxOptions, urls } = pendingReady;
    pendingReady = undefined;

    try {
      const actual = portFromUrl(urls.local);
      const lines = renderReady({
        service: 'storybook',
        urls,
        timings,
        portDrift:
          requestedPort && actual
            ? { requested: requestedPort, actual }
            : undefined,
        unicode,
        styler,
      });
      lines.forEach((line) => write(line));
      return true;
    } catch {
      // A rendering failure must not cost the developer the URLs they need.
      originalLogBox(message, boxOptions);
      return false;
    }
  }

  if (originalInfo) {
    logger.info = (...args) => {
      if (pendingReady && args.length === 1) {
        const timings = parseStartupTimings(args[0]);
        if (timings && renderPendingReady(timings)) return undefined;
      }
      return originalInfo(...args);
    };
  }

  logger.logBox = (message, boxOptions) => {
    if (!isReadyBox(message)) return originalLogBox(message, boxOptions);

    const urls = parseReadyUrls(message);
    if (!urls.local) return originalLogBox(message, boxOptions);

    renderPendingReady();
    const ready = { message, boxOptions, urls };
    pendingReady = ready;
    queueMicrotask(() => {
      if (pendingReady === ready) renderPendingReady();
    });
    return undefined;
  };

  return true;
}

/**
 * Install the interception against Storybook's real node logger.
 *
 * Called for its side effect during preset evaluation, which happens well before
 * the server announces itself.
 *
 * @param {{requestedPort?: string|number}} [options] - Interception options.
 * @returns {Promise<boolean>} TRUE when interception was installed.
 */
export async function installReadyReporter({ requestedPort } = {}) {
  try {
    const { logger } = await import('storybook/internal/node-logger');
    return interceptReadyBox({ logger, requestedPort });
  } catch {
    // Storybook changed the subpath or the export. Its own box still prints.
    return false;
  }
}

/**
 * Read the port requested on the command line.
 *
 * Storybook resolves `-p` / `--port` itself, but by the time the box is drawn the
 * value has been replaced by whatever port was actually free. The request has to
 * be captured from argv to have anything to compare against.
 *
 * @param {string[]} [argv] - Process arguments.
 * @returns {string|undefined} Requested port.
 */
export function requestedPortFromArgv(argv = process.argv) {
  if (!Array.isArray(argv)) return undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '-p' || arg === '--port') {
      const value = argv[index + 1];
      return value && /^\d+$/.test(value) ? value : undefined;
    }

    const inline = /^--port=(\d+)$/.exec(arg);
    if (inline) return inline[1];
  }

  return undefined;
}
