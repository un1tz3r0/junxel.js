import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addLogSink,
  consoleSink,
  getLogLevel,
  logger,
  removeLogSink,
  setLogLevel,
  type LogRecord,
} from 'junxel/core';

describe('log', () => {
  const records: LogRecord[] = [];
  let removeSink = () => {};
  const initial = getLogLevel();

  beforeEach(() => {
    records.length = 0;
    removeLogSink(consoleSink); // keep test output quiet
    removeSink = addLogSink((r) => records.push(r));
  });

  afterEach(() => {
    removeSink();
    addLogSink(consoleSink);
    setLogLevel(initial);
    setLogLevel(null, 'physics');
  });

  it('writes messages at or above the level, with the tag', () => {
    const log = logger('physics');
    setLogLevel('warn');
    log.debug('d');
    log.info('i');
    log.warn('w', 1);
    log.error('e');
    expect(records).toEqual([
      { level: 'warn', tag: 'physics', args: ['w', 1] },
      { level: 'error', tag: 'physics', args: ['e'] },
    ]);
  });

  it('lets one tag override the default level, and follow it again', () => {
    const physics = logger('physics');
    const audio = logger('audio');
    setLogLevel('warn');
    setLogLevel('debug', 'physics');
    physics.debug('p');
    audio.debug('a');
    expect(records.map((r) => r.args[0])).toEqual(['p']);
    expect(physics.enabled('debug')).toBe(true);
    expect(audio.enabled('debug')).toBe(false);
    setLogLevel(null, 'physics');
    expect(getLogLevel('physics')).toBe('warn');
  });

  it('writes nothing when silent', () => {
    setLogLevel('silent');
    logger('x').error('quiet');
    expect(records).toEqual([]);
  });

  it('caches loggers by tag', () => {
    expect(logger('physics')).toBe(logger('physics'));
  });
});
