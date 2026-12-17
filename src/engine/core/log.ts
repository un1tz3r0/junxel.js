/**
 * Levelled logging with per-module tags (docs/SPEC.md §3).
 *
 * ```ts
 * const log = logger('physics');
 * log.debug('sleeping bodies', n);
 * log.warn('tunnelling at', x, y);
 * setLogLevel('debug', 'physics'); // more detail for one module
 * ```
 *
 * In production builds `debug` and `info` are empty functions, and the default level is
 * `warn`. Their arguments are still evaluated, so guard costly ones:
 * `if (import.meta.env.DEV) log.debug(dump(world))`.
 *
 * Output goes to a sink, by default the browser console. Tests and the debug overlay can add
 * their own sink with `addLogSink`.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3, silent: 4 };

export interface LogRecord {
  level: Exclude<LogLevel, 'silent'>;
  tag: string;
  args: readonly unknown[];
}

export type LogSink = (record: LogRecord) => void;

export interface Logger {
  readonly tag: string;
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  /** Whether a message at `level` would be written now. */
  enabled(level: Exclude<LogLevel, 'silent'>): boolean;
}

const DEV = import.meta.env.DEV;

let defaultLevel: LogLevel = DEV ? 'info' : 'warn';
const tagLevels = new Map<string, LogLevel>();

export const consoleSink: LogSink = ({ level, tag, args }) => {
  console[level](`[${tag}]`, ...args);
};

const sinks: LogSink[] = [consoleSink];

/**
 * Sets the level for one tag, or the default level for tags without their own when `tag` is
 * left out. Pass `null` as the level to make a tag follow the default again.
 */
export function setLogLevel(level: LogLevel | null, tag?: string): void {
  if (tag === undefined) {
    if (level !== null) defaultLevel = level;
  } else if (level === null) {
    tagLevels.delete(tag);
  } else {
    tagLevels.set(tag, level);
  }
}

/** The level in effect for `tag`, or the default level. */
export function getLogLevel(tag?: string): LogLevel {
  return (tag !== undefined ? tagLevels.get(tag) : undefined) ?? defaultLevel;
}

/** Adds a sink. Returns a function that removes it. */
export function addLogSink(sink: LogSink): () => void {
  sinks.push(sink);
  return () => removeLogSink(sink);
}

export function removeLogSink(sink: LogSink): void {
  const i = sinks.indexOf(sink);
  if (i >= 0) sinks.splice(i, 1);
}

function write(level: Exclude<LogLevel, 'silent'>, tag: string, args: unknown[]): void {
  if (RANK[level] < RANK[getLogLevel(tag)]) return;
  const record: LogRecord = { level, tag, args };
  for (const sink of sinks.slice()) sink(record);
}

const noop = (): void => {};
const loggers = new Map<string, Logger>();

/** The logger for `tag`. Loggers are cached, so calling this at module level is cheap. */
export function logger(tag: string): Logger {
  let l = loggers.get(tag);
  if (!l) {
    l = {
      tag,
      debug: DEV ? (...args) => write('debug', tag, args) : noop,
      info: DEV ? (...args) => write('info', tag, args) : noop,
      warn: (...args) => write('warn', tag, args),
      error: (...args) => write('error', tag, args),
      enabled: (level) =>
        (DEV || RANK[level] >= RANK.warn) && RANK[level] >= RANK[getLogLevel(tag)],
    };
    loggers.set(tag, l);
  }
  return l;
}

/** The engine's own logger. */
export const log = logger('junxel');
