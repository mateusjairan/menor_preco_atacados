/**
 * Adapter Mercadapp/Merconnect (Tier B).
 *
 * Um único adaptador atende as redes cearenses na plataforma: São Luiz,
 * Super Lagoa, Carnaúba, Araripe, Moranguinho, Super MiniBox, Armazém Fortali
 * e Super Cumbuco. O fluxo é o mesmo do front-end público: token OAuth
 * `client_credentials` (client_id público do bundle, configurado por ambiente)
 * e busca por loja em `mapp/v3/markets/{marketId}/items/search`.
 *
 * O token OAuth é anônimo e fica apenas em memória por isolate; nenhum token
 * de usuário é usado ou versionado.
 */

import type { Product } from "../../shared/types";
import type { AppConfig, ChainConfig } from "../config";
import { HttpClient, type HttpClientLike, HttpError } from "../http";
import { computeUnitPrice, parsePackage } from "../units";
import {
  cleanEan,
  finiteFloat,
  positiveFloat,
  positiveInt,
  safeHttpUrl,
} from "../utils";
import { AdapterError, BaseAdapter } from "./base";

const BASE_URL = "https://merconnect.mercadapp.com.br";
const TOKEN_PATH = "/oauth/token";
const SEARCH_PATH = "/mapp/v3/markets";
const DEFAULT_TOKEN_TTL_SECONDS = 3600;

interface MercadappToken {
  token: string;
  expiresAt: number;
}

const TOKEN_CACHE = new Map<string, MercadappToken>();

export function clearMercadappTokens(): void {
  TOKEN_CACHE.clear();
}

