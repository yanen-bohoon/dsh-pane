// Error presentation copy for the panel.
//
// Maps a Host error code to the title/body translation keys and the action the
// banner offers. This is presentation data only: the codes themselves belong
// to host/operation-result.js and host/ssh-failure.js.

export const CONNECTION_ERROR_INFO = Object.freeze({
  'port/busy': { title: 'errorPortBusyTitle', body: 'errorPortBusyBody', action: 'retry' },
  'port/not-found': { title: 'errorPortNotFoundTitle', body: 'errorPortNotFoundBody', action: 'refresh' },
  'port/driver-missing': { title: 'errorDriverMissingTitle', body: 'errorDriverMissingBody', action: 'refresh' },
  'port/unsupported': { title: 'errorUnsupportedTitle', body: 'errorUnsupportedBody', action: 'retry' },
  'port/open-failed': { title: 'errorOpenFailedTitle', body: 'errorOpenFailedBody', action: 'retry' },
  'session/open-failed': { title: 'errorOpenFailedTitle', body: 'errorOpenFailedBody', action: 'retry' },
  'serialLog/session-open-failed': { title: 'errorOpenFailedTitle', body: 'errorOpenFailedBody', action: 'retry' },
  'session/close-failed': { title: 'errorCloseFailedTitle', body: 'errorCloseFailedBody', action: 'retry' },
  'serialLog/session-close-failed': { title: 'errorCloseFailedTitle', body: 'errorCloseFailedBody', action: 'retry' },
  'serialLog/stream-error': { title: 'errorStreamTitle', body: 'errorStreamBody', action: 'retry' },
  'session/closed': { title: 'errorSessionClosedTitle', body: 'errorSessionClosedBody', action: 'retry' },
  'stream/overflow': { title: 'errorOverflowTitle', body: 'errorOverflowBody', action: 'retry' },
  'reconnect/timeout': { title: 'errorReconnectTimeoutTitle', body: 'errorReconnectTimeoutBody', action: 'retry' },
  'device/offline': { title: 'errorDeviceOfflineTitle', body: 'errorDeviceOfflineBody', action: 'retry' },
  'device/timeout': { title: 'errorDeviceTimeoutTitle', body: 'errorDeviceTimeoutBody', action: 'retry' },
  'device/ambiguous': { title: 'errorAmbiguousTitle', body: 'errorAmbiguousBody', action: 'refresh' },
  'device/stable-id-required': { title: 'errorStableIdTitle', body: 'errorStableIdBody', action: 'refresh' },
  'ssh/validation-failed': { title: 'sshInvalidTitle', body: 'sshInvalidBody', action: 'retry' },
  'serialLog/ssh-invalid': { title: 'sshInvalidTitle', body: 'sshInvalidBody', action: 'retry' },
  'ssh/terminal-open-failed': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
  'serialLog/ssh-open-failed': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
  'serialLog/ssh-unavailable': { title: 'sshUnavailableTitle', body: 'sshUnavailableBody', action: 'retry' },
  'ssh/auth-failed': { title: 'sshAuthFailedTitle', body: 'sshAuthFailedBody', action: 'retry' },
  'ssh/host-not-found': { title: 'sshHostNotFoundTitle', body: 'sshHostNotFoundBody', action: 'retry' },
  'ssh/connection-failed': { title: 'sshConnectionFailedTitle', body: 'sshConnectionFailedBody', action: 'retry' },
  'ssh/spawn-failed': { title: 'sshSpawnFailedTitle', body: 'sshSpawnFailedBody', action: 'retry' },
  'ssh/key-not-authorized': { title: 'sshKeyNotAuthorizedTitle', body: 'sshKeyNotAuthorizedBody', action: 'repair' },
  'ssh/key-missing': { title: 'sshKeyNotAuthorizedTitle', body: 'sshKeyNotAuthorizedBody', action: 'repair' },
  'ssh/bootstrap-blocked': { title: 'sshBootstrapBlockedTitle', body: 'sshBootstrapBlockedBody', action: 'close' },
  'ssh/host-key-verification-failed': { title: 'sshHostKeyFailedTitle', body: 'sshHostKeyFailedBody', action: 'retry' },
  'ssh/profile-not-found': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
  'ssh/bootstrap-cancelled': { title: 'sshOpenFailedTitle', body: 'sshOpenFailedBody', action: 'retry' },
});

export const DEFAULT_CONNECTION_ERROR = Object.freeze({
  title: 'connectionError',
  body: 'connectionFailed',
  action: 'retry',
});
