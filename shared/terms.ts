import { BASKET_ITEMS } from "./basket";

/** Termos monitorados na captura: 12 itens da cesta + sugestões da busca. */
export const SEARCH_SUGGESTIONS = [
  "leite integral 1l",
  "arroz 5kg",
  "detergente",
  "café 500g",
  "coca cola 2l",
];

export const BASKET_SEARCH_TERMS = [
  ...new Set(BASKET_ITEMS.map((item) => item.searchTerm)),
];

export const MONITORED_TERMS = [
  ...new Set([...BASKET_SEARCH_TERMS, ...SEARCH_SUGGESTIONS]),
];
