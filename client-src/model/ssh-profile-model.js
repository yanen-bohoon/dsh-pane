import { normalizeError, errorFromResult, errorFromThrow } from '../lib/errors.js';
import { normalizeHostKeyChange, normalizeSshProfile } from '../lib/model-normalizers.js';
import { textValue } from '../lib/values.js';

const EMPTY_PROFILE_SNAPSHOT = Object.freeze({
  sshProfiles: Object.freeze([]),
  sshProfilesStatus: 'idle',
  sshProfilesError: null,
  sshHostKeyChanges: Object.freeze([]),
  sshHostKeyNotice: null,
});

/**
 * The SSH profile catalogue: the managed-key profiles the Agent can connect
 * with, plus the host-key changes the verifier reported.
 *
 * It owns its own snapshot and subscription so the workbench panel can read it
 * independently of `SerialLogModel`. The login *form* stays in
 * `SerialLogModel`: creating a session also moves the card layout, and that is
 * the workbench's state, not this catalogue's.
 */
export class SshProfileModel {
  #list;
  #repair;
  #rotate;
  #update;
  #remove;
  #projectKey = null;
  #now;
  #disposed = false;
  #listeners = new Set();
  #profiles = [];
  #status = 'idle';
  #error = null;
  #request = null;
  #hostKeyChanges = [];
  #hostKeyNotice = null;

  constructor({
    list = null,
    repair = null,
    rotate = null,
    update = null,
    remove = null,
    projectKey = null,
    now = Date.now,
  } = {}) {
    for (const [name, fn] of [['list', list], ['repair', repair], ['rotate', rotate], ['update', update], ['remove', remove]]) {
      if (fn !== null && typeof fn !== 'function') throw new TypeError(`SshProfileModel ${name} must be a function`);
    }
    this.#list = list;
    this.#repair = repair;
    this.#rotate = rotate;
    this.#update = update;
    this.#remove = remove;
    this.#projectKey = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : null;
    this.#now = typeof now === 'function' ? now : Date.now;
  }

  get disposed() {
    return this.#disposed;
  }

  /** True when the Host gave us a way to list profiles at all. */
  get canList() {
    return this.#list !== null;
  }

  get profiles() {
    return this.#profiles;
  }

  get notice() {
    return this.#hostKeyNotice;
  }

  getSnapshot() {
    return Object.freeze({
      ...EMPTY_PROFILE_SNAPSHOT,
      sshProfiles: this.#profiles,
      sshProfilesStatus: this.#status,
      sshProfilesError: this.#error,
      sshHostKeyChanges: this.#hostKeyChanges,
      sshHostKeyNotice: this.#hostKeyNotice,
    });
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('subscribe listener must be a function');
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  setProjectKey(projectKey) {
    this.#projectKey = typeof projectKey === 'string' && projectKey.trim() !== '' ? projectKey.trim() : null;
  }

  profileById(profileId) {
    if (typeof profileId !== 'string' || profileId === '') return null;
    return this.#profiles.find(profile => profile.id === profileId) ?? null;
  }

  refresh() {
    if (this.#disposed || this.#list === null) return Promise.resolve(null);
    if (this.#request !== null) return this.#request;
    this.#status = this.#profiles.length === 0 ? 'loading' : 'ready';
    const request = (async () => {
      try {
        const result = await Promise.resolve().then(() => this.#list({ projectKey: this.#projectKey }));
        if (result === null || typeof result !== 'object' || result.ok !== true) {
          this.#status = 'error';
          this.#error = normalizeError(
            errorFromResult(result, 'serialLog/ssh-profiles-failed'),
            'serialLog/ssh-profiles-failed',
          );
          this.#publish();
          return result;
        }
        const value = result.value ?? {};
        const profiles = Array.isArray(value.profiles) ? value.profiles : [];
        this.#profiles = Object.freeze(profiles.map(normalizeSshProfile).filter(profile => profile !== null));
        const changes = Array.isArray(value.hostKeyChanges)
          ? value.hostKeyChanges.map(normalizeHostKeyChange).filter(change => change !== null)
          : [];
        this.#hostKeyChanges = Object.freeze(changes);
        this.#hostKeyNotice = changes.length > 0 ? changes[0] : null;
        this.#status = 'ready';
        this.#error = null;
        this.#publish();
        return result;
      } catch (error) {
        this.#status = 'error';
        this.#error = normalizeError(errorFromThrow(error), 'serialLog/ssh-profiles-failed');
        this.#publish();
        return null;
      } finally {
        if (this.#request === request) this.#request = null;
      }
    })();
    this.#request = request;
    return request;
  }

  /** Reinstall a profile key with one password; the profile is kept on failure. */
  async repair(profileId, password = '') {
    const unavailable = this.#unavailable(this.#repair);
    if (unavailable !== null) return unavailable;
    if (typeof password !== 'string' || password === '') {
      return { ok: false, error: { code: 'ssh/bootstrap-blocked', message: 'a one-time password is required' } };
    }
    const result = await Promise.resolve().then(() => this.#repair({
      projectKey: this.#projectKey,
      profileId,
      password,
    }));
    if (result?.ok === true && result.value?.profile !== undefined) {
      this.#merge(result.value.profile);
      this.#publish();
    }
    return result;
  }

  async rotate(profileId, password = '') {
    const unavailable = this.#unavailable(this.#rotate);
    if (unavailable !== null) return unavailable;
    if (typeof password !== 'string' || password === '') {
      return { ok: false, error: { code: 'ssh/bootstrap-blocked', message: 'a one-time password is required' } };
    }
    const result = await Promise.resolve().then(() => this.#rotate({
      projectKey: this.#projectKey,
      profileId,
      password,
    }));
    if (result?.ok === true && result.value?.profile !== undefined) {
      this.#merge(result.value.profile);
      this.#publish();
    }
    return result;
  }

