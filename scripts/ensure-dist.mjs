/**
 * `wrangler dev` exige que o diretório de assets exista. Durante o
 * desenvolvimento da API, o Vite serve a SPA; este placeholder evita que o
 * Wrangler falhe antes do primeiro `npm run build`.
 */

import { access, mkdir, writeFile } from "node:fs/promises";

await mkdir("dist", { recursive: true });

try {
  await access("dist/index.html");
} catch {
  await writeFile(
    "dist/index.html",
    "<!doctype html><title>Radar de Preço NE</title><p>Use o Vite em http://localhost:5173 ou rode npm run build.</p>",
    "utf8",
  );
}
