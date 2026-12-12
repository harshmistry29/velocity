/**
 * Compact Binary & Sparse Codecs for Long-Duration Velocity Productivity Data
 *
 * Cuts multi-year storage footprint by >95% for daily habits, 75-day blocks,
 * attendance trackers, heatmaps, and sparse timebox planners without any
 * external dependencies.
 */

export interface CompactHabitYearMap {
  /** Keyed by 4-digit year ("2026" -> 62-char Base64 bitset covering 366 days) */
  [year: string]: string;
}

const BYTES_PER_YEAR_BITSET = 46; // ceil(366 / 8) = 46 bytes -> 64 Base64 chars
const BYTES_PER_YEAR_2BIT = 92;   // ceil(366 / 4) = 92 bytes (states 0..3 per day)

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string, expectedLen: number): Uint8Array {
  const out = new Uint8Array(expectedLen);
  if (!b64) return out;
  try {
    const bin = atob(b64);
    const len = Math.min(bin.length, expectedLen);
    for (let i = 0; i < len; i++) {
      out[i] = bin.charCodeAt(i);
    }
  } catch {
    // Return zeroed array on corrupt Base64 input
  }
  return out;
}

/**
 * Converts a YYYY-MM-DD string to { year, dayIndex (0..365) } in UTC calendar math.
 */
export function parseDateToDayIndex(dateStr: string): { year: number; dayIndex: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const current = Date.UTC(year, month, day);
  const start = Date.UTC(year, 0, 1);
  if (Number.isNaN(current) || Number.isNaN(start)) return null;
  const dayIndex = Math.floor((current - start) / 86_400_000);
  if (dayIndex < 0 || dayIndex >= 366) return null;
  return { year, dayIndex };
}

/**
 * Converts { year, dayIndex (0..365) } back to YYYY-MM-DD.
 */
export function dayIndexToDateStr(year: number, dayIndex: number): string {
  const d = new Date(Date.UTC(year, 0, 1 + dayIndex));
  return d.toISOString().slice(0, 10);
}

/**
 * Encodes an array of YYYY-MM-DD dates into year-partitioned 46-byte bitsets.
 */
export function encodeDatesToYearBitsets(dateStrings: string[]): CompactHabitYearMap {
  const buffers = new Map<number, Uint8Array>();
  for (const ds of dateStrings) {
    const parsed = parseDateToDayIndex(ds);
    if (!parsed) continue;
    let buf = buffers.get(parsed.year);
    if (!buf) {
      buf = new Uint8Array(BYTES_PER_YEAR_BITSET);
      buffers.set(parsed.year, buf);
    }
    const byteIdx = parsed.dayIndex >> 3;
    const bitIdx = parsed.dayIndex & 7;
    buf[byteIdx] |= 1 << bitIdx;
  }

  const out: CompactHabitYearMap = {};
  for (const [yr, buf] of buffers.entries()) {
    // Omit completely empty years
    let hasAny = false;
    for (let i = 0; i < buf.length; i++) {
      if (buf[i] !== 0) {
        hasAny = true;
        break;
      }
    }
    if (hasAny) {
      out[String(yr)] = bytesToBase64(buf);
    }
  }
  return out;
}

/**
 * Toggles or sets a single date inside a CompactHabitYearMap immutably.
 * If flipping off leaves a year empty, the year key is deleted automatically.
 */
export function setDateInYearBitsets(
  map: CompactHabitYearMap,
  dateStr: string,
  checked?: boolean
): CompactHabitYearMap {
  const parsed = parseDateToDayIndex(dateStr);
  if (!parsed) return map;
  const yrKey = String(parsed.year);
  const buf = base64ToBytes(map[yrKey] || '', BYTES_PER_YEAR_BITSET);
  const byteIdx = parsed.dayIndex >> 3;
  const mask = 1 << (parsed.dayIndex & 7);
  const currentlyOn = (buf[byteIdx] & mask) !== 0;
  const nextVal = checked !== undefined ? checked : !currentlyOn;

  if (nextVal) {
    buf[byteIdx] |= mask;
  } else {
    buf[byteIdx] &= ~mask;
  }

  const nextMap = { ...map };
  let hasAny = false;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] !== 0) {
      hasAny = true;
      break;
    }
  }
  if (hasAny) {
    nextMap[yrKey] = bytesToBase64(buf);
  } else {
    delete nextMap[yrKey];
  }
  return nextMap;
}

/**
 * O(1) lookup whether a date bit is set in a CompactHabitYearMap.
 */
