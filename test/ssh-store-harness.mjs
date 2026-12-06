/**
 * Deterministic doubles shared by the SSH key/profile/host-key unit tests.
 * They implement only the external storage interfaces; no test reaches a real
 * file system, real credential store, SSH server, or system key.
 */

export function createClock(start = 1000) {
  let value = start;
  return {
    now: () => value,
    set(next) {
      value = next;
    },
    advance(ms) {
      value += ms;
    },
  };
}

export function createFakeSecretStore(initial = {}) {
  const secrets = new Map(Object.entries(initial));
  const writes = [];
  return {
    secrets,
    writes,
    async readSecret(id) {
      return secrets.get(id);
    },
    async writeSecret(id, value) {
      writes.push({ id, value });
      secrets.set(id, value);
    },
    async deleteSecret(id) {
      return secrets.delete(id);
    },
    async listSecrets() {
      return [...secrets.keys()].sort();
    },
  };
}

export function createFakeDocumentStore(initial = undefined) {
  let document = initial === undefined ? undefined : structuredClone(initial);
  const writes = [];
  return {
    writes,
    get current() {
      return document === undefined ? undefined : structuredClone(document);
    },
    async read() {
      return document === undefined ? undefined : structuredClone(document);
    },
    async write(value) {
      document = structuredClone(value);
      writes.push(structuredClone(value));
    },
  };
}

export function createFakeDshCredentials() {
  const records = new Map();
  const writes = [];
  return {
    records,
    writes,
    async readRecord(key) {
      return records.get(String(key));
    },
    async modifyRecord(key, mutate) {
      const next = await mutate(records.get(String(key)));
      if (next !== undefined) {
        records.set(String(key), next);
        writes.push({ key: String(key), record: structuredClone(next) });
      }
      return next;
    },
    async deleteRecord(key) {
      records.delete(String(key));
    },
    async listRecords() {
      return [...records].map(([key, record]) => ({ key, kind: record.kind }));
    },
  };
}

export function createFakeFileSystem(initial = {}) {
  const files = new Map(Object.entries(initial));
  const writes = [];
  const renames = [];
  const mkdirs = [];
  const chmods = [];
  return {
    files,
    writes,
    renames,
    mkdirs,
    chmods,
    async readFile(path) {
      if (!files.has(path)) {
        const error = new Error(`ENOENT: ${path}`);
        error.code = 'ENOENT';
        throw error;
      }
      return files.get(path);
    },
    async writeFile(path, data, options = {}) {
      writes.push({ path, data: String(data), mode: options.mode });
      files.set(path, String(data));
    },
    async rename(from, to) {
      if (!files.has(from)) {
        const error = new Error(`ENOENT: ${from}`);
        error.code = 'ENOENT';
        throw error;
      }
      renames.push([from, to]);
      files.set(to, files.get(from));
      files.delete(from);
    },
    async mkdir(path, options) {
      mkdirs.push({ path, options });
    },
    async chmod(path, mode) {
      chmods.push({ path, mode });
    },
  };
}

/** Decode the raw Ed25519 key bytes out of an OpenSSH authorized_keys line. */
export function parseEd25519PublicKey(publicKey) {
  const fields = publicKey.trim().split(/\s+/u);
  const blob = Buffer.from(fields[1], 'base64');
  let offset = 0;
  const readField = () => {
    const length = blob.readUInt32BE(offset);
    offset += 4;
    const value = blob.subarray(offset, offset + length);
    offset += length;
    return value;
  };
  const algorithm = readField().toString('utf8');
  const rawKey = readField();
  return { algorithm, rawKey, comment: fields.slice(2).join(' '), blob };
}
