import type { ChainOffer } from "../../shared/types";
import { formatBRL, formatUnitPrice } from "../lib/format";

interface PriceBarsProps {
  comparison: ChainOffer[];
}

export function PriceBars({ comparison }: PriceBarsProps) {
  const max = Math.max(...comparison.map((offer) => offer.product.price), 1);

  return (
    <div
      className="bars"
      role="img"
      aria-label="Comparação de preços do produto de referência por rede."
    >
      {comparison.map((offer, index) => {
        const width = Math.max(4, (offer.product.price / max) * 100);
        // A largura vem de classes CSS pré-definidas para manter a CSP sem
        // `style-src 'unsafe-inline'`. Arredonda para cima em passos de 5%.
        const level = Math.min(100, Math.max(5, Math.ceil(width / 5) * 5));
        return (
          <div
            className={`bar-row ${index === 0 ? "bar-row--best" : ""}`}
            key={`${offer.chain}-${offer.product.name}`}
          >
            <div className="bar-chain" title={offer.chain}>
              {offer.chain}
              {index === 0 && <span className="bar-best">Menor</span>}
            </div>
            <div className="bar-track">
              <div className={`bar-fill bar-fill--${level}`} />
            </div>
            <div className="bar-value">
              <strong>{formatBRL(offer.product.price)}</strong>
              <small>
                {formatUnitPrice(
                  offer.product.unitPrice,
                  offer.product.packageUnit,
                )}
              </small>
            </div>
          </div>
        );
      })}
    </div>
  );
}
