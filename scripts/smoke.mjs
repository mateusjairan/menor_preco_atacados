/**
 * Smoke test do Worker real (wrangler dev local), sem chamar catálogos.
 *
 * Valida bindings, assets, headers de segurança e request id. Roda em
 * Windows, Linux e macOS via Node + wrangler local.
 */

import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.env.SMOKE_PORT ?? 8799);
const baseUrl = `http://127.0.0.1:${port}`;
const wrangler = "node_modules/wrangler/bin/wrangler.js";

const child = spawn(
  process.execPath,
  [
    wrangler,
    "dev",
    "--env=",
    "--ip",
    "127.0.0.1",
    "--port",
    String(port),
    "--local",
  ],
  { stdio: ["ignore", "pipe", "pipe"] },
);

let output = "";
child.stdout?.on("data", (chunk) => {
  output += String(chunk);
});
child.stderr?.on("data", (chunk) => {
  output += String(chunk);
});

let stopped = false;
function stop() {
  if (stopped) return;
  stopped = true;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
      stdio: "ignore",
    });
  } else {
    child.kill("SIGTERM");
  }
}

process.on("exit", stop);
process.on("SIGINT", () => {
  stop();
  process.exit(130);
});

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok) return;
    } catch {
      // wrangler ainda subindo
    }
    await delay(500);
  }
  throw new Error(`wrangler dev não respondeu em 30s.\n${output.slice(-2000)}`);
}

try {
  await waitForServer();

  const health = await fetch(`${baseUrl}/api/health`);
  assert(health.status === 200, `health: status ${health.status}`);
  const healthBody = await health.json();
  assert(healthBody.ok === true, "health: ok != true");
  assert(
    health.headers.get("content-security-policy")?.includes("default-src") ===
      true,
    "health: CSP ausente",
  );
  assert(
    Boolean(health.headers.get("x-request-id")),
    "health: X-Request-Id ausente",
  );

  const chains = await fetch(`${baseUrl}/api/chains`);
  assert(chains.status === 200, `chains: status ${chains.status}`);
  const chainsBody = await chains.json();
  assert(Array.isArray(chainsBody.chains), "chains: payload inválido");
  assert(chainsBody.chains.length > 0, "chains: lista vazia");

  const asset = await fetch(`${baseUrl}/`);
  assert(asset.status === 200, `asset /: status ${asset.status}`);
  assert(
    asset.headers.get("content-type")?.includes("text/html") === true,
    "asset /: content-type inesperado",
  );
  assert(
    asset.headers.get("content-security-policy")?.includes("default-src") ===
      true,
    "asset /: CSP ausente",
  );

  const assetHtml = await asset.text();
  const cssPath = assetHtml.match(/\/assets\/[^"']+\.css/)?.[0];
  assert(Boolean(cssPath), "asset /: CSS não encontrado no HTML");

  const css = await fetch(`${baseUrl}${cssPath}`);
  assert(css.status === 200, `asset css: status ${css.status}`);
  assert(
    css.headers.get("content-type")?.includes("text/css") === true,
    "asset css: content-type inesperado",
  );
  assert(
    css.headers.get("cache-control")?.includes("max-age=31536000") === true,
    "asset css: cache longo ausente",
  );
  assert(
    css.headers.get("content-security-policy")?.includes("default-src") ===
      true,
    "asset css: CSP ausente",
  );

  const compare = await fetch(`${baseUrl}/comparar`);
  assert(compare.status === 200, `comparar: status ${compare.status}`);
  assert(
    compare.headers.get("content-type")?.includes("text/html") === true,
    "comparar: content-type inesperado",
  );
  assert(
    compare.headers.get("content-security-policy")?.includes("default-src") ===
      true,
    "comparar: CSP ausente",
  );

  const apiRoot = await fetch(`${baseUrl}/api`);
  assert(apiRoot.status === 404, `api raiz: status ${apiRoot.status}`);

  console.log("smoke ok");
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  stop();
}
