// Who started a session is decided by the channel that carried the request,
// never by a caller-supplied field. The panel is the human; the CLI bridge and
// the Agent tools are the Agent. An explicit origin is kept only for direct
// service calls in tests and legacy callers.
export function originForChannel(channel) {
  return channel === 'cli' || channel === 'tool' ? 'ai' : 'human';
}

export function resolveSessionOrigin({ channel, origin } = {}) {
  if (channel === 'panel' || channel === 'cli' || channel === 'tool') return originForChannel(channel);
  return origin === 'ai' ? 'ai' : 'human';
}
