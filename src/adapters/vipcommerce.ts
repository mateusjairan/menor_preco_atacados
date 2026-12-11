/**
 * Adapter VipCommerce (Tier B) — catálogo anônimo de lojas white-label.
 *
 * O fluxo é o mesmo do front-end público: resolve organização/filial pelo
 * domínio, faz login anônimo da loja e consulta a busca. A chave de loja é
 * pública no bundle da plataforma, mas não é versionada: configure
 * `VIPCOMMERCE_LOJA_KEY`.
 */

import type { Product } from "../../shared/types";
import type { AppConfig, ChainConfig } from "../config";
import { HttpClient, type HttpClientLike, HttpError } from "../http";
import { computeUnitPrice, parsePackage } from "../units";
import { cleanEan, positiveInt, positiveLocalizedFloat } from "../utils";
import { AdapterError, BaseAdapter } from "./base";

const BASE_URL = "https://services.vipcommerce.com.br/api-admin/v1";
const IMAGE_BASE =
  "https://produto-assets-vipcommerce-com-br.br-se1.magaluobjects.com/250x250/";
const FILIAL_ID = 1;
const CENTRO_ID = 1;
const SESSION_TTL_MS = 10 * 60 * 1000;

interface VipSession {
  organizationId: number;
  host: string;
  token: string;
  expiresAt: number;
}

const SESSION_CACHE = new Map<string, VipSession>();

export function clearVipCommerceSessions(): void {
  SESSION_CACHE.clear();
}

