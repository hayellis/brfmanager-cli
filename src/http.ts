export type FetchFn = typeof fetch;

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  headers?: Record<string, string>;
  bearerToken?: string;
  timeoutMs?: number;
}

export interface HttpClientOptions {
  baseUrl: string;
  fetch?: FetchFn;
  verbose?: boolean;
  log?: (line: string) => void;
}

/** Thin fetch wrapper: base URL, JSON bodies, bearer token, timeouts, verbose log. */
export class HttpClient {
  private readonly fetchFn: FetchFn;
  private readonly log: (line: string) => void;

  constructor(private readonly opts: HttpClientOptions) {
    this.fetchFn = opts.fetch ?? fetch;
    this.log = opts.log ?? ((line) => process.stderr.write(`${line}\n`));
  }

  get fetch(): FetchFn {
    return this.fetchFn;
  }

  get baseUrl(): string {
    return this.opts.baseUrl;
  }

  async request(path: string, options: RequestOptions = {}): Promise<Response> {
    const method = options.method ?? (options.body === undefined ? "GET" : "POST");
    const headers = new Headers({ Accept: "application/json", ...options.headers });
    if (options.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (options.bearerToken) headers.set("Authorization", `Bearer ${options.bearerToken}`);

    const url = new URL(path, this.opts.baseUrl);
    if (url.origin !== new URL(this.opts.baseUrl).origin) {
      // Never send the BRF Manager token to another host.
      throw new Error(`Refusing to call ${url.origin}: only ${this.opts.baseUrl} is allowed.`);
    }
    if (this.opts.verbose) this.log(`[brfmanager] ${method} ${url.pathname}${url.search}`);
    const started = performance.now();
    const response = await this.fetchFn(url, {
      method,
      headers,
      body: options.body === undefined ? undefined : typeof options.body === "string" ? options.body : JSON.stringify(options.body),
      signal: AbortSignal.timeout(options.timeoutMs ?? 60_000),
    });
    if (this.opts.verbose) {
      this.log(`[brfmanager]   -> ${response.status} in ${Math.round(performance.now() - started)}ms`);
    }
    return response;
  }
}
