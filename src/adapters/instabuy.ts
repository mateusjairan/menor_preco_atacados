/**
 * Adapter Instabuy/IBEcom (Tier B) — plataforma suportada, sem rede ativa.
 *
 * O fluxo é o mesmo do front-end público: identifica a loja pelo storeId
 * público, envia `X-IB-Store-Id` e consulta a busca. A API fica em
 * `api.ibecom.com.br` e é protegida por Cloudflare; em alguns ambientes ela
 * responde 403/429. Nenhuma rede Instabuy está ativa no pool atual: o adapter
 * permanece disponível para futuras redes homologadas sem proteção anti-bot.
 */

import type { Product } from "../../shared/types";
import type { AppConfig, ChainConfig } from "../config";
import { HttpClient, type HttpClientLike, HttpError } from "../http";
import { computeUnitPrice, parsePackage } from "../units";
import { positiveFloat, positiveInt } from "../utils";
import { AdapterError, BaseAdapter } from "./base";

const API_BASE = "https://api.ibecom.com.br";
const ASSET_BASE = "https://assets.ibecom.com.br/";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function nestedList(value: unknown, keys: string[]): unknown[] | null {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  if (!record) return null;
  for (const key of keys) {
    const nested = record[key];
    if (Array.isArray(nested)) return nested;
    const nestedRecord = asRecord(nested);
    if (nestedRecord) {
      for (const nestedKey of keys) {
        const nestedValue = nestedRecord[nestedKey];
        if (Array.isArray(nestedValue)) return nestedValue;
      }
    }
  }
  return null;
}

function extractItems(payload: unknown): unknown[] | null {
  return nestedList(payload, ["data", "items", "products", "results", "list"]);
}

function extractStoreId(
  payload: unknown,
  subdomain: string,
  customDomain: string,
): string | null {
  const list =
    nestedList(payload, ["data", "items", "stores", "results", "store"]) ??
    (asRecord(payload) ? [payload] : []);
  let fallback: string | null = null;

  for (const raw of list) {
    const store = asRecord(raw);
    if (!store || store.id === undefined || store.id === null) continue;
    const id = String(store.id);
    if (fallback === null) fallback = id;

    const storeSubdomain = asString(store.subdomain);
    const storeCustomDomain = asString(store.custom_domain);
    if (
      (storeSubdomain && storeSubdomain === subdomain) ||
      (storeCustomDomain && storeCustomDomain === customDomain) ||
      list.length === 1
    ) {
      return id;
    }
  }

  return fallback;
}

function extractLastPage(root: Record<string, unknown> | null): number | null {
  if (!root) return null;
  const direct =
    positiveInt(root.last_page) ??
    positiveInt(root.total_pages) ??
    positiveInt(root.pages);
  if (direct !== null) return direct;

  for (const key of ["meta", "pagination", "page_info", "data"]) {
    const nested = asRecord(root[key]);
    if (!nested) continue;
    const value =
      positiveInt(nested.last_page) ??
      positiveInt(nested.total_pages) ??
      positiveInt(nested.pages);
    if (value !== null) return value;
  }
  return null;
}

function extractTotal(root: Record<string, unknown> | null): number | null {
  if (!root) return null;
  const direct =
    positiveInt(root.total) ??
    positiveInt(root.total_count) ??
    positiveInt(root.totalItems);
  if (direct !== null) return direct;

  for (const key of ["meta", "pagination", "data"]) {
    const nested = asRecord(root[key]);
    if (!nested) continue;
    const value =
      positiveInt(nested.total) ??
      positiveInt(nested.total_count) ??
      positiveInt(nested.totalItems);
    if (value !== null) return value;
  }
  return null;
}

