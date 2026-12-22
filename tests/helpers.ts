import type { PackageUnit, Product } from "../shared/types";
import { type AppConfig, createConfig } from "../src/config";
import { computeUnitPrice } from "../src/units";

export function makeProduct(overrides: Partial<Product> = {}): Product {
  const price = overrides.price ?? 5;
  const packageSize =
    overrides.packageSize === undefined ? 1 : overrides.packageSize;
  const packageUnit: PackageUnit | null =
    overrides.packageUnit === undefined ? "l" : overrides.packageUnit;

  return {
    chain: "GBarbosa",
    chainSlug: "gbarbosa",
    name: "Leite Integral 1l",
    brand: "Marca",
    ean: null,
    price,
    listPrice: null,
    packageSize,
    packageUnit,
    unitPrice: overrides.unitPrice ?? computeUnitPrice(price, packageSize),
    url: "https://example.test/produto",
    imageUrl: null,
    collectedAt: "2026-01-01T00:00:00.000Z",
    access: "public",
    ...overrides,
  };
}

export function makeConfig(overrides: Record<string, unknown> = {}): AppConfig {
  return createConfig({
    ENABLE_REVERSE_API: "true",
    CONTACT_EMAIL: "teste@example.com",
    MERCADAPP_CLIENT_ID: "client-de-teste",
    ...overrides,
  });
}
