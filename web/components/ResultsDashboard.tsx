import { type RefObject, useMemo, useState } from "react";

import type { SearchResponse, TableRow } from "../../shared/types";
import {
  downloadCsv,
  formatBRL,
  formatDateTime,
  formatNumber,
  formatPct,
  formatSize,
  formatUnitPrice,
  safeFilename,
  toCsv,
} from "../lib/format";
import { PriceBars } from "./PriceBars";

interface ResultsDashboardProps {
  data: SearchResponse;
  anchorRef?: RefObject<HTMLElement | null>;
}

function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`;
}

function Metric({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail: string;
  tone?: "positive";
}) {
  return (
    <article className={`metric ${tone ? `metric--${tone}` : ""}`}>
      <span className="metric__label">{label}</span>
      <strong className="metric__value">{value}</strong>
      <span className="metric__detail">{detail}</span>
    </article>
  );
}

function KpiGrid({
  data,
  anchorRef,
}: {
  data: SearchResponse;
  anchorRef?: RefObject<HTMLElement | null>;
}) {
  const { ranking, summary } = data;
  const best = ranking.bestOverall;
  const failureDetail =
    summary.errors > 0
      ? ` · ${summary.errors} ${summary.errors === 1 ? "falha" : "falhas"}`
      : "";
  const savingsTone =
    ranking.comparableSavingsPct !== null && ranking.comparableSavingsPct > 0
      ? "positive"
      : undefined;

  return (
    <section
      className="metrics"
      id="menor-preco"
      ref={anchorRef}
      tabIndex={-1}
      aria-label="Menor preço e indicadores da busca"
    >
      <Metric
        label="Menor preço"
        value={best ? formatBRL(best.price) : "—"}
        detail={
          best
            ? `${truncate(best.chain, 28)} · ${formatSize(
                best.packageSize,
                best.packageUnit,
              )}`
            : "Sem item com tamanho identificado"
        }
      />
      <Metric
        label="Economia"
        value={formatPct(ranking.comparableSavingsPct)}
        detail={
          ranking.comparableSavingsPct !== null
            ? "mesmo produto/tamanho"
            : "sem par comparável"
        }
        tone={savingsTone}
      />
      <Metric
        label="Cobertura"
        value={`${summary.chainsWithResults}/${summary.chainsTotal}`}
        detail={`redes com resultado${failureDetail}`}
      />
      <Metric
        label="Comparáveis"
        value={formatNumber(summary.comparableProducts)}
        detail={`${formatNumber(summary.totalProducts)} coletados · ${formatNumber(
          summary.missingSize,
        )} sem tamanho`}
      />
    </section>
  );
}

function ReferenceCard({ data }: { data: SearchResponse }) {
  const reference = data.reference;
  if (!reference) {
    return (
      <section className="card">
        <h2>Produto de referência</h2>
        <p className="muted">
          Nenhum item com tamanho identificado para comparar por unidade.
        </p>
      </section>
    );
  }

  const { product, comparison } = reference;

  return (
    <section className="card">
      <div className="section-head">
        <div>
          <h2>Produto de referência</h2>
          <p className="muted">
            Comparação justa pelo conteúdo total da embalagem.
          </p>
        </div>
        <span className="tag">EAN {product.ean ?? "não informado"}</span>
      </div>

      <div className="reference">
        <div className="reference__info">
          <h3>{product.name}</h3>
          <p className="muted">
            {product.chain} ·{" "}
            {formatSize(product.packageSize, product.packageUnit)}
            {product.brand ? ` · ${product.brand}` : ""}
          </p>
          {product.unitPrice !== null && (
            <p className="reference__unit">
              {formatUnitPrice(product.unitPrice, product.packageUnit)}
              {product.url && (
                <>
                  {" · "}
                  <a
                    href={product.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    abrir oferta
                  </a>
                </>
              )}
            </p>
          )}
        </div>
        <div className="reference__price">
          <span>Preço</span>
          <strong>{formatBRL(product.price)}</strong>
        </div>
      </div>

      {comparison.length >= 2 ? (
        <PriceBars comparison={comparison} />
      ) : (
        <p className="muted">
          O mesmo produto/tamanho não aparece em outra rede nesta busca; não há
          comparação direta.
        </p>
      )}
    </section>
  );
}

function MarketRead({ data }: { data: SearchResponse }) {
  return (
    <section className="card">
      <h2>Leitura do mercado</h2>
      <ul className="insights">
        {data.insights.map((insight) => (
          <li key={insight}>{insight}</li>
        ))}
      </ul>
    </section>
  );
}

type SortKey =
  | "product"
  | "chain"
  | "price"
  | "size"
  | "discount"
  | "highlight";
type SortDirection = "asc" | "desc";
type DiscountFilter = "all" | "with" | "without";
type HighlightFilter = "all" | "best" | "group" | "none";

interface TableFilters {
  product: string;
  chain: string;
  minPrice: string;
  maxPrice: string;
  size: string;
  discount: DiscountFilter;
  highlight: HighlightFilter;
}

const EMPTY_FILTERS: TableFilters = {
  product: "",
  chain: "all",
  minPrice: "",
  maxPrice: "",
  size: "",
  discount: "all",
  highlight: "all",
};

function normalizeFilter(value: string): string {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

function discountValue(row: TableRow): number {
  return Number.parseInt(row.discount, 10) || 0;
}

function compareRows(left: TableRow, right: TableRow, key: SortKey): number {
  switch (key) {
    case "price":
      return left.price - right.price;
    case "discount":
      return discountValue(left) - discountValue(right);
    case "size": {
      const leftSize = left.size === "—" ? "\uffff" : left.size;
      const rightSize = right.size === "—" ? "\uffff" : right.size;
      return leftSize.localeCompare(rightSize, "pt-BR");
    }
    case "chain":
      return left.chain.localeCompare(right.chain, "pt-BR");
    case "highlight":
      return left.highlight.localeCompare(right.highlight, "pt-BR");
    default:
      return left.product.localeCompare(right.product, "pt-BR");
  }
}

function SortableHeader({
  label,
  columnKey,
  sort,
  onSort,
  numeric,
}: {
  label: string;
  columnKey: SortKey;
  sort: { key: SortKey; direction: SortDirection } | null;
  onSort: (key: SortKey) => void;
  numeric?: boolean;
}) {
  const active = sort?.key === columnKey;
  const direction = active ? sort.direction : null;
  const ariaSort: "ascending" | "descending" | "none" =
    direction === "asc"
      ? "ascending"
      : direction === "desc"
        ? "descending"
        : "none";

  return (
    <th
      scope="col"
      className={numeric ? "num" : undefined}
      aria-sort={ariaSort}
    >
      <button
        type="button"
        className={`th-sort ${numeric ? "th-sort--num" : ""}`}
        onClick={() => onSort(columnKey)}
      >
        <span>{label}</span>
        <span
          className={`sort-icon ${active ? "sort-icon--active" : ""}`}
          aria-hidden="true"
        >
          {direction === "asc" ? "▲" : direction === "desc" ? "▼" : "↕"}
        </span>
      </button>
    </th>
  );
}

function ResultsTable({ data }: { data: SearchResponse }) {
  const [filters, setFilters] = useState<TableFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<{
    key: SortKey;
    direction: SortDirection;
  } | null>(null);

  const chains = useMemo(
    () =>
      [...new Set(data.rows.map((row) => row.chain))].sort((left, right) =>
        left.localeCompare(right, "pt-BR"),
      ),
    [data.rows],
  );

  const visibleRows = useMemo(() => {
    const product = normalizeFilter(filters.product);
    const size = normalizeFilter(filters.size);
    const parsedMin = filters.minPrice === "" ? null : Number(filters.minPrice);
    const parsedMax = filters.maxPrice === "" ? null : Number(filters.maxPrice);
    const minPrice =
      parsedMin !== null && Number.isFinite(parsedMin)
        ? parsedMin
        : Number.NEGATIVE_INFINITY;
    const maxPrice =
      parsedMax !== null && Number.isFinite(parsedMax)
        ? parsedMax
        : Number.POSITIVE_INFINITY;
    const hasPriceFilter =
      Number.isFinite(minPrice) || Number.isFinite(maxPrice);

    const rows = data.rows.filter((row) => {
      if (product && !normalizeFilter(row.product).includes(product)) {
        return false;
      }
      if (filters.chain !== "all" && row.chain !== filters.chain) return false;
      if (hasPriceFilter && (row.price < minPrice || row.price > maxPrice)) {
        return false;
      }
      if (size && !normalizeFilter(row.size).includes(size)) return false;
      if (filters.discount === "with" && row.discount === "") return false;
      if (filters.discount === "without" && row.discount !== "") return false;
      if (filters.highlight === "best" && row.highlight !== "Menor geral") {
        return false;
      }
      if (filters.highlight === "group" && row.highlight !== "Menor do grupo") {
        return false;
      }
      if (filters.highlight === "none" && row.highlight !== "") return false;
      return true;
    });

    if (sort === null) return rows;
    return [...rows].sort(
      (left, right) =>
        compareRows(left, right, sort.key) *
        (sort.direction === "asc" ? 1 : -1),
    );
  }, [data.rows, filters, sort]);

  const hasActiveFilters =
    filters.product !== "" ||
    filters.chain !== "all" ||
    filters.minPrice !== "" ||
    filters.maxPrice !== "" ||
    filters.size !== "" ||
    filters.discount !== "all" ||
    filters.highlight !== "all";

  const updateFilter = <Key extends keyof TableFilters>(
    key: Key,
    value: TableFilters[Key],
  ) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const toggleSort = (key: SortKey) => {
    setSort((current) =>
      current?.key === key
        ? {
            key,
            direction: current.direction === "asc" ? "desc" : "asc",
          }
        : { key, direction: "asc" },
    );
  };

  const clearFilters = () => setFilters(EMPTY_FILTERS);

  const handleExport = () => {
    downloadCsv(safeFilename(data.term), toCsv(visibleRows));
  };

  return (
    <section className="card">
      <div className="section-head">
        <div>
          <h2>Resultados</h2>
          <p className="muted">
            Ordenado pelo menor preço por unidade. Filtre por coluna para
            refinar.
          </p>
        </div>
        <div className="table-actions">
          <span className="table-counter">
            {formatNumber(visibleRows.length)} de{" "}
            {formatNumber(data.rows.length)} linhas
          </span>
          {hasActiveFilters && (
            <button type="button" className="link" onClick={clearFilters}>
              Limpar filtros
            </button>
          )}
          <button
            type="button"
            className="btn btn--ghost"
            onClick={handleExport}
            disabled={visibleRows.length === 0}
          >
            Exportar CSV
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <caption className="sr-only">
            Tabela de preços por rede, com filtros e ordenação por coluna.
          </caption>
          <thead>
            <tr>
              <SortableHeader
                label="Produto"
                columnKey="product"
                sort={sort}
                onSort={toggleSort}
              />
              <SortableHeader
                label="Rede"
                columnKey="chain"
                sort={sort}
                onSort={toggleSort}
              />
              <SortableHeader
                label="Preço"
                columnKey="price"
                sort={sort}
                onSort={toggleSort}
                numeric
              />
              <SortableHeader
                label="Tamanho"
                columnKey="size"
                sort={sort}
                onSort={toggleSort}
              />
              <SortableHeader
                label="Desconto"
                columnKey="discount"
                sort={sort}
                onSort={toggleSort}
                numeric
              />
              <SortableHeader
                label="Destaque"
                columnKey="highlight"
                sort={sort}
                onSort={toggleSort}
              />
              <th scope="col">Link</th>
            </tr>
            <tr className="filter-row">
              <th scope="col">
                <input
                  className="filter-input"
                  value={filters.product}
                  onChange={(event) =>
                    updateFilter("product", event.target.value)
                  }
                  placeholder="Filtrar produto…"
                  aria-label="Filtrar por produto"
                />
              </th>
              <th scope="col">
                <select
                  className="filter-input"
                  value={filters.chain}
                  onChange={(event) =>
                    updateFilter("chain", event.target.value)
                  }
                  aria-label="Filtrar por rede"
                >
                  <option value="all">Todas as redes</option>
                  {chains.map((chain) => (
                    <option key={chain} value={chain}>
                      {chain}
                    </option>
                  ))}
                </select>
              </th>
              <th scope="col" className="num">
                <div className="filter-range">
                  <input
                    className="filter-input filter-input--price"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={filters.minPrice}
                    onChange={(event) =>
                      updateFilter("minPrice", event.target.value)
                    }
                    placeholder="mín."
                    aria-label="Preço mínimo"
                  />
                  <span aria-hidden="true">–</span>
                  <input
                    className="filter-input filter-input--price"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={filters.maxPrice}
                    onChange={(event) =>
                      updateFilter("maxPrice", event.target.value)
                    }
                    placeholder="máx."
                    aria-label="Preço máximo"
                  />
                </div>
              </th>
              <th scope="col">
                <input
                  className="filter-input"
                  value={filters.size}
                  onChange={(event) => updateFilter("size", event.target.value)}
                  placeholder="Ex.: 1 L"
                  aria-label="Filtrar por tamanho"
                />
              </th>
              <th scope="col" className="num">
                <select
                  className="filter-input"
                  value={filters.discount}
                  onChange={(event) =>
                    updateFilter(
                      "discount",
                      event.target.value as DiscountFilter,
                    )
                  }
                  aria-label="Filtrar por desconto"
                >
                  <option value="all">Todos</option>
                  <option value="with">Com desconto</option>
                  <option value="without">Sem desconto</option>
                </select>
              </th>
              <th scope="col">
                <select
                  className="filter-input"
                  value={filters.highlight}
                  onChange={(event) =>
                    updateFilter(
                      "highlight",
                      event.target.value as HighlightFilter,
                    )
                  }
                  aria-label="Filtrar por destaque"
                >
                  <option value="all">Todos</option>
                  <option value="best">Menor geral</option>
                  <option value="group">Menor do grupo</option>
                  <option value="none">Sem destaque</option>
                </select>
              </th>
              <th scope="col">
                <button
                  type="button"
                  className="link filter-clear"
                  onClick={clearFilters}
                  disabled={!hasActiveFilters}
                >
                  Limpar
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={7} className="table-empty">
                  Nenhum resultado com os filtros atuais.
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => (
                <tr
                  key={row.key}
                  className={row.highlight ? "row--highlight" : ""}
                >
                  <td className="product-cell" title={row.product}>
                    {row.product}
                  </td>
                  <td>{row.chain}</td>
                  <td className="num price-cell">{formatBRL(row.price)}</td>
                  <td>{row.size}</td>
                  <td className="num">{row.discount || "—"}</td>
                  <td>
                    {row.highlight === "Menor geral" && (
                      <span className="badge badge--best">Menor geral</span>
                    )}
                    {row.highlight === "Menor do grupo" && (
                      <span className="badge badge--group">Menor do grupo</span>
                    )}
                    {row.highlight === "" && <span className="muted">—</span>}
                  </td>
                  <td>
                    {row.url ? (
                      <a
                        href={row.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="table-link"
                      >
                        Abrir
                      </a>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {data.similarGroups > 0 && (
        <p className="hint hint--small">
          {data.similarGroups} grupo(s) usam correspondência aproximada de nome.
          Confira o produto antes de comprar.
        </p>
      )}
    </section>
  );
}

function SourcesPanel({ data }: { data: SearchResponse }) {
  const { summary } = data;
  const notes = [
    `${formatNumber(summary.comparableProducts)} itens comparáveis`,
    `${formatNumber(summary.missingSize)} sem tamanho`,
    `${formatNumber(summary.similarGroups)} grupos aproximados`,
  ];

  return (
    <details className="card sources">
      <summary>
        <span>Fontes e qualidade dos dados</span>
        <span className="sources__count">{data.sources.length} redes</span>
      </summary>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Rede</th>
              <th scope="col" className="num">
                Itens
              </th>
              <th scope="col" className="num">
                Tempo
              </th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {data.sources.map((source) => (
              <tr key={source.slug}>
                <td>{source.chain}</td>
                <td className="num">{formatNumber(source.items)}</td>
                <td className="num">{formatNumber(source.elapsedMs)} ms</td>
                <td>
                  <span
                    className={
                      source.status === "OK"
                        ? "status status--ok"
                        : "status status--error"
                    }
                  >
                    {source.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint hint--small">{notes.join(" · ")}</p>
      {data.cached && (
        <p className="hint hint--small">
          Esta resposta veio do cache; os tempos acima são da coleta original.
        </p>
      )}
      <p className="hint hint--small">
        Coletado em {formatDateTime(summary.collectedAt)}. Preço de catálogo
        público; pode variar por loja/CEP e não inclui preço de clube ou
        fidelidade. O Assaí não entra na comparação por não expor catálogo
        público de produtos.
      </p>
    </details>
  );
}

function Footer({ data }: { data: SearchResponse }) {
  return (
    <footer className="footer">
      <p>
        Coletado em {formatDateTime(data.summary.collectedAt)} · busca gerada em{" "}
        {formatDateTime(data.generatedAt)}.
      </p>
      <p>
        Preço de catálogo público; pode variar por loja/CEP. Projeto não
        afiliado às redes citadas.
      </p>
    </footer>
  );
}

export function ResultsDashboard({ data, anchorRef }: ResultsDashboardProps) {
  const sourceNote =
    data.source === "snapshot" && data.capturedAt
      ? `Preços capturados em ${formatDateTime(data.capturedAt)}${
          data.snapshotRunId ? ` · snapshot #${data.snapshotRunId}` : ""
        }.`
      : data.source === "live"
        ? "Busca ao vivo nos catálogos das redes."
        : null;

  return (
    <div className="dashboard">
      {sourceNote && <p className="cache-note">{sourceNote}</p>}
      <KpiGrid data={data} anchorRef={anchorRef} />
      {data.cached && (
        <p className="cache-note">
          Resposta do cache de 5 minutos. Os tempos em “Fontes” são da coleta
          original.
        </p>
      )}
      <ReferenceCard data={data} />
      <MarketRead data={data} />
      <ResultsTable data={data} key={data.generatedAt} />
      <SourcesPanel data={data} />
      <Footer data={data} />
    </div>
  );
}
