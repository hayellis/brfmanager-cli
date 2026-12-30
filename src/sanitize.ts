/** C0 controls except tab/newline/CR, DEL and C1 controls: the bytes that start terminal escape sequences. */
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

/** A copy of JSON-like `value` with control characters removed from every string and object key, at any depth. */
export function stripControlChars<T>(value: T): T {
  if (typeof value === "string") return value.replace(CONTROL_CHARS, "") as T;
  if (Array.isArray(value)) return value.map((v) => stripControlChars(v)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [stripControlChars(k), stripControlChars(v)])) as T;
  }
  return value;
}
