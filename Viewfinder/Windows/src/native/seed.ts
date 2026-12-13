// IPC and structuredClone carry unsafe integers as canonical decimal strings.
// Only the JSON boundary converts them to unquoted numeric tokens.
export type Seed = number | string;
export const maximumSeed = '9223372036854775807';
export const seedError = '种子须为 0 至 9223372036854775807 的整数。';

export function readSeed(value: unknown): Seed | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  if (typeof value !== 'string') return;
  const digits = value.trim().replace(/^0+(?=\d)/, '');
  if (
    !/^\d+$/.test(digits) ||
    digits.length > maximumSeed.length ||
    (digits.length === maximumSeed.length && digits > maximumSeed)
  )
    return;
  const n = Number(digits);
  return Number.isSafeInteger(n) ? n : digits;
}

export function normalizeSeed(value: unknown): Seed {
  const result = readSeed(value);
  if (result === undefined) throw Error(seedError);
  return result;
}

export function nextSeed(value: Seed): Seed {
  const n = normalizeSeed(value);
  return n === maximumSeed ? 0 : normalizeSeed(String(BigInt(n) + 1n));
}

interface ExactJSON {
  parse(text: string, reviver: (key: string, value: unknown, context: { source?: string }) => unknown): any;
  rawJSON(text: string): unknown;
}
const exact = JSON as unknown as ExactJSON;

export function parseSeeds(text: string): any {
  return exact.parse(text, (key, value, context) => {
    if (key !== 'seed' || typeof value !== 'number' || Number.isSafeInteger(value)) return value;
    return normalizeSeed(context.source);
  });
}

export function stringifySeeds(value: any): string {
  return JSON.stringify(value, (key, item) => {
    if (key !== 'seed' || item == null) return item;
    if (typeof item !== 'number' && (typeof item !== 'string' || !/^\d+$/.test(item))) return item;
    const seed = normalizeSeed(item);
    return typeof seed === 'number' ? seed : exact.rawJSON(seed);
  });
}