function tokenCacheKey(config: AppConfig): string {
  return `${config.mercadappOrigin}|${config.mercadappClientId}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function httpErrorDetail(error: unknown): string {
  if (error instanceof HttpError) {
    const status = error.status ? ` (HTTP ${error.status})` : "";
    return `${error.message}${status}`;
  }
  return error instanceof Error ? error.message : "falha de conexão";
}

function firstImage(item: Record<string, unknown>): string {
  const direct = asString(item.image);
  if (direct) return direct;
  const images = Array.isArray(item.images) ? item.images : [];
  for (const raw of images) {
    if (typeof raw === "string" && raw.trim()) return raw.trim();
    const record = asRecord(raw);
    const url = asString(record?.url) || asString(record?.image);
    if (url) return url;
  }
  return "";
}

export class MercadappAdapter extends BaseAdapter {
  private readonly client: HttpClientLike;
  private readonly config: AppConfig;
  private readonly pageSize: number;
  private authorized = false;

  constructor(
    chain: ChainConfig,
    config: AppConfig,
    client?: HttpClientLike,
    pageSize = 50,
  ) {
    super(chain);
    this.config = config;
    this.client = client ?? new HttpClient(chain.slug, config);
    this.pageSize = pageSize;
  }

  async fetch(term: string, maxPages?: number): Promise<Product[]> {
    const query = (term ?? "").trim();
    if (!query) return [];

    if (!this.chain.brandId || !this.chain.marketId) {
      throw new AdapterError("loja Mercadapp sem brandId/marketId configurado");
    }

    await this.authorize();

    const pages = Math.max(1, maxPages ?? this.config.maxPages);
    const products: Product[] = [];

    for (let page = 1; page <= pages; page += 1) {
      let payload: unknown;
      try {
        payload = await this.client.getJson(
          `${BASE_URL}${SEARCH_PATH}/${this.chain.marketId}/items/search`,
          { page, query },
        );
      } catch (error) {
        if (error instanceof HttpError) {
          throw new AdapterError(`Mercadapp: ${httpErrorDetail(error)}`);
        }
        throw error;
      }

      const root = asRecord(payload);
      if (!root || !Array.isArray(root.mixes)) {
        throw new AdapterError("resposta inesperada");
      }

      let rawCount = 0;
      for (const rawMix of root.mixes) {
        const mix = asRecord(rawMix);
        if (!mix) continue;
        const items = Array.isArray(mix.items) ? mix.items : [];
        for (const rawItem of items) {
          rawCount += 1;
          const item = asRecord(rawItem);
          if (!item) continue;
          const product = this.parseProduct(item);
          if (product) products.push(product);
        }
      }

      if (rawCount === 0) break;
      if (root.has_next_page === false) break;
      if (root.has_next_page !== true && rawCount < this.pageSize) break;
    }

    return products;
  }

  private async authorize(): Promise<void> {
    if (this.authorized) return;

    const clientId = this.config.mercadappClientId.trim();
    if (!clientId) {
      throw new AdapterError(
        "MERCADAPP_CLIENT_ID não configurada; consulte docs/api/mercadapp.md",
      );
    }

    const origin = this.config.mercadappOrigin.replace(/\/+$/, "");
    this.client.headers.Origin = origin;
    this.client.headers.Referer = `${origin}/`;

    const key = tokenCacheKey(this.config);
    const cached = TOKEN_CACHE.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      this.applyToken(cached.token);
      return;
    }
    if (cached) TOKEN_CACHE.delete(key);

    let payload: unknown;
    try {
      payload = await this.client.postJson(`${BASE_URL}${TOKEN_PATH}`, {
        client_id: clientId,
        grant_type: "client_credentials",
      });
    } catch (error) {
      if (error instanceof HttpError) {
        throw new AdapterError(`Mercadapp: ${httpErrorDetail(error)}`);
      }
      throw error;
    }

    const record = asRecord(payload);
    const token = asString(record?.access_token);
    if (!token) {
      throw new AdapterError("Mercadapp: token OAuth não retornado");
    }

    const expiresIn =
      positiveInt(record?.expires_in) ?? DEFAULT_TOKEN_TTL_SECONDS;
    TOKEN_CACHE.set(key, {
      token,
      expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
    });
    this.applyToken(token);
  }

  private applyToken(token: string): void {
    this.client.headers.Authorization = `Bearer ${token}`;
    this.authorized = true;
  }

  private parseProduct(item: Record<string, unknown>): Product | null {
    const stock = finiteFloat(item.stock);
    if (stock !== null && stock <= 0) return null;

    const name =
      asString(item.description) ||
      asString(item.short_description) ||
      asString(item.name);
    if (!name) return null;

    const price = positiveFloat(item.price);
    if (price === null) return null;

    let listPrice =
      positiveFloat(item.original_price) ??
      positiveFloat(item.list_price) ??
      positiveFloat(item.regular_price);
    if (listPrice !== null && listPrice <= price) listPrice = null;

    const [packageSize, packageUnit] = parsePackage(name);
    const ean =
      cleanEan(item.bar_code) ?? cleanEan(item.ean) ?? cleanEan(item.barcode);

    const baseUrl = (this.chain.baseUrl ?? "").replace(/\/+$/, "");
    const marketId = this.chain.marketId ?? item.market_id ?? item.marketId;
    const sectionId = item.section_id ?? item.sectionId ?? "0";
    const productRef =
      asString(item.slug) ||
      (item.product_id !== undefined && item.product_id !== null
        ? String(item.product_id)
        : "") ||
      (item.id !== undefined && item.id !== null ? String(item.id) : "");
    const url = baseUrl
      ? productRef
        ? (safeHttpUrl(
            `${baseUrl}/loja/${String(marketId)}/categoria/${String(
              sectionId,
            )}/produto/${productRef}`,
          ) ?? baseUrl)
        : baseUrl
      : "";

    const image = firstImage(item);
    const imageUrl = image ? safeHttpUrl(image) : null;

    return {
      chain: this.chain.name,
      chainSlug: this.chain.slug,
      name,
      brand: asString(item.brand) || asString(item.brand_name) || null,
      ean,
      price,
      listPrice,
      packageSize,
      packageUnit,
      unitPrice: computeUnitPrice(price, packageSize),
      url,
      imageUrl,
      collectedAt: new Date().toISOString(),
      access: "reverse",
    };
  }

  close(): void {
    this.client.close();
  }
}
