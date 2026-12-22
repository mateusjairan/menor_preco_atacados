/**
 * Pipeline inicial de seed local: cria um snapshot publicado no D1 local
 * (`.wrangler/state`) para a SPA e a API terem dados imediatamente, sem
 * esperar o cron da madrugada e sem chamadas externas.
 *
 * Importante:
 * - roda SOMENTE no D1 local (`--local`); nunca use para produção/staging;
 * - substitui as tabelas de snapshot do banco local;
 * - os preços são determinísticos e de demonstração, não preços reais.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const databaseName = "radar-preco-ce-db";

const ITEM_CATALOG = {
  arroz: {
    name: "Arroz Tipo 1 5kg",
    brand: "Camil",
    packageSize: 5,
    packageUnit: "kg",
    price: 25.9,
  },
  feijao: {
    name: "Feijão Carioca 1kg",
    brand: "Kicaldo",
    packageSize: 1,
    packageUnit: "kg",
    price: 8.49,
  },
  oleo: {
    name: "Óleo de Soja 900ml",
    brand: "Liza",
    packageSize: 0.9,
    packageUnit: "l",
    price: 6.49,
  },
  acucar: {
    name: "Açúcar Refinado 5kg",
    brand: "União",
    packageSize: 5,
    packageUnit: "kg",
    price: 18.9,
  },
  cafe: {
    name: "Café Torrado e Moído 500g",
    brand: "Pilão",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 16.9,
  },
  leite: {
    name: "Leite Integral UHT 1L",
    brand: "Betânia",
    packageSize: 1,
    packageUnit: "l",
    price: 5.49,
  },
  macarrao: {
    name: "Macarrão Espaguete 500g",
    brand: "Renata",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 4.29,
  },
  farinha: {
    name: "Farinha de Trigo 1kg",
    brand: "Dona Benta",
    packageSize: 1,
    packageUnit: "kg",
    price: 5.29,
  },
  ovos: {
    name: "Ovos Brancos 12 Unidades",
    brand: "Fazenda",
    packageSize: 12,
    packageUnit: "un",
    price: 12.9,
  },
  pao: {
    name: "Pão Francês 500g",
    brand: null,
    packageSize: 0.5,
    packageUnit: "kg",
    price: 7.49,
  },
  sal: {
    name: "Sal Refinado Iodado 1kg",
    brand: "Cisne",
    packageSize: 1,
    packageUnit: "kg",
    price: 3.49,
  },
  manteiga: {
    name: "Manteiga com Sal 200g",
    brand: "Aviação",
    packageSize: 0.2,
    packageUnit: "kg",
    price: 10.9,
  },
};

const EXTRA_TERMS = {
  "leite integral 1l": {
    name: "Leite Integral 1L",
    brand: "Betânia",
    packageSize: 1,
    packageUnit: "l",
    price: 5.59,
  },
  "arroz 5kg": {
    name: "Arroz Tipo 1 5kg",
    brand: "Camil",
    packageSize: 5,
    packageUnit: "kg",
    price: 26.4,
  },
  detergente: {
    name: "Detergente Neutro 500ml",
    brand: "Ypê",
    packageSize: 0.5,
    packageUnit: "l",
    price: 3.49,
  },
  "café 500g": {
    name: "Café Torrado e Moído 500g",
    brand: "Pilão",
    packageSize: 0.5,
    packageUnit: "kg",
    price: 17.4,
  },
  "coca cola 2l": {
    name: "Refrigerante Coca-Cola 2L",
    brand: "Coca-Cola",
    packageSize: 2,
    packageUnit: "l",
    price: 9.99,
  },
};

function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function round4(value) {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

function sqlValue(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`número inválido: ${value}`);
    return String(value);
  }
  return `'${String(value).replaceAll("'", "''")}'`;
}

function insert(table, columns, values) {
  return `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${values
    .map(sqlValue)
    .join(", ")});`;
}

function fortalezaDate(now) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Fortaleza",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const server = await createServer({
  root,
  logLevel: "silent",
  appType: "custom",
  server: { middlewareMode: true },
});

try {
  const { BASKET_ITEMS } = await server.ssrLoadModule("/shared/basket.ts");
  const { MONITORED_TERMS } = await server.ssrLoadModule("/shared/terms.ts");
  const { CHAINS } = await server.ssrLoadModule("/src/config.ts");
  const { buildBasketChainResultFromChoices, selectBasketMatch } =
    await server.ssrLoadModule("/src/basket.ts");
  const { termKey } = await server.ssrLoadModule("/src/snapshot-store.ts");
  const { computeUnitPrice } = await server.ssrLoadModule("/src/units.ts");

  const chains = CHAINS.filter((chain) => chain.implemented);
  const now = new Date();
  const nowIso = now.toISOString();
  const runDate = fortalezaDate(now);
  const runId = 1;

  const productDefs = new Map();
  for (const item of BASKET_ITEMS) {
    productDefs.set(termKey(item.searchTerm), {
      term: item.searchTerm,
      ...ITEM_CATALOG[item.id],
    });
  }
  for (const term of MONITORED_TERMS) {
    const key = termKey(term);
    if (productDefs.has(key)) continue;
    const extra = EXTRA_TERMS[term];
    if (!extra) throw new Error(`sem catálogo de seed para o termo: ${term}`);
    productDefs.set(key, { term, ...extra });
  }

  const statements = [
    "DELETE FROM capture_term_products;",
    "DELETE FROM capture_terms;",
    "DELETE FROM price_history;",
    "DELETE FROM capture_run_chains;",
    "DELETE FROM products;",
    "DELETE FROM capture_runs;",
    "DELETE FROM sqlite_sequence WHERE name IN ('capture_runs', 'capture_run_chains', 'products', 'price_history');",
  ];

  statements.push(
    insert(
      "capture_runs",
      [
        "id",
        "run_date",
        "status",
        "started_at",
        "completed_at",
        "published_at",
        "total_chains",
        "chains_done",
        "chains_error",
        "last_error",
        "created_at",
        "updated_at",
      ],
      [
        runId,
        runDate,
        "completed",
        nowIso,
        nowIso,
        nowIso,
        chains.length,
        chains.length,
        0,
        null,
        nowIso,
        nowIso,
      ],
    ),
  );

  let productId = 0;
  let best = null;

  chains.forEach((chain, chainIndex) => {
    const priceFactor = round2(0.92 + chainIndex * 0.015);
    const chainProducts = new Map();
    for (const [key, def] of productDefs) {
      productId += 1;
      const price = round2(def.price * priceFactor);
      const unitPrice = round4(computeUnitPrice(price, def.packageSize));
      const url = `${chain.baseUrl ?? "https://example.invalid"}/?seed=${encodeURIComponent(chain.slug)}-${encodeURIComponent(key)}`;
      const product = {
        chain: chain.name,
        chainSlug: chain.slug,
        name: def.name,
        brand: def.brand,
        ean: null,
        price,
        listPrice: null,
        packageSize: def.packageSize,
        packageUnit: def.packageUnit,
        unitPrice,
        url,
        imageUrl: null,
        collectedAt: nowIso,
        access: chain.access === "public" ? "public" : "reverse",
      };
      chainProducts.set(key, { def, product, productId });
      const productKeyValue = `url:${url}`;
      statements.push(
        insert(
          "products",
          [
            "id",
            "chain_slug",
            "chain_name",
            "product_key",
            "name",
            "brand",
            "ean",
            "price",
            "list_price",
            "package_size",
            "package_unit",
            "unit_price",
            "url",
            "image_url",
            "access",
            "collected_at",
            "first_seen_at",
            "last_seen_at",
            "updated_at",
          ],
          [
            productId,
            chain.slug,
            chain.name,
            productKeyValue,
            product.name,
            product.brand,
            product.ean,
            product.price,
            product.listPrice,
            product.packageSize,
            product.packageUnit,
            product.unitPrice,
            product.url,
            product.imageUrl,
            product.access,
            nowIso,
            nowIso,
            nowIso,
            nowIso,
          ],
        ),
      );
      statements.push(
        `INSERT INTO price_history (run_id, product_id, chain_slug, product_key, price, list_price, unit_price, recorded_at) VALUES (${runId}, ${productId}, ${sqlValue(chain.slug)}, ${sqlValue(productKeyValue)}, ${sqlValue(product.price)}, ${sqlValue(product.listPrice)}, ${sqlValue(product.unitPrice)}, ${sqlValue(nowIso)});`,
      );
    }

    const choices = new Map();
    for (const item of BASKET_ITEMS) {
      const entry = chainProducts.get(termKey(item.searchTerm));
      if (!entry) throw new Error(`produto ausente para ${item.searchTerm}`);
      const choice = selectBasketMatch(item, [entry.product]);
      if (!choice) throw new Error(`item não casou no seed: ${item.id}`);
      choices.set(item.id, choice);
    }
    const result = buildBasketChainResultFromChoices(
      chain,
      choices,
      BASKET_ITEMS,
      null,
      0,
    );
    if (!best || (result.total !== null && result.total < best.total)) {
      best = { chain: chain.name, chainSlug: chain.slug, total: result.total };
    }

    statements.push(
      insert(
        "capture_run_chains",
        [
          "run_id",
          "chain_slug",
          "chain_name",
          "city",
          "market_name",
          "status",
          "attempts",
          "total",
          "found",
          "total_items",
          "coverage",
          "complete",
          "missing_json",
          "snapshot_json",
          "error",
          "started_at",
          "finished_at",
          "elapsed_ms",
          "created_at",
          "updated_at",
        ],
        [
          runId,
          chain.slug,
          chain.name,
          chain.city ?? null,
          chain.marketName ?? null,
          "done",
          1,
          result.total,
          result.found,
          result.totalItems,
          result.coverage,
          result.complete ? 1 : 0,
          JSON.stringify(result.missing),
          JSON.stringify(result),
          null,
          nowIso,
          nowIso,
          0,
          nowIso,
          nowIso,
        ],
      ),
    );

    for (const [key, entry] of chainProducts) {
      const productKeyValue = `url:${entry.product.url}`;
      statements.push(
        insert(
          "capture_terms",
          [
            "run_id",
            "chain_slug",
            "term_key",
            "term",
            "status",
            "error",
            "elapsed_ms",
            "updated_at",
          ],
          [runId, chain.slug, key, entry.def.term, "done", null, 0, nowIso],
        ),
      );
      statements.push(
        `INSERT INTO capture_term_products (run_id, chain_slug, term_key, product_id, product_key) VALUES (${runId}, ${sqlValue(chain.slug)}, ${sqlValue(key)}, ${entry.productId}, ${sqlValue(productKeyValue)});`,
      );
    }
  });

  const tempDir = mkdtempSync(join(tmpdir(), "radar-preco-seed-"));
  const sqlPath = join(tempDir, "seed.sql");
  try {
    writeFileSync(sqlPath, `${statements.join("\n")}\n`, "utf8");
    const result = spawnSync(
      process.execPath,
      [wrangler, "d1", "execute", databaseName, "--local", "--file", sqlPath],
      { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    if (result.status !== 0) {
      process.stderr.write(result.stdout ?? "");
      process.stderr.write(result.stderr ?? "");
      throw new Error(`wrangler d1 execute falhou (código ${result.status})`);
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }

  console.log(
    `Seed local concluído: ${chains.length} redes, ${productId} produtos, snapshot #${runId} (${runDate}). Melhor cesta: ${best?.chain} R$ ${best?.total?.toFixed(2) ?? "-"}.`,
  );
  console.log(
    "Dados de demonstração somente no D1 local (.wrangler/state); nenhum banco remoto foi alterado.",
  );
} finally {
  await server.close();
}
