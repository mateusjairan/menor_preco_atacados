/**
 * Orçamento de subrequests por invocação (Worker Free = 50).
 *
 * Conta HTTP (incluindo retries internos e chamadas de auth/token) e chamadas
 * D1. O pipeline reserva uma fatia para D1 e só permite que o HTTP consuma o
 * restante, mantendo o total abaixo do limite com margem.
 */

export interface SubrequestBudget {
  readonly limit: number;
  readonly used: number;
  readonly remaining: number;
  consume(count?: number): boolean;
}

export class SubrequestCounter implements SubrequestBudget {
  used = 0;

  constructor(readonly limit: number) {}

  get remaining(): number {
    return Math.max(0, this.limit - this.used);
  }

  consume(count = 1): boolean {
    if (count <= 0) return true;
    if (this.used + count > this.limit) return false;
    this.used += count;
    return true;
  }
}

/** Visão que nega consumo quando o restante do pai atingir `reserve`. */
export function createScopedBudget(
  parent: SubrequestBudget,
  reserve: number,
): SubrequestBudget {
  return {
    get limit() {
      return parent.limit;
    },
    get used() {
      return parent.used;
    },
    get remaining() {
      return Math.max(0, parent.remaining - reserve);
    },
    consume(count = 1) {
      if (count <= 0) return true;
      if (parent.remaining - reserve < count) return false;
      return parent.consume(count);
    },
  };
}
