import { randomUUID as nodeRandomUUID } from 'node:crypto';

/**
 * Build the `SerialWatchService` notifier that delivers a watch result to the
 * DSH session that created it.
 *
 * `followup` is the wake-up channel: it queues a user message for the agent's
 * next turn, unlike `inject` (no wake-up) or `steer` (interrupts the step).
 *
 * @param {{
 *   agents?: { get?: (id: string) => unknown } | null,
 *   randomUUID?: () => string,
 * }} options
 * @returns {(event: { watch: object, kind: 'match' | 'timeout' }) => boolean}
 */
export function createSerialWatchNotifier({ agents = null, randomUUID = nodeRandomUUID } = {}) {
  return ({ watch, kind }) => {
    const dshSessionId = watch?.dshSessionId;
    if (typeof dshSessionId !== 'string' || dshSessionId === '') return false;
    const agent = agents !== null && typeof agents?.get === 'function' ? agents.get(dshSessionId) : null;
    if (agent === null || agent === undefined || typeof agent.followup !== 'function') return false;
    const prefix = `[IO Workbench ${watch.sessionId}]`;
    const text = kind === 'timeout'
      ? `${prefix} watch timeout after ${watch.timeoutMs}ms; last: ${watch.lastMatch ?? '(none)'}`
      : `${prefix} ${watch.lastMatch ?? watch.pattern}`;
    agent.followup({
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: 'user' },
    });
    return true;
  };
}
