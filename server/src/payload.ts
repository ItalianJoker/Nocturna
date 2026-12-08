/**
 * @fileoverview Shape guards for untrusted socket payloads. Every client
 * event is treated as `unknown` until these helpers narrow it.
 */

export type Obj = Record<string, unknown>;

export function asObject(value: unknown): Obj | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Obj)
    : null;
}

/** Non-empty trimmed string up to `max` chars, else null. */
export function asString(value: unknown, max = 256): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s || s.length > max) return null;
  return s;
}

/** Any string (possibly empty) up to `max` chars, else null. */
export function asLooseString(value: unknown, max = 256): string | null {
  if (typeof value !== 'string' || value.length > max) return null;
  return value;
}

export function asBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

export function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}
