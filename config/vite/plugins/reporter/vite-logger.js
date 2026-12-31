/**
 * @file Vite logger wrapper for the Emulsify develop reporter.
 *
 * Sass warnings reach the reporter through a Sass logger, but Vite emits its
 * own diagnostics through `config.logger`. The most common of those in an
 * Emulsify project is the unresolved CSS asset notice:
 *
 *   ../images/bg-lines.png referenced in ../images/bg-lines.png didn't resolve
 *   at build time, it will remain unchanged to be resolved at runtime
 *
 * Vite emits one per `url()` it cannot resolve, mid-build, so they land
 * interleaved with transform progress and Storybook's startup. The wording is
 * also unhelpful: the "referenced in" file is frequently identical to the URL
 * itself, and nothing in the sentence says whether this is a problem.
 *
 * This wrapper intercepts those and routes them into the shared diagnostics
 * collector so they surface once, grouped, in the build summary. Every other
 * message passes straight through to Vite's own logger untouched.
 */

import {
  isAssetAliasPath,
  splitUrlSuffix,
} from '../assets/asset-url-rebase.js';
import { isQuiet, isVerbose } from './verbosity.js';

// Re-exported because the Vite config and the reporter both branch on it, and
// this module was where it lived before verbosity grew a third level.
export { isVerbose };

/**
 * Matches Vite's unresolved CSS asset notice.
 *
 * @type {RegExp}
 * @see https://github.com/vitejs/vite - `vite:css` url replacer
 */
const UNRESOLVED_ASSET_PATTERN =
  /^(.+?) referenced in (.+?) didn't resolve at build time/;

/**
 * Matches Vite's browser-compatibility externalization notice.
 *
 * One dependency reaching for a Node builtin emits this once per importing file
 * on every cycle. It says nothing new after the first build, and in a Twig theme
 * it is never actionable, so the reporter tallies it rather than reprinting it.
 *
 * @type {RegExp}
 */
const EXTERNALIZED_MODULE_PATTERN =
  /Module "(.+?)" has been externalized for browser compatibility(?:, imported by "(.+?)")?/;

/**
 * Remove ANSI escape sequences so pattern matching sees plain text.
 *
 * @param {string} value - Possibly styled text.
 * @returns {string} Plain text.
 */
const stripAnsi = (value) =>
  // eslint-disable-next-line no-control-regex
  String(value).replace(/\[[0-9;]*m/g, '');

/**
 * Matches Rolldown's raw failure dump.
 *
 * The dump repeats every error up to three times — message, cause, and stack —
 * and appends a Dart Sass JS trace that points into `sass.dart.js` rather than
 * anywhere in the project.
 *
 * @type {RegExp}
 */
const RAW_BUILD_DUMP =
  /^\s*(?:Build failed with \d+ error|\[plugin [\w:-]+\]|Error: \[sass\]|\[sass\] )/;

/**
 * Matches a Dart Sass JS stack frame.
 *
 * These point into the compiler bundle rather than the project and are noise
 * wherever they appear, so their presence alone identifies a raw dump.
 *
 * @type {RegExp}
 */
const DART_SASS_FRAME = /\bsass\.dart\.js:\d+/;

/**
 * Detect a message that is nothing but JavaScript stack frames.
 *
 * Rolldown emits the trailing stack of a failure as its own log call. Those
 * frames point into `lightningcss`, `vite`, or `sass` internals rather than
 * anywhere in the project, so a message made only of them carries nothing once
 * the failure itself has been reported.
 *
 * @param {string} message - Plain-text log message.
 * @returns {boolean} TRUE when every line is a stack frame.
 */
function isBareStackTrace(message) {
  const lines = message.split('\n').filter((line) => line.trim());

  return lines.length > 0 && lines.every((line) => /^\s*at\s+\S/.test(line));
}

/**
 * Matches Vite's HMR notice.
 *
 * Emitted by the dev server as `hmr update <files>` through `logger.info`.
 *
 * @type {RegExp}
 */
const HMR_UPDATE_PATTERN = /(^|\s)hmr update\s/;

/** Matches Vite's dependency optimizer progress before the logger adds a prefix. */
const OPTIMIZER_PROGRESS_PATTERN =
  /^\[optimizer\] (?:scanning|bundling) dependencies\.\.\.$/;

/**
 * Matches the `File:` line Vite appends to a transform failure.
 *
 * `buildErrorMessage` composes a dev-server error as the message, `Plugin:` and
 * `File:`, the source frame, then `err.stack`. Sass is a special case: its
 * multiline message already contains the source frame, so the body after
 * `File:` repeats what was printed before the metadata. Other transformers put
 * their only caret excerpt after `File:`.
 *
 * @type {RegExp}
 */
const ERROR_FILE_LINE = /^\s*File:\s/;

/**
 * Matches a JavaScript stack frame with a source location.
 *
 * Requiring a `line:column` suffix keeps ordinary diagnostic prose such as
 * "at least one value is required" from being mistaken for a stack frame.
 *
 * @type {RegExp}
 */
const STACK_FRAME =
  /^\s*at\s+(?:(?:async|new)\s+)?(?:.+\s+\()?[^()\s]+:\d+:\d+\)?\s*$/;

/**
 * Find the last line matching a pattern.
 *
 * A diagnostic's own text can contain a `File:`-looking line. Vite's metadata
 * follows the diagnostic body, so the final match is the useful anchor.
 *
 * @param {string[]} lines - Message lines.
 * @param {RegExp} pattern - Pattern to match.
 * @returns {number} Matching index, or -1.
 */
function findLastLine(lines, pattern) {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (pattern.test(stripAnsi(lines[index]))) return index;
  }

  return -1;
}

