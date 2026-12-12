import {
  decodeEnvelope,
  exportCompressedSnapshot,
  flushPendingVaultWrites,
  getAllVaultEnvelopes,
  putVaultRaw,
  readSnapshotFileToJson,
  scheduleVaultWrite,
} from './vaultStorage';

export const VELOCITY_KEYS_PREFIX = 'velocity_';

const memoryMirror = new Map<string, string>();
let localQuotaExceeded = false;
let hydrationStarted = false;

function isVelocityKey(key: string | null): key is string {
  return Boolean(key && (key.startsWith('velocity') || key.startsWith('vel_')));
}

function nsFromKey(key: string): string {
  if (key.startsWith('vel_')) return key.slice(4);
  if (key.startsWith('velocity_')) return 'shell';
  if (key.startsWith('velocity-')) return 'shell';
  return 'legacy';
}

export function isLocalStorageSaturated(): boolean {
  return localQuotaExceeded;
}

/**
 * Hydrates existing localStorage keys into IndexedDB Vault (and vice versa if a user
 * cleared localStorage or restored a large compressed backup into IndexedDB).
 */
export async function hydrateVaultMirror(): Promise<{ restoredFromVault: number; backedUpToVault: number }> {
  if (hydrationStarted) return { restoredFromVault: 0, backedUpToVault: 0 };
  hydrationStarted = true;

  let restoredFromVault = 0;
  let backedUpToVault = 0;

  try {
    const envelopes = await getAllVaultEnvelopes();
    const idbByCleanKey = new Map<string, string>();

    for (const env of envelopes) {
      if (!env.key.startsWith('legacy:')) continue;
      const cleanKey = env.key.slice('legacy:'.length);
      const decoded = await decodeEnvelope(env);
      if (decoded !== null) {
        idbByCleanKey.set(cleanKey, decoded);
        memoryMirror.set(cleanKey, decoded);
      }
    }

    if (typeof localStorage !== 'undefined') {
      // Restore missing keys from IndexedDB Vault back into hot cache / localStorage
      for (const [cleanKey, rawJson] of idbByCleanKey.entries()) {
        if (localStorage.getItem(cleanKey) === null) {
          restoredFromVault++;
          try {
            localStorage.setItem(cleanKey, rawJson);
          } catch {
            localQuotaExceeded = true;
          }
        }
      }

      // Seed IndexedDB Vault with any existing localStorage stores not yet in Vault
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!isVelocityKey(k)) continue;
        const val = localStorage.getItem(k);
        if (val === null) continue;
        if (!idbByCleanKey.has(k)) {
          await putVaultRaw(`legacy:${k}`, nsFromKey(k), val);
          backedUpToVault++;
        }
      }
    }
  } catch {
    // Graceful fallback to localStorage-only if IDB unavailable
  }

  return { restoredFromVault, backedUpToVault };
}

export function exportAllVelocityData(): string {
  const dump: Record<string, string> = {};
  for (const [k, v] of memoryMirror.entries()) {
    if (isVelocityKey(k)) dump[k] = v;
  }
  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (isVelocityKey(k) && !dump[k]) {
        dump[k] = localStorage.getItem(k) || '';
      }
    }
  }
  return JSON.stringify({ app: 'Velocity', format: 'velocity-vault-v2', exportedAt: new Date().toISOString(), data: dump }, null, 2);
}

export async function exportAllVelocityDataAsync(): Promise<{
  jsonString: string;
  compressedBlob: Blob;
  ext: 'velvault.gz' | 'json';
  rawBytes: number;
  compressedBytes: number;
}> {
  await flushPendingVaultWrites();
  const dump: Record<string, string> = {};

  if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (isVelocityKey(k)) {
        dump[k] = localStorage.getItem(k) || '';
      }
    }
  }

  for (const [k, v] of memoryMirror.entries()) {
    if (isVelocityKey(k)) dump[k] = v;
  }

  // Pull complete authoritative payloads (including items >5MB or cold shards) from IndexedDB
  const envelopes = await getAllVaultEnvelopes();
  const vaultShards: Record<string, string> = {};
  for (const env of envelopes) {
    const decoded = await decodeEnvelope(env);
    if (decoded === null) continue;
    if (env.key.startsWith('legacy:')) {
      dump[env.key.slice('legacy:'.length)] = decoded;
    } else {
      vaultShards[env.key] = decoded;
    }
  }

  const payload = {
    app: 'Velocity',
    format: 'velocity-vault-v2',
    exportedAt: new Date().toISOString(),
    data: dump,
    ...(Object.keys(vaultShards).length > 0 ? { vaultShards } : {}),
  };

  const jsonString = JSON.stringify(payload);
  const rawBytes = new TextEncoder().encode(jsonString).byteLength;
  const { blob, ext, compressedBytes } = await exportCompressedSnapshot(jsonString);

  return { jsonString, compressedBlob: blob, ext, rawBytes, compressedBytes };
}

export function importAllVelocityData(jsonStr: string): number {
  const parsed = JSON.parse(jsonStr);
  const data = parsed?.data;
  if (!data || typeof data !== 'object') throw new Error('Invalid Velocity backup JSON');
  let count = 0;
  for (const [k, v] of Object.entries(data)) {
    if (isVelocityKey(k) && typeof v === 'string') {
      memoryMirror.set(k, v);
      try {
        localStorage.setItem(k, v);
      } catch {
        localQuotaExceeded = true;
      }
      void putVaultRaw(`legacy:${k}`, nsFromKey(k), v);
      count++;
    }
  }
  return count;
}

export async function importVaultBackupFile(file: File): Promise<number> {
  const jsonStr = await readSnapshotFileToJson(file);
  const parsed = JSON.parse(jsonStr);
  const data = parsed?.data;
  if (!data || typeof data !== 'object') throw new Error('Invalid Velocity backup archive');

  let count = 0;
  for (const [k, v] of Object.entries(data)) {
    if (isVelocityKey(k) && typeof v === 'string') {
      memoryMirror.set(k, v);
      try {
        localStorage.setItem(k, v);
      } catch {
        localQuotaExceeded = true;
      }
      await putVaultRaw(`legacy:${k}`, nsFromKey(k), v);
      count++;
    }
  }

  const shards = parsed?.vaultShards;
  if (shards && typeof shards === 'object') {
    for (const [shardKey, v] of Object.entries(shards)) {
      if (typeof v === 'string') {
        const ns = shardKey.includes(':') ? shardKey.split(':')[0] : 'shard';
        await putVaultRaw(shardKey, ns, v);
        count++;
      }
    }
  }

  return count;
}

export function useLocalState<T>(key: string, fallback: T): [T, (val: T | ((prev: T) => T)) => void] {
  // Helper utility used by components with React useState
  void key;
  void fallback;
  throw new Error('Use readLocal / writeLocal directly with React.useState');
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const cached = memoryMirror.get(key);
    const raw = cached !== undefined ? cached : localStorage.getItem(key);
    if (raw !== null && cached === undefined) {
      memoryMirror.set(key, raw);
    }
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal<T>(key: string, value: T): void {
  try {
    const serialized = JSON.stringify(value);
    memoryMirror.set(key, serialized);

    // Debounced async write (auto-gzipped >= 1KB) into IndexedDB Vault
    scheduleVaultWrite(`legacy:${key}`, nsFromKey(key), serialized, 350);

    try {
      localStorage.setItem(key, serialized);
    } catch {
      // localStorage 5MB quota exceeded — IndexedDB Vault still saves the full payload cleanly
      localQuotaExceeded = true;
    }
  } catch {
    // ignore circular JSON errors
  }
}