function tokenExpiration(token: string): number {
  const encoded = token.split(".")[1];
  if (encoded) {
    try {
      const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
      const padded = normalized.padEnd(
        Math.ceil(normalized.length / 4) * 4,
        "=",
      );
      const payload = JSON.parse(atob(padded)) as { exp?: number };
      if (typeof payload.exp === "number") {
        return payload.exp * 1000 - 30_000;
      }
    } catch {
      // token opaco: usa o TTL local
    }
  }
  return Date.now() + SESSION_TTL_MS;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export class VipCommerceAdapter extends BaseAdapter {
  private readonly client: HttpClientLike;
  private readonly config: AppConfig;
  private readonly pageSize: number;
  private organizationId: number | null = null;
  private host: string | null = null;
  private logged = false;

  constructor(
    chain: ChainConfig,
    config: AppConfig,
    client?: HttpClientLike,
    pageSize = 20,
  ) {
    super(chain);
    this.config = config;
    this.client = client ?? new HttpClient(chain.slug, config);
    this.pageSize = pageSize;
  }

  async fetch(term: string, maxPages?: number): Promise<Product[]> {
    const query = (term ?? "").trim();
    if (!query) return [];

    const [organizationId, server] = await this.resolveContext();
    await this.login(organizationId, server);

    const pages = Math.max(1, maxPages ?? this.config.maxPages);
    const products: Product[] = [];

    for (let page = 1; page <= pages; page += 1) {
      const path =
        `/org/${organizationId}/filial/${FILIAL_ID}/` +
        `centro_distribuicao/${CENTRO_ID}/loja/buscas/produtos/termo/` +
        encodeURIComponent(query);

      const payload = asRecord(
        await this.client.getJson(`${BASE_URL}${path}`, { page }),
      );
      if (!payload) throw new AdapterError("resposta inesperada");

      const data = asRecord(payload.data);
      if (!data || !("produtos" in data)) {
        throw new AdapterError("resposta inesperada");
      }
      const items = data.produtos;
      if (!Array.isArray(items)) throw new AdapterError("resposta inesperada");
      if (items.length === 0) break;

      for (const rawItem of items) {
        const item = asRecord(rawItem);
        if (!item) continue;
        const product = this.parseProduct(item);
        if (product) products.push(product);
      }

      const paginator = asRecord(payload.paginator);
      const totalPages = paginator ? positiveInt(paginator.total_pages) : null;
      if (totalPages !== null && page >= totalPages) break;
      if (items.length < this.pageSize) break;
    }

    return products;
  }

  private async resolveContext(): Promise<[number, string]> {
    if (this.organizationId !== null && this.host !== null) {
      return [this.organizationId, this.host];
    }

    const cached = SESSION_CACHE.get(this.chain.slug);
    if (cached && cached.expiresAt > Date.now()) {
      this.organizationId = cached.organizationId;
      this.host = cached.host;
      this.logged = true;
      this.client.headers.OrganizationId = String(cached.organizationId);
      this.client.headers.DomainKey = cached.host;
      this.client.headers.Authorization = `Bearer ${cached.token}`;
      this.client.headers["sessao-id"] = crypto.randomUUID().replace(/-/g, "");
      return [cached.organizationId, cached.host];
    }
    if (cached) SESSION_CACHE.delete(this.chain.slug);

    if (!this.chain.baseUrl) {
      throw new AdapterError("rede sem catálogo configurado");
    }

    const host = (new URL(this.chain.baseUrl).hostname || "").replace(
      /^www\./,
      "",
    );
    const payload = asRecord(
      await this.client.getJson(
        `${BASE_URL}/organizacoes/filiais/dominio/${encodeURIComponent(host)}`,
      ),
    );
    if (!payload) throw new AdapterError("resposta inesperada");

    const data = asRecord(payload.data);
    if (!data) throw new AdapterError("resposta inesperada");
    const organization = asRecord(data.organizacao) ?? {};
    const organizationId = positiveInt(organization.id);
    if (organizationId === null) {
      throw new AdapterError("organização não encontrada para o domínio");
    }

    // Algumas lojas só aceitam login no domínio servidor, que pode diferir do
    // domínio da vitrine retornado por `base_url`.
    let server = asString(organization.enderecoServidor);
    if (!server) server = host;
    server = server.replace(/^www\./, "");

    this.organizationId = organizationId;
    this.host = server;
    this.client.headers.OrganizationId = String(organizationId);
    this.client.headers.DomainKey = server;
    return [organizationId, server];
  }

  private async login(organizationId: number, server: string): Promise<void> {
    if (this.logged) return;
    const key = this.config.vipCommerceLojaKey;
    if (!key) {
      throw new AdapterError(
        "VIPCOMMERCE_LOJA_KEY não configurada; consulte docs/api/vipcommerce.md",
      );
    }

    const payload = asRecord(
      await this.client.postJson(
        `${BASE_URL}/org/${organizationId}/auth/loja/login`,
        { domain: server, username: "loja", key },
      ),
    );
    if (!payload) throw new AdapterError("resposta inesperada");
    const token = payload.data;
    if (typeof token !== "string" || !token) {
      throw new AdapterError("login da loja não retornou token");
    }

    this.client.headers.Authorization = `Bearer ${token}`;
    this.client.headers["sessao-id"] = crypto.randomUUID().replace(/-/g, "");
    this.logged = true;
    SESSION_CACHE.set(this.chain.slug, {
      organizationId,
      host: server,
      token,
      expiresAt: tokenExpiration(token),
    });
  }

  private parseProduct(item: Record<string, unknown>): Product | null {
    if (item.disponivel === false) return null;
    const name = asString(item.descricao);
    const price = positiveLocalizedFloat(item.preco);
    if (!name || price === null) return null;

    let listPrice = positiveLocalizedFloat(item.preco_original);
    if (listPrice !== null && listPrice <= price) listPrice = null;

    const [packageSize, packageUnit] = parsePackage(name);
    const objectId = item.produto_id;
    const link = asString(item.link);
    const baseUrl = (this.chain.baseUrl ?? "").replace(/\/+$/, "");
    const url =
      objectId !== undefined && objectId !== null && link
        ? `${baseUrl}/produto/${String(objectId)}/${link}`
        : `${baseUrl}/`;
    const image = asString(item.imagem);
    const brand = asString(item.marca) || null;

    return {
      chain: this.chain.name,
      chainSlug: this.chain.slug,
      name,
      brand,
      ean: cleanEan(item.codigo_barras),
      price,
      listPrice,
      packageSize,
      packageUnit,
      unitPrice: computeUnitPrice(price, packageSize),
      url,
      imageUrl: image ? `${IMAGE_BASE}${image}` : null,
      collectedAt: new Date().toISOString(),
      access: "reverse",
    };
  }

  close(): void {
    this.client.close();
  }
}

/** Exposto para testes de mensagens. */
export function vipCommerceErrorMessage(error: unknown): string {
  return error instanceof HttpError ? error.message : "falha de conexão";
}
