import { describe, expect, it } from "vitest";

import type { TableRow } from "../shared/types";
import { safeFilename, toCsv } from "../web/lib/format";

function makeRow(overrides: Partial<TableRow> = {}): TableRow {
  return {
    key: "1",
    product: "Leite Integral 1L",
    chain: "Atacadão",
    chainSlug: "atacadao",
    price: 5.49,
    size: "1 L",
    discount: "10%",
    url: "https://example.test/produto",
    highlight: "Menor geral",
    ...overrides,
  };
}

describe("toCsv", () => {
  it("mantém o formato sem aspas quando não há separador", () => {
    expect(toCsv([makeRow()])).toContain(
      "Leite Integral 1L;Atacadão;5,49;1 L;10%;https://example.test/produto;Menor geral",
    );
  });

  it("escapa ponto e vírgula, aspas e quebras de linha", () => {
    const csv = toCsv([
      makeRow({
        product: 'Arroz "Tipo 1"; 5kg',
        chain: "Loja\nNova",
      }),
    ]);

    expect(csv).toContain('"Arroz ""Tipo 1""; 5kg"');
    expect(csv).toContain('"Loja\nNova"');
  });

  it("neutraliza injeção de fórmula em campos de texto", () => {
    const csv = toCsv([
      makeRow({
        product: '=HYPERLINK("https://evil.test")',
        chain: "@SUM(1+1)",
      }),
      makeRow({
        key: "2",
        product: "+1+1",
        chain: "-2+3",
      }),
    ]);

    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'@SUM");
    expect(csv).toContain("'+1+1");
    expect(csv).toContain("'-2+3");
    expect(csv).not.toMatch(/;(=|@|\+|-)"/);
  });
});

describe("safeFilename", () => {
  it("remove caracteres perigosos e sempre termina em .csv", () => {
    const name = safeFilename("../../Leite Integral 1L");
    expect(name).toMatch(/^radar-preco-leite-integral-1l-\d{8}\.csv$/);
    expect(name).not.toContain("..");
    expect(name).not.toContain("/");
  });

  it("usa um fallback quando o termo não gera slug", () => {
    expect(safeFilename("///")).toMatch(/^radar-preco-busca-\d{8}\.csv$/);
  });
});
