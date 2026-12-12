/**
 * Velocity Vault Storage Engine (IndexedDB + Auto-Gzip + Debounced Queue + Disk Sync)
 *
 * Replaces fragile keystroke-synchronous localStorage writes with a two-tier vault:
 *  - Hot tier: Tiny metadata/UI preferences in localStorage (<50 KB total)
 *  - Warm/Cold tier: IndexedDB ("velocity_vault_db") with automatic gzip compression
 *    for payloads >= 1 KB, write-coalescing debounce, tab-close flush, and quota health telemetry.
 */

import { gunzipToString, gzipString } from './compactCodecs';

const DB_NAME = 'velocity_vault_db';
const DB_VERSION = 1;
const STORE_NAME = 'records';
const GZIP_THRESHOLD_BYTES = 1024;

export interface VaultRecordEnvelope {
  key: string;
  ns: string;
  updatedAt: number;
  compressed: boolean;
  rawBytes: number;
  storedBytes: number;
  payload: string | Uint8Array;
}

export interface StoreBreakdownItem {
  key: string;
  ns: string;
  rawBytes: number;
  storedBytes: number;
  compressed: boolean;
  source: 'local' | 'idb' | 'both';
}

export interface VaultHealthReport {
  supportedIdb: boolean;
  supportedGzip: boolean;
  supportedPersistApi: boolean;
  supportedDiskPicker: boolean;
  persisted: boolean | null;
  browserUsageBytes: number | null;
  browserQuotaBytes: number | null;
  localStorageBytes: number;
  vaultRawBytes: number;
  vaultStoredBytes: number;
  savingsPercent: number;
  recordCount: number;
  breakdown: StoreBreakdownItem[];
}

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const textDecoder = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;

