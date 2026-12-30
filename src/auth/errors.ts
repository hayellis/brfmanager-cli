import { stripControlChars } from "../sanitize.js";

export class BrfManagerAuthError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(stripControlChars(message));
    this.name = "BrfManagerAuthError";
  }
}

export class BrfManagerLoginError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(stripControlChars(message));
    this.name = "BrfManagerLoginError";
  }
}