  async update(profileId, patch) {
    const unavailable = this.#unavailable(this.#update);
    if (unavailable !== null) return unavailable;
    const result = await Promise.resolve().then(() => this.#update({
      projectKey: this.#projectKey,
      profileId,
      patch,
    }));
    if (result?.ok === true && result.value?.profile !== undefined) {
      this.#merge(result.value.profile);
      this.#publish();
    }
    return result;
  }

  async remove(profileId) {
    const unavailable = this.#unavailable(this.#remove);
    if (unavailable !== null) return unavailable;
    const result = await Promise.resolve().then(() => this.#remove({
      projectKey: this.#projectKey,
      profileId,
    }));
    if (result?.ok === true) {
      this.#profiles = Object.freeze(this.#profiles.filter(profile => profile.id !== profileId));
      this.#publish();
    }
    return result;
  }

  dispose() {
    this.#disposed = true;
    this.#listeners.clear();
    if (this.#request !== null && typeof this.#request.cancel === 'function') this.#request.cancel();
    this.#request = null;
  }

  #unavailable(handler) {
    if (this.#disposed) {
      return { ok: false, error: { code: 'serialLog/disposed', message: 'model is disposed' } };
    }
    if (handler === null) {
      return { ok: false, error: { code: 'serialLog/ssh-profiles-unavailable', message: 'SSH profile service is unavailable' } };
    }
    return null;
  }

  /**
   * Insert or replace one profile in the catalogue and publish. `#startSshOpen`
   * calls this after the Host returns a freshly created profile.
   */
  mergeProfile(value) {
    const profile = this.#merge(value);
    this.#publish();
    return profile;
  }

  #merge(value) {
    const profile = normalizeSshProfile(value);
    if (profile === null) return null;
    const next = this.#profiles.filter(entry => entry.id !== profile.id);
    next.push(profile);
    next.sort((left, right) => left.alias.localeCompare(right.alias));
    this.#profiles = Object.freeze(next);
    return profile;
  }

  #publish() {
    const snapshot = this.getSnapshot();
    for (const listener of [...this.#listeners]) {
      try {
        listener(snapshot);
      } catch {
        // A failing subscriber must not break the catalogue.
      }
    }
  }
}

/** True when the value is a usable profile id. */
export function isProfileId(value) {
  return textValue(value) !== '';
}