function utf8ByteLength(str: string): number {
  return textEncoder ? textEncoder.encode(str).byteLength : str.length * 2;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

export function openVaultDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex('ns', 'ns', { unique: false });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function encodeEnvelope(key: string, ns: string, jsonStr: string): Promise<VaultRecordEnvelope> {
  const rawBytes = utf8ByteLength(jsonStr);
  if (rawBytes >= GZIP_THRESHOLD_BYTES) {
    const gz = await gzipString(jsonStr);
    if (gz && gz.byteLength < rawBytes) {
      return {
        key,
        ns,
        updatedAt: Date.now(),
        compressed: true,
        rawBytes,
        storedBytes: gz.byteLength,
        payload: gz,
      };
    }
  }
  return {
    key,
    ns,
    updatedAt: Date.now(),
    compressed: false,
    rawBytes,
    storedBytes: rawBytes,
    payload: jsonStr,
  };
}

export async function decodeEnvelope(env: VaultRecordEnvelope): Promise<string | null> {
  if (typeof env.payload === 'string') return env.payload;
  if (env.payload instanceof Uint8Array) {
    if (env.compressed) {
      const txt = await gunzipToString(env.payload);
      if (txt !== null) return txt;
    }
    return textDecoder ? textDecoder.decode(env.payload) : null;
  }
  // IndexedDB structured clone may hand back a plain Uint8Array view or ArrayBuffer in some engines
  if (env.payload && typeof (env.payload as ArrayBufferLike).byteLength === 'number') {
    const u8 = new Uint8Array(env.payload as ArrayBufferLike);
    if (env.compressed) {
      const txt = await gunzipToString(u8);
      if (txt !== null) return txt;
    }
    return textDecoder ? textDecoder.decode(u8) : null;
  }
  return null;
}

export async function putVaultRaw(key: string, ns: string, jsonStr: string): Promise<boolean> {
  const db = await openVaultDb();
  if (!db) return false;
  const env = await encodeEnvelope(key, ns, jsonStr);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(env);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function getVaultRaw(key: string): Promise<string | null> {
  const db = await openVaultDb();
  if (!db) return null;
  const env = await new Promise<VaultRecordEnvelope | undefined>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result as VaultRecordEnvelope | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
  if (!env) return null;
  return decodeEnvelope(env);
}

export async function getAllVaultEnvelopes(ns?: string): Promise<VaultRecordEnvelope[]> {
  const db = await openVaultDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = ns ? store.index('ns').getAll(ns) : store.getAll();
      req.onsuccess = () => resolve((req.result as VaultRecordEnvelope[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function deleteVaultRecord(key: string): Promise<boolean> {
  const db = await openVaultDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Debounced Write Coalescing Queue + Tab-Close Safety Flush                  */
/* -------------------------------------------------------------------------- */

interface PendingWrite {
  key: string;
  ns: string;
  jsonStr: string;
  timer: ReturnType<typeof setTimeout> | null;
}

const pendingWrites = new Map<string, PendingWrite>();
let lifecycleHooksAttached = false;

function ensureFlushLifecycleHooks(): void {
  if (lifecycleHooksAttached || typeof window === 'undefined') return;
  lifecycleHooksAttached = true;

  const flushVisible = () => {
    if (document.visibilityState === 'hidden') {
      void flushPendingVaultWrites();
    }
  };
  window.addEventListener('visibilitychange', flushVisible);
  window.addEventListener('pagehide', () => {
    void flushPendingVaultWrites();
  });
}

/**
 * Coalesces frequent writes (e.g., keystrokes in Notes or Planner) and flushes to
 * IndexedDB after `delayMs` idle time, or immediately when tab hides/unloads.
 */
export function scheduleVaultWrite(key: string, ns: string, jsonStr: string, delayMs = 350): void {
  ensureFlushLifecycleHooks();
  const existing = pendingWrites.get(key);
  if (existing?.timer) {
    clearTimeout(existing.timer);
  }
  const timer = setTimeout(() => {
    const item = pendingWrites.get(key);
    if (item) {
      pendingWrites.delete(key);
      void putVaultRaw(item.key, item.ns, item.jsonStr);
    }
  }, delayMs);

  pendingWrites.set(key, { key, ns, jsonStr, timer });
}

export async function flushPendingVaultWrites(): Promise<void> {
  if (pendingWrites.size === 0) return;
  const entries = Array.from(pendingWrites.values());
  pendingWrites.clear();
  await Promise.all(
    entries.map((entry) => {
      if (entry.timer) clearTimeout(entry.timer);
      return putVaultRaw(entry.key, entry.ns, entry.jsonStr);
    })
  );
}

/* -------------------------------------------------------------------------- */
/* Persistence Lock, Storage Quota Health Telemetry & Compressed Vault Export  */
/* -------------------------------------------------------------------------- */

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getVaultHealth(localStorageDump?: Record<string, string>): Promise<VaultHealthReport> {
  await flushPendingVaultWrites();
  const envelopes = await getAllVaultEnvelopes();

  let browserUsageBytes: number | null = null;
  let browserQuotaBytes: number | null = null;
  let persisted: boolean | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      const est = await navigator.storage.estimate();
      browserUsageBytes = typeof est.usage === 'number' ? est.usage : null;
      browserQuotaBytes = typeof est.quota === 'number' ? est.quota : null;
    } catch { /* ignore */ }
    try {
      if (navigator.storage.persisted) {
        persisted = await navigator.storage.persisted();
      }
    } catch { /* ignore */ }
  }

  let localStorageBytes = 0;
  const lsEntries = new Map<string, number>();
  if (localStorageDump) {
    for (const [k, v] of Object.entries(localStorageDump)) {
      const sz = utf8ByteLength(k) + utf8ByteLength(v);
      localStorageBytes += sz;
      lsEntries.set(k, sz);
    }
  } else if (typeof localStorage !== 'undefined') {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('velocity') || k.startsWith('vel_'))) {
        const v = localStorage.getItem(k) || '';
        const sz = utf8ByteLength(k) + utf8ByteLength(v);
        localStorageBytes += sz;
        lsEntries.set(k, sz);
      }
    }
  }

  const byKey = new Map<string, StoreBreakdownItem>();
  for (const [k, sz] of lsEntries.entries()) {
    byKey.set(k, {
      key: k,
      ns: 'hot-local',
      rawBytes: sz,
      storedBytes: sz,
      compressed: false,
      source: 'local',
    });
  }

  let vaultRawBytes = 0;
  let vaultStoredBytes = 0;
  for (const env of envelopes) {
    vaultRawBytes += env.rawBytes;
    vaultStoredBytes += env.storedBytes;
    const cleanKey = env.key.startsWith('legacy:') ? env.key.slice('legacy:'.length) : env.key;
    const existing = byKey.get(cleanKey);
    if (existing) {
      existing.source = 'both';
      existing.ns = env.ns;
      existing.rawBytes = Math.max(existing.rawBytes, env.rawBytes);
      existing.storedBytes = env.storedBytes;
      existing.compressed = env.compressed;
    } else {
      byKey.set(cleanKey, {
        key: cleanKey,
        ns: env.ns,
        rawBytes: env.rawBytes,
        storedBytes: env.storedBytes,
        compressed: env.compressed,
        source: 'idb',
      });
    }
  }

  const savingsPercent =
    vaultRawBytes > 0 ? Math.max(0, Math.round(((vaultRawBytes - vaultStoredBytes) / vaultRawBytes) * 100)) : 0;

  const breakdown = Array.from(byKey.values()).sort((a, b) => b.rawBytes - a.rawBytes);

  return {
    supportedIdb: typeof indexedDB !== 'undefined',
    supportedGzip: typeof CompressionStream !== 'undefined',
    supportedPersistApi: typeof navigator !== 'undefined' && Boolean(navigator.storage?.persist),
    supportedDiskPicker: typeof window !== 'undefined' && 'showSaveFilePicker' in window,
    persisted,
    browserUsageBytes,
    browserQuotaBytes,
    localStorageBytes,
    vaultRawBytes,
    vaultStoredBytes,
    savingsPercent,
    recordCount: envelopes.length,
    breakdown,
  };
}

export async function exportCompressedSnapshot(jsonString: string): Promise<{ blob: Blob; ext: 'velvault.gz' | 'json'; compressedBytes: number }> {
  const gz = await gzipString(jsonString);
  if (gz) {
    const copy = new Uint8Array(gz.byteLength);
    copy.set(gz);
    return {
      blob: new Blob([copy], { type: 'application/gzip' }),
      ext: 'velvault.gz',
      compressedBytes: copy.byteLength,
    };
  }
  return {
    blob: new Blob([jsonString], { type: 'application/json' }),
    ext: 'json',
    compressedBytes: utf8ByteLength(jsonString),
  };
}

export async function readSnapshotFileToJson(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  // Detect gzip magic bytes 0x1F 0x8B
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    const text = await gunzipToString(buf);
    if (text === null) {
      throw new Error('This browser does not support DecompressionStream for .velvault.gz files.');
    }
    return text;
  }
  return textDecoder ? textDecoder.decode(buf) : await file.text();
}

interface DiskPickerWindow {
  showSaveFilePicker?: (opts: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<{
    createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>;
  }>;
}

/**
 * Lets the user save/overwrite a compressed .velvault.gz directly to a folder on PC / OneDrive.
 * Returns 'saved' | 'cancelled' | 'unsupported'.
 */
export async function saveVaultBlobToDiskFile(
  blob: Blob,
  suggestedName: string
): Promise<'saved' | 'cancelled' | 'unsupported'> {
  const picker = (window as unknown as DiskPickerWindow).showSaveFilePicker;
  if (!picker) return 'unsupported';
  try {
    const handle = await picker({
      suggestedName,
      types: [
        {
          description: 'Velocity Compressed Vault (.velvault.gz)',
          accept: { 'application/gzip': ['.velvault.gz', '.gz'], 'application/json': ['.json'] },
        },
      ],
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return 'saved';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    return 'unsupported';
  }
}
