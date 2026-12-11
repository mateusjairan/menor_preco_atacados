import type { ChainInfo } from "../../shared/types";

interface ChainPickerProps {
  chains: ChainInfo[];
  selected: Set<string>;
  onToggle: (slug: string) => void;
}

const GROUPS = [
  { tier: "A", label: "Atacado" },
  { tier: "B", label: "Regionais" },
] as const;

export function ChainPicker({ chains, selected, onToggle }: ChainPickerProps) {
  const outOfScope = chains.filter(
    (chain) => !chain.implemented && chain.slug !== "",
  );

  return (
    <div className="chain-picker">
      {GROUPS.map((group) => {
        const groupChains = chains.filter(
          (chain) => chain.tier === group.tier && chain.implemented,
        );
        if (groupChains.length === 0) return null;

        return (
          <fieldset className="chain-group" key={group.tier}>
            <legend>{group.label}</legend>
            <div className="chain-grid">
              {groupChains.map((chain) => {
                const checked = selected.has(chain.slug);
                return (
                  <label
                    className={[
                      "chain-chip",
                      checked ? "chain-chip--checked" : "",
                      chain.available ? "" : "chain-chip--disabled",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    key={chain.slug}
                    title={
                      chain.available
                        ? `${chain.name} · ${chain.region}`
                        : (chain.reason ?? "Fonte indisponível")
                    }
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!chain.available}
                      onChange={() => onToggle(chain.slug)}
                    />
                    <span className="chain-chip__body">
                      <span className="chain-chip__name">{chain.name}</span>
                      <span className="chain-chip__region">
                        {chain.available ? chain.region : chain.reason}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}

      {outOfScope.length > 0 && (
        <p className="hint hint--small">
          Fora da comparação:{" "}
          {outOfScope
            .map(
              (chain) =>
                `${chain.name} (${chain.reason ?? "fonte indisponível"})`,
            )
            .join(" · ")}
          .
        </p>
      )}
    </div>
  );
}