/**
 * Normalize one copy of an error body for duplicate comparison.
 *
 * Vite prefixes the first copy with `Internal server error:` and Sass's stack
 * can prefix the repeated copy with `Error:`. Sass also changes indentation
 * between the two copies, so only leading/trailing whitespace is discarded.
 *
 * @param {string[]} lines - Error-body lines.
 * @returns {string} Normalized body.
 */
function normalizeErrorBody(lines) {
  const normalized = lines
    .map((line) => stripAnsi(line).trim())
    .filter(Boolean);

  if (normalized.length > 0) {
    normalized[0] = normalized[0]
      .replace(/^Internal server error:\s*/, '')
      .replace(/^Error:\s*/, '');
  }

  return normalized.join('\n');
}

/**
 * Determine whether Sass's post-`File:` frame repeats its message.
 *
 * Vite assigns Sass's multiline message to `error.frame`. Its first rendered
 * block therefore already contains the excerpt, while the text after `File:`
 * repeats that same body from the stack. Other transformers put their only
 * code frame after `File:`, so those frames must be retained.
 *
 * @param {string[]} lines - Complete dev-server error.
 * @param {number} fileLine - Index of Vite's final `File:` metadata line.
 * @param {number} firstStackFrame - Index of the first real stack frame.
 * @returns {boolean} TRUE when the post-file body is a Sass duplicate.
 */
function hasDuplicateSassFrame(lines, fileLine, firstStackFrame) {
  const pluginLine = findLastLine(
    lines.slice(0, fileLine),
    /^\s*Plugin:\s+vite:css\s*$/,
  );
  if (pluginLine === -1) return false;

  const messageBody = normalizeErrorBody(lines.slice(0, pluginLine));
  const repeatedBody = normalizeErrorBody(
    lines.slice(
      fileLine + 1,
      firstStackFrame === -1 ? lines.length : firstStackFrame,
    ),
  );

  return (
    messageBody.startsWith('[sass]') &&
    repeatedBody.startsWith('[sass]') &&
    messageBody === repeatedBody
  );
}

/**
 * Reduce a dev-server error to the part that names the problem.
 *
 * One mistyped semicolon in a stylesheet prints around fifty lines: the Sass
 * error, the same error again out of `err.stack`, and thirty-odd frames inside
 * `sass.dart.js` that point at the compiler rather than at the stylesheet. The
 * first block — message, excerpt, caret, import chain, and the file it came
 * from — is the whole of what a themer can act on. Other transformers keep
 * their unique source frame; only the JavaScript stack beneath it is removed.
 *
 * The stack is only dropped at a recognizable frame. Sass's post-`File:` body
 * is dropped earlier only when it is demonstrably a duplicate of the message,
 * so an error shaped differently than expected is not truncated on a guess.
 *
 * @param {string} message - Raw error text.
 * @returns {string} Message without the repeated body and the stack.
 */
