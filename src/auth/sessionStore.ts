import path from "node:path";
import { readIfExists, writePrivate } from "../fs.js";

/** On-disk format of ~/.config/brfmanager/session.json. */
export interface StoredSession {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: string | null;
  clientId?: string | null;
  userId?: string | null;
  email?: string | null;
  /** Default cooperative (förening) chosen with `brfmanager-cli use`. */
  cooperativeId?: string | null;
  updatedAt?: string | null;
}

export interface JwtMetadata {
  sub?: string;
  email?: string;
  iat?: number;
  exp?: number;
  [key: string]: unknown;
}

export class SessionStore {
  readonly sessionFile: string;

  /** `seed` is used when no session.json exists (e.g. $BRFMANAGER_TOKEN). */
  constructor(
    configDir: string,
    private readonly seed?: StoredSession,
  ) {
    this.sessionFile = path.join(configDir, "session.json");
  }

  async get(): Promise<StoredSession | null> {
    const text = await readIfExists(this.sessionFile);
    if (!text) return this.usableSeed();
    const raw = JSON.parse(text) as Partial<StoredSession>;
    if (typeof raw.accessToken !== "string" || !raw.accessToken) return null;
    const meta = parseJwtMetadata(raw.accessToken);
    const jwtExp = jwtExpiresAt(meta);
    return {
      accessToken: raw.accessToken,
      refreshToken: raw.refreshToken ?? null,
      expiresAt: raw.expiresAt ?? (jwtExp ? jwtExp.toISOString() : null),
      clientId: raw.clientId ?? null,
      userId: raw.userId ?? userIdFromToken(raw.accessToken),
      email: raw.email ?? (typeof meta?.email === "string" ? meta.email : null),
      cooperativeId: raw.cooperativeId ?? null,
      updatedAt: raw.updatedAt ?? null,
    };
  }

  private usableSeed(): StoredSession | null {
    return this.seed?.accessToken ? { ...this.seed } : null;
  }

  async save(session: Omit<StoredSession, "updatedAt">): Promise<StoredSession> {
    const stored: StoredSession = { ...session, updatedAt: new Date().toISOString() };
    await writePrivate(this.sessionFile, JSON.stringify(stored, null, 2));
    return stored;
  }

  async setCooperative(cooperativeId: string | null): Promise<void> {
    // Saving would write $BRFMANAGER_TOKEN to disk, where it then overrides the variable.
    if (this.usableSeed() && !(await readIfExists(this.sessionFile))) {
      throw new Error("There is no saved login to store this in. With $BRFMANAGER_TOKEN, set $BRFMANAGER_COOPERATIVE_ID instead.");
    }
    const current = await this.get();
    if (!current) throw new Error("No cached session.");
    await this.save({
      accessToken: current.accessToken,
      refreshToken: current.refreshToken,
      expiresAt: current.expiresAt,
      clientId: current.clientId,
      userId: current.userId,
      email: current.email,
      cooperativeId,
    });
  }

  async clear(): Promise<boolean> {
    const { rm } = await import("node:fs/promises");
    try {
      await rm(this.sessionFile);
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw err;
    }
  }
}

/** Decodes a JWT payload without verifying it. Returns null for opaque (non-JWT) tokens. */
export function parseJwtMetadata(token: string | null | undefined): JwtMetadata | null {
  const payload = token?.split(".")[1];
  if (!payload) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return parsed && typeof parsed === "object" ? (parsed as JwtMetadata) : null;
  } catch {
    return null;
  }
}

export function jwtExpiresAt(meta: JwtMetadata | null): Date | null {
  return typeof meta?.exp === "number" ? new Date(meta.exp * 1000) : null;
}

export function userIdFromToken(token: string): string | null {
  const meta = parseJwtMetadata(token);
  for (const key of ["sub", "id", "userId"]) {
    const v = meta?.[key];
    if (typeof v === "string" && v) return v;
  }
  return null;
}

/** True if the session expires within `skewMs` (default 60s). */
export function isExpiringSoon(session: StoredSession, skewMs = 60_000, now = Date.now()): boolean {
  if (!session.expiresAt) return false;
  const exp = Date.parse(session.expiresAt);
  return Number.isFinite(exp) && exp - now <= skewMs;
}
