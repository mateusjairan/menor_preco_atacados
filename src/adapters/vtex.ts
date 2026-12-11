/** Adapter VTEX (Tier A) — API pública de catálogo. */

import type { Product } from "../../shared/types";
import type { AppConfig, ChainConfig } from "../config";
import { HttpClient, type HttpClientLike } from "../http";
import { computeUnitPrice, parsePackage } from "../units";
import { cleanEan, positiveFloat, safeHttpUrl } from "../utils";
import { AdapterError, BaseAdapter } from "./base";

const SEARCH_PATH = "/api/catalog_system/pub/products/search";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export class VtexAdapter extends BaseAdapter {
  private readonly client: HttpClientLike;
  private readonly config: AppConfig;
  private readonly pageSize: number;

  constructor(
    chain: ChainConfig,
    config: AppConfig,
    client?: HttpClientLike,
    pageSize?: number,
  ) {
    super(chain);
    this.config = config;
    this.client = client ?? new HttpClient(chain.slug, config);
    this.pageSize = pageSize ?? config.pageSize;
  }

  async fetch(term: string, maxPages?: number): Promise<Product[]> {
    const query = (term ?? "").trim();
    if (!query) return [];
    if (!this.chain.baseUrl) {
      throw new AdapterError("rede sem catálogo configurado");
    }

    const pages = Math.max(1, maxPages ?? this.config.maxPages);
    const products: Product[] = [];

    for (let page = 0; page < pages; page += 1) {
      const start = page * this.pageSize;
      let payload: unknown;
      try {
        payload = await this.client.getJson(
          `${this.chain.baseUrl}${SEARCH_PATH}`,
          {
            ft: query,
            _from: start,
            _to: start + this.pageSize - 1,
          },
        );
      } catch (error) {
        if (error instanceof AdapterError) throw error;
        throw error;
      }

      if (!Array.isArray(payload)) {
        throw new AdapterError("resposta inesperada");
      }
      if (payload.length === 0) break;

      for (const raw of payload) {
        const record = asRecord(raw);
        if (record) products.push(...this.parseProduct(record));
      }

      if (payload.length < this.pageSize) break;
    }

    return products;
  }

  private parseProduct(raw: Record<string, unknown>): Product[] {
    const nameFallback = asString(raw.productName);
    const brand = asString(raw.brand) || null;
    const linkText = asString(raw.linkText);
    const baseUrl = this.chain.baseUrl ?? undefined;
    let link = safeHttpUrl(raw.link, baseUrl);
    if (!link && linkText && baseUrl) {
      link = safeHttpUrl(`${baseUrl}/${linkText}/p`);
    }

    const collectedAt = new Date().toISOString();
    const products: Product[] = [];
    const items = Array.isArray(raw.items) ? raw.items : [];

    for (const rawItem of items) {
      const item = asRecord(rawItem);
      if (!item) continue;

      const offer = bestOffer(item.sellers);
      if (!offer) continue;

      const name = asString(item.name) || nameFallback;
      if (!name) continue;

      const price = positiveFloat(offer.Price);
      if (price === null) continue;

      const listPrice = positiveFloat(offer.ListPrice);
      const [packageSize, packageUnit] = parsePackage(name);

      products.push({
        chain: this.chain.name,
        chainSlug: this.chain.slug,
        name,
        brand,
        ean: cleanEan(item.ean),
        price,
        listPrice,
        packageSize,
        packageUnit,
        unitPrice: computeUnitPrice(price, packageSize),
        url: link || this.chain.baseUrl || "",
        imageUrl: safeHttpUrl(firstImage(item.images)),
        collectedAt,
        access: "public",
      });
    }

    return products;
  }

  close(): void {
    this.client.close();
  }
}

/** Menor preço entre sellers com estoque disponível. */
function bestOffer(sellers: unknown): Record<string, unknown> | null {
  if (!Array.isArray(sellers)) return null;
  let best: { price: number; offer: Record<string, unknown> } | null = null;

  for (const rawSeller of sellers) {
    const seller = asRecord(rawSeller);
    if (!seller) continue;
    const offer = asRecord(seller.commertialOffer);
    if (!offer) continue;
    const available = positiveFloat(offer.AvailableQuantity);
    if (available === null) continue;
    const price = positiveFloat(offer.Price);
    if (price === null) continue;
    if (best === null || price < best.price) {
      best = { price, offer };
    }
  }

  return best?.offer ?? null;
}

function firstImage(images: unknown): string | null {
  if (!Array.isArray(images)) return null;
  for (const rawImage of images) {
    const image = asRecord(rawImage);
    if (!image) continue;
    const url = asString(image.imageUrl);
    if (url) return url;
  }
  return null;
}