export function compactDevServerError(message) {
  const lines = String(message).split('\n');
  const fileLine = findLastLine(lines, ERROR_FILE_LINE);
  const stackSearchStart = fileLine === -1 ? 0 : fileLine + 1;
  const relativeStackFrame = lines
    .slice(stackSearchStart)
    .findIndex((line) => STACK_FRAME.test(stripAnsi(line)));
  const firstFrame =
    relativeStackFrame === -1 ? -1 : stackSearchStart + relativeStackFrame;

  if (fileLine !== -1 && hasDuplicateSassFrame(lines, fileLine, firstFrame)) {
    return lines.slice(0, fileLine + 1).join('\n');
  }

  if (firstFrame > 0) return lines.slice(0, firstFrame).join('\n').trimEnd();

  return String(message);
}

/**
 * Wrap the Storybook dev server's logger to drop HMR and optimizer progress.
 *
 * These come from Storybook's Vite dev server, not from the watch build, and
 * there are a lot of them. The watch build rewrites every file in `dist/` on
 * every cycle — Rollup regenerates the whole bundle — and Storybook imports its
 * compiled CSS from `dist/`, so one saved stylesheet lands as several HMR events.
 * Most name Storybook's own virtual modules:
 *
 *   │  Vite hmr update
 *   │  /@id/__x00__virtual:/@storybook/builder-vite/project-annotations.js,
 *   │  /@id/__x00__virtual:/@storybook/builder-vite/vite-app.js
 *
 * Nothing there is actionable, and the reporter has already printed the rebuild
 * line that says the same thing more precisely. Under `concurrently` both
 * processes share one pipe, so these interleave with the build's output and are
 * the last thing making one command look like two. Optimizer scanning and
 * bundling also report progress. A dependency reload is left visible because
 * it tells the developer why the browser refreshed.
 *
 * Transform failures are compacted for the same reason. The dev server prints
 * the error, then repeats it out of `err.stack`, then lists thirty frames
 * inside `sass.dart.js`; only the first block names anything in the project.
 * See {@link compactDevServerError}.
 *
 * The wrapper delegates to whatever logger is already configured rather than
 * replacing it, so Storybook keeps its own prefixes and styling for every other
 * message. Verbose modes pass everything through, because someone who asked for
 * more output should not have this filtered away.
 *
 * @param {{
 *   baseLogger: import('vite').Logger,
 *   verbose?: boolean
 * }} options - Logger options.
 * @returns {import('vite').Logger} Wrapped logger.
 */
export function createDevServerLogger({ baseLogger, verbose } = {}) {
  const passThrough = verbose === undefined ? !isQuiet() : verbose;

  return {
    get hasWarned() {
      return baseLogger.hasWarned;
    },

    set hasWarned(value) {
      baseLogger.hasWarned = value;
    },

    info(message, options) {
      if (!passThrough) {
        const plain = stripAnsi(message);
        if (
          HMR_UPDATE_PATTERN.test(plain) ||
          OPTIMIZER_PROGRESS_PATTERN.test(plain.trim())
        ) {
          return;
        }
      }
      baseLogger.info(message, options);
    },

    warn: (message, options) => baseLogger.warn(message, options),
    warnOnce: (message, options) => baseLogger.warnOnce(message, options),

    error(message, options) {
      baseLogger.error(
        passThrough ? message : compactDevServerError(message),
        options,
      );
    },

    clearScreen: (type) => baseLogger.clearScreen(type),
    hasErrorLogged: (error) => baseLogger.hasErrorLogged(error),
  };
}

/**
 * Parse Vite's unresolved CSS asset notice.
 *
 * @param {string} message - Raw log message.
 * @returns {{url: string, importer: string|undefined}|undefined} Parsed notice.
 */
