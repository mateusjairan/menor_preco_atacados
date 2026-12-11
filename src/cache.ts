/**
 * Cache de busca em duas camadas:
 * - Cache API da Cloudflare (compartilhado entre isolates);
 * - Map em memória por isolate, como fallback local/testes.
 */

interface MemoryEntry {
  expiresAt: number;
  value: unknown;
}

const MEMORY_LIMIT = 64;
const CACHE_ORIGIN = "https://radar-preco-ce.internal";
const memory = new Map<string, MemoryEntry>();

function cacheRequest(key: string): Request {
  return new Request(
    `${CACHE_ORIGIN}/api/search?key=${encodeURIComponent(key)}`,
    { method: "GET" },
  );
}

export async function cacheGet(key: string): Promise<unknown | null> {
  if (typeof caches !== "undefined") {
    try {
      const cached = await caches.default.match(cacheRequest(key));
      if (cached) return (await cached.json()) as unknown;
    } catch {
      // Cache API indisponível (ex.: testes locais); segue para a memória.
    }
  }

  const entry = memory.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memory.delete(key);
    return null;
  }
  return entry.value;
}

export async function cachePut(
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> {
  if (ttlSeconds <= 0) return;

  if (memory.size >= MEMORY_LIMIT && !memory.has(key)) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
  memory.set(key, {
    expiresAt: Date.now() + ttlSeconds * 1000,
    value,
  });

  if (typeof caches !== "undefined") {
    try {
      await caches.default.put(
        cacheRequest(key),
        new Response(JSON.stringify(value), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": `max-age=${ttlSeconds}`,
          },
        }),
      );
    } catch {
      // A memória já cobre o isolate atual.
    }
  }
}

/** Usado apenas em testes. */
export function clearCache(): void {
  memory.clear();
}
