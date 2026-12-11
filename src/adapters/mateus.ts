/**
 * Adapter do Grupo Mateus (Mateus Mais) — API anônima do catálogo.
 *
 * O endpoint é o mesmo usado pelo SPA público da rede. Ele não é documentado,
 * portanto a fonte fica no Tier B (feature flag) e não deve ser ligada sem
 * revisão de ToS. A praça padrão é Fortaleza/CE; pode ser trocada por ambiente.
 */

import type { PackageUnit, Product } from "../../shared/types";
import type { AppConfig, ChainConfig } from "../config";
import { HttpClient, type HttpClientLike, HttpError } from "../http";
import { computeUnitPrice, parsePackage } from "../units";
import { cleanEan, finiteFloat, positiveFloat, positiveInt } from "../utils";
import { AdapterError, BaseAdapter } from "./base";

const BASE_URL = "https://app.mateusmais.com.br";
const SEARCH_PATH = "/api/products/internal/v1/service/priority";
const MARKETS_PATH = "/api/products/market-category-group/";
const INDEX =
  "SHOWCASE_catalog_product_api_index_PROD_total_quantity_sold_desc";
const SERVICE = "meilisearch";

const MARKET_CACHE = new Map<string, string>();

export function clearMateusMarkets(): void {
  MARKET_CACHE.clear();
}

function marketCacheKey(config: AppConfig): string {
  return [
    config.mateusCityCode,
    config.mateusLatitude,
    config.mateusLongitude,
  ].join("|");
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export class MateusAdapter extends BaseAdapter {
  private readonly client: HttpClientLike;
  private readonly config: AppConfig;
  private readonly pageSize: number;
  private marketId: string;

  constructor(
    chain: ChainConfig,
    config: AppConfig,
    client?: HttpClientLike,
    marketId?: string,
    pageSize?: number,
  ) {
    super(chain);
    this.config = config;
    this.client = client ?? new HttpClient(chain.slug, config);
    this.marketId = marketId ?? config.mateusMarketId;
    this.pageSize = pageSize ?? config.pageSize;
  }

  async fetch(term: string, maxPages?: number): Promise<Product[]> {
    const query = (term ?? "").trim();
    if (!query) return [];

    const marketId = await this.resolveMarketId();
    const pages = Math.max(1, maxPages ?? this.config.maxPages);
    const products: Product[] = [];

    for (let page = 0; page < pages; page += 1) {
      const params = new URLSearchParams({
        page: String(page),
        hitsPerPage: String(this.pageSize),
        query,
        facetFilters: JSON.stringify([
          [`market_id:${marketId}`],
          ["for_sale:true"],
        ]),
      }).toString();

      const body = {
        facets: ["specification.*", "brand", "nodes"],
        params,
        index: INDEX,
        service: SERVICE,
        market_priority: { market_ids: [marketId] },
      };

      const payload = asRecord(
        await this.client.postJson(`${BASE_URL}${SEARCH_PATH}`, body),
      );
      if (!payload || !("hits" in payload)) {
        throw new AdapterError("resposta inesperada");
      }
      const hits = payload.hits;
      if (!Array.isArray(hits)) throw new AdapterError("resposta inesperada");
      if (hits.length === 0) break;

      for (const rawHit of hits) {
        const hit = asRecord(rawHit);
        if (!hit) continue;
        const product = this.parseHit(hit, marketId);
        if (product) products.push(product);
      }

      const nbPages = positiveInt(payload.nbPages);
      if (nbPages !== null && page + 1 >= nbPages) break;
      if (hits.length < this.pageSize) break;
    }

    return products;
  }

  private async resolveMarketId(): Promise<string> {
    if (this.marketId) return this.marketId;

    const cached = MARKET_CACHE.get(marketCacheKey(this.config));
    if (cached) {
      this.marketId = cached;
      return cached;
    }

    let payload: unknown;
    try {
      payload = await this.client.getJson(`${BASE_URL}${MARKETS_PATH}`, {
        latitude: this.config.mateusLatitude,
        longitude: this.config.mateusLongitude,
        city_code: this.config.mateusCityCode,
      });
    } catch (error) {
      const message =
        error instanceof HttpError ? error.message : "falha de conexão";
      throw new AdapterError(
        `não foi possível resolver a loja Mateus: ${message}`,
      );
    }

    if (Array.isArray(payload)) {
      for (const rawGroup of payload) {
        const group = asRecord(rawGroup);
        if (!group) continue;
        if (asString(group.name).toLowerCase() !== "mercado") continue;
        const markets = Array.isArray(group.markets) ? group.markets : [];
        for (const rawMarket of markets) {
          const market = asRecord(rawMarket);
          if (!market) continue;
          if (market.online_sell && market.id) {
            this.marketId = String(market.id);
            MARKET_CACHE.set(marketCacheKey(this.config), this.marketId);
            return this.marketId;
          }
        }
      }
    }

    throw new AdapterError(
      "loja do Grupo Mateus não encontrada para a praça configurada",
    );
  }

  private parseHit(
    hit: Record<string, unknown>,
    marketId: string,
  ): Product | null {
    if (hit.for_sale !== undefined && !hit.for_sale) return null;
    if (hit.is_active === false) return null;

    const name = asString(hit.name);
    const price = positiveFloat(hit.sale_price) ?? positiveFloat(hit.price);
    if (!name || price === null) return null;

    const stock = finiteFloat(hit.amount_in_stock);
    if (stock !== null && stock <= 0) return null;

    let listPrice = positiveFloat(hit.price);
    if (listPrice !== null && listPrice <= price) listPrice = null;

    let [packageSize, packageUnit] = measurePackage(
      hit.measure,
      hit.measure_type,
    );
    if (packageSize === null) {
      [packageSize, packageUnit] = parsePackage(name);
    }

    const objectId = hit.objectID ?? hit.id;
    const url = objectId
      ? `https://www.mateusmais.com.br/produtos/${marketId}/${String(objectId)}`
      : "https://www.mateusmais.com.br/";
    const brand = asString(hit.brand) || null;

    return {
      chain: this.chain.name,
      chainSlug: this.chain.slug,
      name,
      brand,
      ean: cleanEan(hit.barcode),
      price,
      listPrice,
      packageSize,
      packageUnit,
      unitPrice: computeUnitPrice(price, packageSize),
      url,
      imageUrl: asString(hit.image) || asString(hit.small_image) || null,
      collectedAt: new Date().toISOString(),
      access: "reverse",
    };
  }

  close(): void {
    this.client.close();
  }
}

export function measurePackage(
  measure: unknown,
  measureType: unknown,
): [number | null, PackageUnit | null] {
  const value = positiveFloat(measure);
  const type = asString(measureType).toLowerCase();
  if (value === null || !type) return [null, null];

  if (["g", "grama", "gramas"].includes(type)) return [value * 0.001, "kg"];
  if (["kg", "quilograma", "quilogramas"].includes(type)) return [value, "kg"];
  if (["ml", "mililitro", "mililitros"].includes(type))
    return [value * 0.001, "l"];
  if (["l", "lt", "litro", "litros"].includes(type)) return [value, "l"];
  if (["un", "unid", "unidade", "unidades"].includes(type))
    return [value, "un"];
  return [null, null];
}
