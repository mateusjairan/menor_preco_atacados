/**
 * Rate limit de entrada por cliente.
 *
 * Em produção usa o binding nativo `RATE_LIMITER` da Cloudflare, que é
 * compartilhado por localização. Em desenvolvimento e testes, ou quando o
 * binding não está configurado, cai para uma janela fixa em memória do isolate.
 *
 * A busca custa mais unidades que rotas baratas (`/api/chains`), porque cada
 * consulta pode disparar várias requisições contra os catálogos das redes.
 */

export const RATE_LIMIT_PERIOD_SECONDS = 60;
export const RATE_LIMIT_MAX_REQUESTS = 60;
export const SEARCH_RATE_LIMIT_COST = 5;
/** A cesta dispara 12 buscas por rede; pesa mais que uma busca simples. */
export const BASKET_RATE_LIMIT_COST = 10;
const MEMORY_MAX_ENTRIES = 10_000;

export interface RateLimitOptions {
  key: string;
  delta?: number;
}

export interface RateLimitOutcome {
  success: boolean;
}

export interface RateLimiter {
  limit(options: RateLimitOptions): Promise<RateLimitOutcome>;
}

/** Wrapper fino para o binding de rate limit da Cloudflare. */
export class CloudflareRateLimiter implements RateLimiter {
  constructor(private readonly binding: RateLimit) {}

  limit(options: RateLimitOptions): Promise<RateLimitOutcome> {
    return this.binding.limit(options);
  }
}

interface MemoryEntry {
  windowStart: number;
  count: number;
}

/**
 * Janela fixa em memória. Não substitui o binding da Cloudflare (não é
 * compartilhada entre isolates), mas mantém o Worker protegido em
 * desenvolvimento, testes e previews sem binding.
 */
export class MemoryRateLimiter implements RateLimiter {
  private readonly entries = new Map<string, MemoryEntry>();

  constructor(
    private readonly maxRequests = RATE_LIMIT_MAX_REQUESTS,
    private readonly windowMs = RATE_LIMIT_PERIOD_SECONDS * 1000,
    private readonly now: () => number = Date.now,
  ) {}

  async limit({ key, delta = 1 }: RateLimitOptions): Promise<RateLimitOutcome> {
    if (delta <= 0) return { success: true };

    const currentTime = this.now();
    const current = this.entries.get(key);

    if (
      current === undefined ||
      currentTime - current.windowStart >= this.windowMs
    ) {
      this.evictIfNeeded(key);
      this.entries.set(key, { windowStart: currentTime, count: delta });
      return { success: true };
    }

    // Mesma semântica do binding: a chamada passa enquanto o contador estiver
    // abaixo do limite, mesmo que o delta leve o total além dele.
    if (current.count >= this.maxRequests) return { success: false };

    current.count += delta;
    return { success: true };
  }

  reset(): void {
    this.entries.clear();
  }

  private evictIfNeeded(incomingKey: string): void {
    if (this.entries.size < MEMORY_MAX_ENTRIES) return;
    if (this.entries.has(incomingKey)) return;

    const oldest = this.entries.keys().next().value;
    if (oldest !== undefined) this.entries.delete(oldest);
  }
}

const memoryLimiter = new MemoryRateLimiter();

export function createRateLimiter(binding?: RateLimit): RateLimiter {
  return binding ? new CloudflareRateLimiter(binding) : memoryLimiter;
}

/** Usado apenas em testes. */
export function resetMemoryRateLimiter(): void {
  memoryLimiter.reset();
}

/**
 * Identifica o cliente atrás da Cloudflare. `CF-Connecting-IP` é injetado pela
 * borda e não deve ser confundido com headers enviados pelo cliente.
 */
export function clientKey(headers: Headers): string {
  const cloudflareIp = headers.get("cf-connecting-ip")?.trim();
  if (cloudflareIp) return cloudflareIp;

  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}
