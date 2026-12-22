/** Cliente HTTP com fetch nativo, timeout por request, retry e rate limit. */

import type { SubrequestBudget } from "./budget";
import type { AppConfig } from "./config";
import { log } from "./logger";
import { sleep } from "./utils";

export class HttpError extends Error {
  readonly message: string;
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "HttpError";
    this.message = message;
    this.status = status;
  }
}

export interface QueryParams {
  [key: string]: string | number | boolean | null | undefined;
}

export interface HttpClientLike {
  headers: Record<string, string>;
  getJson(url: string, params?: QueryParams): Promise<unknown>;
  postJson(url: string, body: unknown, params?: QueryParams): Promise<unknown>;
  close(): void;
}

const RETRY_STATUSES = new Set([429, 500, 502, 503, 504]);

export interface HttpClientOptions {
  timeout?: number;
  minInterval?: number;
  maxRetries?: number;
  backoff?: number[];
  fetchImpl?: typeof fetch;
}

export class HttpClient implements HttpClientLike {
  readonly chain: string;
  readonly headers: Record<string, string>;
  private readonly timeout: number;
  private readonly minInterval: number;
  private readonly maxRetries: number;
  private readonly backoff: number[];
  private readonly fetchImpl: typeof fetch;
  private readonly upstreamLimiter?: RateLimit;
  private readonly subrequestBudget?: SubrequestBudget;
  private readonly activeControllers = new Set<AbortController>();
  private lastRequestAt: number | null = null;
  private closed = false;

  constructor(
    chain: string,
    config: AppConfig,
    options: HttpClientOptions = {},
  ) {
    this.chain = chain;
    this.timeout = options.timeout ?? config.httpTimeout;
    this.minInterval =
      options.minInterval ?? 1 / Math.max(0.1, config.rateLimitPerSecond);
    this.maxRetries = options.maxRetries ?? 2;
    this.backoff = options.backoff ?? [0.5, 1.5];
    this.upstreamLimiter = config.upstreamRateLimiter;
    this.subrequestBudget = config.subrequestBudget;
    // No Workers, `fetch` precisa ser chamado com `this` = globalThis.
    this.fetchImpl = (options.fetchImpl ?? fetch).bind(globalThis);
    this.headers = {
      "User-Agent": config.userAgent,
      Accept: "application/json",
      "Accept-Language": "pt-BR",
    };
  }

  private async throttle(): Promise<void> {
    if (this.minInterval > 0) {
      const now = Date.now();
      if (this.lastRequestAt === null) {
        this.lastRequestAt = now;
      } else {
        const wait = this.minInterval * 1000 - (now - this.lastRequestAt);
        this.lastRequestAt = now + Math.max(0, wait);
        if (wait > 0) await sleep(wait);
      }
    }

    // Limite compartilhado por localização entre isolates. O throttle local
    // continua valendo para dev/testes sem o binding.
    if (this.upstreamLimiter) {
      try {
        const outcome = await this.upstreamLimiter.limit({ key: this.chain });
        if (!outcome.success) {
          throw new HttpError("limite de requisições atingido", 429);
        }
      } catch (error) {
        if (error instanceof HttpError) throw error;
        // Binding indisponível não deve derrubar a fonte; o throttle local e
        // o backoff continuam protegendo o catálogo.
        log("warn", "upstream_rate_limiter_failure", {
          chain: this.chain,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private buildUrl(url: string, params?: QueryParams): string {
    if (!params) return url;
    const query = Object.entries(params)
      .filter(([, value]) => value !== null && value !== undefined)
      .map(
        ([key, value]) =>
          `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`,
      )
      .join("&");
    if (!query) return url;
    const separator = url.includes("?") ? "&" : "?";
    return `${url}${separator}${query}`;
  }

  private async requestJson(
    target: string,
    method: "GET" | "POST",
    body?: unknown,
  ): Promise<unknown> {
    let attempts = 0;

    while (true) {
      if (this.subrequestBudget && !this.subrequestBudget.consume(1)) {
        throw new HttpError("orçamento de subrequests esgotado");
      }
      await this.throttle();
      if (this.closed) throw new HttpError("cancelado");

      let response: Response;
      const controller = new AbortController();
      this.activeControllers.add(controller);
      const timer = setTimeout(() => controller.abort(), this.timeout * 1000);
      try {
        response = await this.fetchImpl(target, {
          method,
          headers: this.headers,
          body: method === "POST" ? JSON.stringify(body) : undefined,
          redirect: "follow",
          signal: controller.signal,
        });
      } catch (error) {
        const detail =
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : String(error);
        console.warn(`HTTP ${this.chain}: ${detail}`);
        if (this.closed) throw new HttpError("cancelado");
        if (error instanceof Error && error.name === "AbortError") {
          throw new HttpError("tempo esgotado");
        }
        if (error instanceof Error && error.name === "TimeoutError") {
          throw new HttpError("tempo esgotado");
        }
        throw new HttpError("falha de conexão");
      } finally {
        clearTimeout(timer);
        this.activeControllers.delete(controller);
      }

      const status = response.status;
      if (RETRY_STATUSES.has(status) && attempts < this.maxRetries) {
        const base =
          this.backoff[Math.min(attempts, this.backoff.length - 1)] ?? 1;
        // Backoff exponencial (base * 2^attempt) com jitter de 50–100%.
        const jitter = 0.5 + Math.random() * 0.5;
        const delay = base * 2 ** attempts * jitter;
        await sleep(delay * 1000);
        attempts += 1;
        continue;
      }

      if (status === 403) throw new HttpError("acesso bloqueado", status);
      if (status === 429) throw new HttpError("bloqueio temporário", status);
      if (status >= 500) throw new HttpError("instabilidade", status);
      if (status >= 400) throw new HttpError("resposta inesperada", status);

      try {
        return await response.json();
      } catch {
        throw new HttpError("resposta inesperada");
      }
    }
  }

  getJson(url: string, params?: QueryParams): Promise<unknown> {
    return this.requestJson(this.buildUrl(url, params), "GET");
  }

  postJson(url: string, body: unknown, params?: QueryParams): Promise<unknown> {
    this.headers["Content-Type"] = "application/json";
    return this.requestJson(this.buildUrl(url, params), "POST", body);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const controller of this.activeControllers) controller.abort();
    this.activeControllers.clear();
  }
}
