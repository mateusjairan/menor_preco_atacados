import { SUGGESTIONS } from "../lib/suggestions";

interface EmptyStateProps {
  chainCount: number;
  onPick: (term: string) => void;
}

export function EmptyState({ chainCount, onPick }: EmptyStateProps) {
  return (
    <section className="card empty">
      <h2>Como começar</h2>
      <p className="muted">
        Digite um produto e compare o preço por litro, quilo ou unidade entre as
        redes selecionadas.
      </p>
      <div className="suggestions">
        {SUGGESTIONS.map((suggestion) => (
          <button
            type="button"
            className="suggestion"
            key={suggestion}
            onClick={() => onPick(suggestion)}
          >
            {suggestion}
          </button>
        ))}
      </div>
      <p className="hint hint--small">
        {chainCount} redes disponíveis. Itens sem tamanho identificado ficam
        fora do ranking por unidade.
      </p>
    </section>
  );
}
