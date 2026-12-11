export const VELOCITY_KEYS_PREFIX = 'velocity_';

export function exportAllVelocityData(): string {
  const dump: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && (k.startsWith('velocity') || k.startsWith('vel_'))) {
      dump[k] = localStorage.getItem(k) || '';
    }
  }
  return JSON.stringify({ app: 'Velocity', exportedAt: new Date().toISOString(), data: dump }, null, 2);
}

export function importAllVelocityData(jsonStr: string): number {
  const parsed = JSON.parse(jsonStr);
  const data = parsed?.data;
  if (!data || typeof data !== 'object') throw new Error('Invalid Velocity backup JSON');
  let count = 0;
  for (const [k, v] of Object.entries(data)) {
    if ((k.startsWith('velocity') || k.startsWith('vel_')) && typeof v === 'string') {
      localStorage.setItem(k, v);
      count++;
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
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}
