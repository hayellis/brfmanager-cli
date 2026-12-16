/**
 * Keys whose values are secrets or personal data the CLI never prints in tables. `--json` prints
 * raw responses, but passes them through `redactSensitive` at any depth.
 */
export const SENSITIVE_KEYS = new Set([
  "accessToken",
  "access_token",
  "refreshToken",
  "refresh_token",
  "id_token",
  "idToken",
  "token",
  "password",
  "client_secret",
  "clientSecret",
  "personalNumber",
  "personal_number",
  "personnummer",
  "ssn",
]);

/** A copy of `value` with every SENSITIVE_KEYS entry, at any depth, replaced by "[redacted]". */
export function redactSensitive<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => redactSensitive(v)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SENSITIVE_KEYS.has(k) && v !== null && v !== "" ? "[redacted]" : redactSensitive(v)]),
    ) as T;
  }
  return value;
}
