import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearSingleFlight, runSingleFlight } from "../src/single-flight";

beforeEach(() => {
  clearSingleFlight();
});

describe("runSingleFlight", () => {
  it("coalesce chamadas concorrentes para a mesma chave", async () => {
    let resolveTask: ((value: string) => void) | undefined;
    const task = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveTask = resolve;
        }),
    );

    const first = runSingleFlight("leite", task);
    const second = runSingleFlight("leite", task);

    expect(task).toHaveBeenCalledTimes(1);
    resolveTask?.("ok");

    await expect(first).resolves.toBe("ok");
    await expect(second).resolves.toBe("ok");
  });

  it("mantém chaves diferentes independentes", async () => {
    const left = vi.fn(async () => "leite");
    const right = vi.fn(async () => "arroz");

    await expect(runSingleFlight("a", left)).resolves.toBe("leite");
    await expect(runSingleFlight("b", right)).resolves.toBe("arroz");
    expect(left).toHaveBeenCalledTimes(1);
    expect(right).toHaveBeenCalledTimes(1);
  });

  it("remove a entrada após erro para permitir retry", async () => {
    const task = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce("ok");

    await expect(runSingleFlight("a", task)).rejects.toThrow("boom");
    await expect(runSingleFlight("a", task)).resolves.toBe("ok");
    expect(task).toHaveBeenCalledTimes(2);
  });
});
