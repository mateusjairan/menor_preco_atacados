import { describe, expect, it } from "vitest";

import type { BasketChainResult } from "../shared/types";
import {
  buildBasketResponseFromSnapshot,
  filterSnapshotChains,
} from "../src/snapshot-service";
import type { PublishedSnapshot } from "../src/snapshot-store";

function chainResult(
  chainSlug: string,
  overrides: Partial<BasketChainResult> = {},
): BasketChainResult {
  return {
    chain: chainSlug,
    chainSlug,
    city: null,
    marketName: null,
    total: null,
    found: 0,
    totalItems: 12,
    coverage: 0,
    complete: false,
    items: [],
    missing: [],
    error: null,
    elapsedMs: 10,
    ...overrides,
  };
}

function oldSnapshot(chains: BasketChainResult[]): PublishedSnapshot {
  return {
    runId: 2,
    runDate: "2026-12-22",
    capturedAt: "2026-12-22T06:00:00.000Z",
    publishedAt: "2026-12-22T06:30:00.000Z",
    chains,
  };
}

describe("filterSnapshotChains", () => {
  it("ignora rede removida da configuração atual em snapshot antigo", () => {
    const snapshot = oldSnapshot([
      chainResult("saoluiz", { total: 120 }),
      chainResult("rcenter", { total: 110 }),
    ]);

    const chains = filterSnapshotChains(snapshot);

    expect(chains.map((chain) => chain.chainSlug)).toEqual(["saoluiz"]);
  });

  it("ignora redes desconhecidas e Tier C/não implementadas", () => {
    const snapshot = oldSnapshot([
      chainResult("atacadao", { total: 100 }),
      chainResult("assai", { total: 90 }),
      chainResult("rede-antiga", { total: 80 }),
    ]);

    const chains = filterSnapshotChains(snapshot);

    expect(chains.map((chain) => chain.chainSlug)).toEqual(["atacadao"]);
  });

  it("mantém apenas redes implementadas ao montar a resposta da cesta", () => {
    const snapshot = oldSnapshot([
      chainResult("saoluiz", { total: 120 }),
      chainResult("rcenter", { total: 110 }),
    ]);

    const response = buildBasketResponseFromSnapshot(snapshot);

    expect(response.chains).toEqual(["saoluiz"]);
    expect(response.partial.map((chain) => chain.chainSlug)).toEqual([
      "saoluiz",
    ]);
  });
});
