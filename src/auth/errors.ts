export class BrfManagerAuthError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "BrfManagerAuthError";
  }
}

export class BrfManagerLoginError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "BrfManagerLoginError";
  }
}