export class InstabuyAdapter extends BaseAdapter {
  private readonly client: HttpClientLike;
  private readonly config: AppConfig;
  private readonly pageSize: number;
  private storeId: string | null = null;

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
    // O catálogo do Instabuy fica atrás do Cloudflare e o front-end envia
    // Origin/Referer da própria loja; enviar o mesmo contexto evita rejeição
    // por ausência de headers (sem contornar challenge/captcha).
    if (chain.baseUrl) {
      try {
        const origin = new URL(chain.baseUrl).origin;
        this.client.headers.Origin = origin;
        this.client.headers.Referer = `${origin}/`;
      } catch {
        // baseUrl inválida: o fetch falha depois com mensagem clara
      }
    }
  }

  async fetch(term: string, maxPages?: number): Promise<Product[]> {
    const query = (term ?? "").trim();
    if (!query) return [];

    await this.resolveStoreId();
    const pages = Math.max(1, maxPages ?? this.config.maxPages);
    const products: Product[] = [];

    for (let page = 1; page <= pages; page += 1) {
      let payload: unknown;
      try {
        payload = await this.client.getJson(
          `${API_BASE}/api_ecommerce/v5/search`,
          { search: query, page, N: this.pageSize },
        );
      } catch (error) {
        if (error instanceof HttpError) {
          const status = error.status ? ` (HTTP ${error.status})` : "";
          throw new AdapterError(`Instabuy: ${error.message}${status}`);
        }
        throw error;
      }

      const root = asRecord(payload);
      const items = extractItems(payload);
      if (items === null) throw new AdapterError("resposta inesperada");
      if (items.length === 0) break;

      for (const raw of items) {
        const item = asRecord(raw);
        if (!item) continue;
        const product = this.parseProduct(item);
        if (product) products.push(product);
      }

      const lastPage = extractLastPage(root);
      const total = extractTotal(root);
      if (lastPage !== null && page >= lastPage) break;
      if (total !== null && page * this.pageSize >= total) break;
      if (items.length < this.pageSize) break;
    }

    return products;
  }

  private async resolveStoreId(): Promise<string> {
    if (this.storeId) return this.storeId;

    if (this.chain.storeId) {
      this.storeId = this.chain.storeId;
      this.client.headers["X-IB-Store-Id"] = this.storeId;
      return this.storeId;
    }

    const host = this.chain.baseUrl
      ? new URL(this.chain.baseUrl).hostname.replace(/^www\./, "")
      : "";
    const subdomain = this.chain.subdomain ?? host.split(".")[0] ?? "";
    const customDomain = this.chain.customDomain ?? host;

    const attempts: Array<Record<string, string>> = [];
    if (subdomain) attempts.push({ subdomain });
    if (customDomain) attempts.push({ custom_domain: customDomain });

    let lastError: string | null = null;
    for (const params of attempts) {
      try {
        const payload = await this.client.getJson(
          `${API_BASE}/api_ecommerce/v5/stores`,
          params,
        );
        const storeId = extractStoreId(payload, subdomain, customDomain);
        if (storeId !== null) {
          this.storeId = storeId;
          this.client.headers["X-IB-Store-Id"] = storeId;
          return storeId;
        }
      } catch (error) {
        lastError =
          error instanceof HttpError
            ? `${error.message}${error.status ? ` (HTTP ${error.status})` : ""}`
            : "falha de conexão";
      }
    }

    throw new AdapterError(
      lastError
        ? `Instabuy indisponível: ${lastError}`
        : `loja ${this.chain.name} não encontrada no Instabuy`,
    );
  }

  private parseProduct(item: Record<string, unknown>): Product | null {
    const stock = asRecord(item.stock);
    if (stock && stock.has_available_stock === false) return null;

    const name = asString(item.name);
    if (!name) return null;

    const priceConfig = asRecord(item.price_config) ?? {};
    const discount = asRecord(priceConfig.price_discount);
    const crmPromo = asRecord(priceConfig.promo_crm_massive);
    const listPrice = positiveFloat(priceConfig.price);
    const price =
      positiveFloat(item.min_price_valid) ??
      positiveFloat(discount?.promo_price) ??
      positiveFloat(crmPromo?.price) ??
      listPrice;
    if (price === null) return null;

    const [packageSize, packageUnit] = parsePackage(name);
    const slug = asString(item.slug);
    const baseUrl = (this.chain.baseUrl ?? "").replace(/\/+$/, "");
    const url = slug ? `${baseUrl}/p/${slug}` : `${baseUrl}/`;
    const image = asString(item.image);
    const imageUrl = image
      ? image.startsWith("http")
        ? image
        : `${ASSET_BASE}ib.item.image.medium/m-${image}`
      : null;

    return {
      chain: this.chain.name,
      chainSlug: this.chain.slug,
      name,
      brand: asString(item.brand) || null,
      ean: null,
      price,
      listPrice: listPrice !== null && listPrice > price ? listPrice : null,
      packageSize,
      packageUnit,
      unitPrice: computeUnitPrice(price, packageSize),
      url,
      imageUrl,
      collectedAt: new Date().toISOString(),
      access: "public",
    };
  }

  close(): void {
    this.client.close();
  }
}