export function isDateSetInYearBitsets(map: CompactHabitYearMap | undefined, dateStr: string): boolean {
  if (!map) return false;
  const parsed = parseDateToDayIndex(dateStr);
  if (!parsed) return false;
  const b64 = map[String(parsed.year)];
  if (!b64) return false;
  const buf = base64ToBytes(b64, BYTES_PER_YEAR_BITSET);
  return (buf[parsed.dayIndex >> 3] & (1 << (parsed.dayIndex & 7))) !== 0;
}

/**
 * Expands CompactHabitYearMap (optionally restricted to specific years) back to YYYY-MM-DD[].
 */
export function decodeYearBitsetsToDates(map: CompactHabitYearMap, years?: number[]): string[] {
  const targetYears = years ? new Set(years.map(String)) : null;
  const results: string[] = [];

  for (const [yrStr, b64] of Object.entries(map)) {
    if (targetYears && !targetYears.has(yrStr)) continue;
    const yr = Number(yrStr);
    if (!Number.isInteger(yr)) continue;
    const buf = base64ToBytes(b64, BYTES_PER_YEAR_BITSET);
    const daysInYear = yr % 4 === 0 && (yr % 100 !== 0 || yr % 400 === 0) ? 366 : 365;
    for (let dayIdx = 0; dayIdx < daysInYear; dayIdx++) {
      if ((buf[dayIdx >> 3] & (1 << (dayIdx & 7))) !== 0) {
        results.push(dayIndexToDateStr(yr, dayIdx));
      }
    }
  }
  return results;
}

/**
 * Converts legacy verbose Record<dateStr, boolean> (including stale :false keys)
 * directly to compact year bitsets (~62 bytes per year per habit).
 */
export function migrateBoolMapToYearBitsets(dates: Record<string, boolean> | undefined): CompactHabitYearMap {
  if (!dates) return {};
  const truthy: string[] = [];
  for (const [k, v] of Object.entries(dates)) {
    if (v) truthy.push(k);
  }
  return encodeDatesToYearBitsets(truthy);
}

/**
 * Encodes 2-bit per-day states (0..3: e.g. Attendance Present=1/Absent=2/Late=3/Unmarked=0
 * or Heatmap intensity 0..3) into 92 bytes per year.
 */
export function encode2BitYearStates(entries: Array<{ date: string; state: 0 | 1 | 2 | 3 }>): CompactHabitYearMap {
  const buffers = new Map<number, Uint8Array>();
  for (const { date, state } of entries) {
    const parsed = parseDateToDayIndex(date);
    if (!parsed) continue;
    let buf = buffers.get(parsed.year);
    if (!buf) {
      buf = new Uint8Array(BYTES_PER_YEAR_2BIT);
      buffers.set(parsed.year, buf);
    }
    const byteIdx = parsed.dayIndex >> 2;
    const shift = (parsed.dayIndex & 3) * 2;
    buf[byteIdx] = (buf[byteIdx] & ~(0b11 << shift)) | ((state & 0b11) << shift);
  }

  const out: CompactHabitYearMap = {};
  for (const [yr, buf] of buffers.entries()) {
    if (buf.some((b) => b !== 0)) {
      out[String(yr)] = bytesToBase64(buf);
    }
  }
  return out;
}

export function get2BitDayState(map: CompactHabitYearMap | undefined, dateStr: string): 0 | 1 | 2 | 3 {
  if (!map) return 0;
  const parsed = parseDateToDayIndex(dateStr);
  if (!parsed) return 0;
  const b64 = map[String(parsed.year)];
  if (!b64) return 0;
  const buf = base64ToBytes(b64, BYTES_PER_YEAR_2BIT);
  const shift = (parsed.dayIndex & 3) * 2;
  return ((buf[parsed.dayIndex >> 2] >> shift) & 0b11) as 0 | 1 | 2 | 3;
}

/**
 * Removes empty strings, null, undefined, and empty nested objects from sparse maps
 * like Daily Planner blocks or date dictionaries so blank inputs take 0 bytes.
 */
export function pruneSparseObject<T extends Record<string, unknown>>(input: T): Partial<T> {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === null || v === undefined || v === '') continue;
    if (typeof v === 'object' && !Array.isArray(v)) {
      const inner = pruneSparseObject(v as Record<string, unknown>);
      if (Object.keys(inner).length > 0) {
        cleaned[k] = inner;
      }
    } else {
      cleaned[k] = v;
    }
  }
  return cleaned as Partial<T>;
}

/**
 * Browser-native gzip compression using CompressionStream (zero dependencies).
 * Returns null if unsupported in the current environment.
 */
export async function gzipString(text: string): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}

export async function gunzipToString(bytes: Uint8Array): Promise<string | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  } catch {
    return null;
  }
}