export function parseUnresolvedAsset(message) {
  if (typeof message !== 'string') return undefined;

  const match = UNRESOLVED_ASSET_PATTERN.exec(stripAnsi(message).trim());
  if (!match) return undefined;

  const [, url, importer] = match;

  return {
    url,
    // Vite reports the URL as its own importer when the referencing stylesheet
    // is not known. Recording that adds nothing, so it is dropped.
    // Vite shadows the stylesheet id while resolving CSS URLs. The value after
    // `referenced in` is therefore usually the URL itself; for fragments it is
    // the same URL with the fragment removed. Neither identifies an importer.
    importer: importer === url.split('#')[0] ? undefined : importer,
  };
}

/**
 * Wrap a Vite logger so reportable diagnostics are collected instead of printed.
 *
 * The wrapper delegates rather than spreading, because `hasWarned` is a mutable
 * property that Vite reads back after logging; a spread copy would freeze it.
 *
 * @param {ReturnType<import('./diagnostics.js').createDiagnosticsCollector>} collector - Shared collector.
 * @param {import('vite').Logger} baseLogger - Logger to delegate to.
 * @returns {import('vite').Logger} Wrapped logger.
 */
/**
 * Parse Vite's externalization notice into a module and its importer.
 *
 * @param {string} message - Raw log message.
 * @returns {{module: string, importer: string|undefined}|null} Parsed notice.
 */
export function parseExternalizedModule(message) {
  const match = EXTERNALIZED_MODULE_PATTERN.exec(stripAnsi(String(message)));
  if (!match) return null;

  return { module: match[1], importer: match[2] || undefined };
}

export function createReporterLogger(collector, baseLogger, { verbose } = {}) {
  const passRawThrough = verbose === undefined ? isVerbose() : verbose;

  /**
   * Valid aliases deliberately reach Vite as unresolved literals so Core can
   * apply configured-root resolution after Sass compilation. Their raw Vite
   * notice is therefore implementation noise even in verbose mode. Missing or
   * ambiguous aliases remain in the collector and are reported in Core's final
   * diagnostic summary.
   *
   * @param {string} message - Raw log message.
   * @returns {boolean} TRUE for an unresolved reserved-alias notice.
   */
  const isAssetAliasNotice = (message) => {
    const unresolved = parseUnresolvedAsset(message);
    if (!unresolved) return false;

    return isAssetAliasPath(splitUrlSuffix(unresolved.url).path);
  };

  /**
   * Record a message if it is one the reporter owns.
   *
   * @param {string} message - Raw log message.
   * @returns {boolean} TRUE when the message was captured.
   */
  const capture = (message) => {
    const unresolvedAsset = parseUnresolvedAsset(message);
    if (unresolvedAsset) {
      collector.recordUnresolvedAsset(unresolvedAsset);
      return true;
    }

    const externalized = parseExternalizedModule(message);
    if (externalized) {
      collector.recordExternalizedModule?.(externalized);
      return true;
    }

    return false;
  };

  /**
   * Determine whether a failure dump has already been reported in table form.
   *
   * Output is only ever dropped once the reporter holds the same information
   * in a readable shape; an error it failed to parse still reaches the user.
   *
   * @param {string} message - Raw log message.
   * @returns {boolean} TRUE when the dump is redundant.
   */
  const isRedundantDump = (message) => {
    if (passRawThrough) return false;
    if (!collector.hasCapturedBuildErrors?.()) return false;

    const plain = stripAnsi(String(message));

    return (
      RAW_BUILD_DUMP.test(plain) ||
      DART_SASS_FRAME.test(plain) ||
      isBareStackTrace(plain)
    );
  };

  return {
    get hasWarned() {
      return baseLogger.hasWarned;
    },

    set hasWarned(value) {
      baseLogger.hasWarned = value;
    },

    info: (message, options) => baseLogger.info(message, options),

    warn(message, options) {
      const captured = capture(message);
      if (!captured || (passRawThrough && !isAssetAliasNotice(message))) {
        baseLogger.warn(message, options);
      }
    },

    warnOnce(message, options) {
      const captured = capture(message);
      if (!captured || (passRawThrough && !isAssetAliasNotice(message))) {
        baseLogger.warnOnce(message, options);
      }
    },

    error(message, options) {
      if (isRedundantDump(message)) return;
      baseLogger.error(message, options);
    },

    clearScreen: (type) => baseLogger.clearScreen(type),

    hasErrorLogged: (error) => baseLogger.hasErrorLogged(error),
  };
}
