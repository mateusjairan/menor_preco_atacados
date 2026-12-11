/** Contrato comum dos adapters de rede. */

import type { Product } from "../../shared/types";
import type { ChainConfig } from "../config";

export class AdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdapterError";
  }
}

export interface Adapter {
  readonly chain: ChainConfig;
  readonly slug: string;
  readonly name: string;
  fetch(term: string, maxPages?: number): Promise<Product[]>;
  close(): void;
}

export abstract class BaseAdapter implements Adapter {
  readonly chain: ChainConfig;

  constructor(chain: ChainConfig) {
    this.chain = chain;
  }

  get slug(): string {
    return this.chain.slug;
  }

  get name(): string {
    return this.chain.name;
  }

  abstract fetch(term: string, maxPages?: number): Promise<Product[]>;

  close(): void {
    return;
  }
}
