# Deploy e hardening na Cloudflare

Checklist operacional para publicar o Radar de Preço CE sem depender de
configuração implícita de dashboard.

## 0. Versionamento

Antes do primeiro deploy, a migração JavaScript precisa estar commitada. O
workflow usa `npm ci`, portanto `package-lock.json` também precisa estar no Git.
`dist/`, `node_modules/`, `.wrangler/`, `coverage/` e `.dev.vars` não entram no
commit.

## 1. Pré-requisitos

- Node.js 22 (`.nvmrc`) e `npm ci`.
- Conta Cloudflare com Workers habilitado.
- `wrangler login` local ou `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`
  no GitHub Actions.
- Token de API com escopo mínimo de **Workers Scripts: Edit** e leitura da
  conta. Não use token global.

## 2. Segredos

```bash
npx wrangler secret put VIPCOMMERCE_LOJA_KEY
```

O `CONTACT_EMAIL` continua em `wrangler.jsonc` e deve ser trocado antes de
publicar. Nunca versione `.dev.vars`, tokens ou cookies.

## 3. Ambientes

| Ambiente | Comando | Worker |
|---|---|---|
| Produção | `npm run deploy` | `radar-preco-ce` |
| Staging | `npm run deploy:staging` | `radar-preco-ce-staging` |

Os workflows usam os GitHub Environments `production` e `staging`; configure
required reviewers/proteção de branch neles para evitar deploy acidental.

Os ambientes usam namespaces de rate limit diferentes. Se criar outro Worker
na mesma conta, troque `namespace_id` em `wrangler.jsonc` para não compartilhar
contadores.

## 4. Rate limiting em duas camadas

1. **Worker** — binding `RATE_LIMITER`, 60 unidades/min por cliente e
   localização. `/api/search` consome 5; rotas baratas consomem 1.
2. **Edge/WAF** — crie uma regra de rate limiting no dashboard para
   `/api/search`:
   - chave: IP do cliente;
   - limite: 30 requisições por minuto;
   - ação: block por 60 segundos;
   - escopo: apenas `URI Path equals /api/search`.

A regra de WAF não substitui o binding: ela protege antes do Worker acordar e
reduz custo; o binding protege a lógica e os catálogos.

O binding `UPSTREAM_RATE_LIMITER` também limita a saída por rede/catálogo
(20 chamadas/10 s por localização), reduzindo a chance de abuso entre isolates.
Ele é aproximado por colo; para um limite estrito global seria necessário um
Durable Object por rede.

## 5. TLS, HSTS e cache

- Ative **Always Use HTTPS** e **Automatic HTTPS Rewrites**.
- TLS mínimo 1.2; 1.3 quando possível.
- O Worker envia HSTS, CSP, COOP/CORP, `X-Content-Type-Options` e
  `Permissions-Policy` para a API.
- `run_worker_first` cobre apenas `/api` e `/api/*`: HTML/CSS/JS e o fallback da
  SPA são servidos diretamente pelos assets e não invocam o Worker.
- `web/public/_headers` define os mesmos headers de segurança para os assets e
  aplica `Cache-Control: public, max-age=31536000, immutable` em `/assets/*`.
  Mantenha esse arquivo em sincronia com `src/app.ts`.
- `_headers` não se aplica a respostas geradas pelo Worker; por isso a API
  continua aplicando os headers no código.
- Assets com hash do Vite podem ficar com cache longo; `/api/*` deve respeitar o
  `Cache-Control` emitido pelo Worker. Não cacheie `429` nem erros 5xx no edge.
- Se usar domínio próprio, valide que o HSTS `includeSubDomains` não afeta
  subdomínios legados que ainda usam HTTP.

## 6. Observabilidade e alertas

- Workers Logs/observability já estão habilitados no `wrangler.jsonc`.
- Alertas recomendados:
  - taxa de 5xx acima de 1% em 5 min;
  - picos de 429;
  - falhas por fonte (`chain_search` com `status != ok`);
  - latência p95 da busca acima de 20 s.
- Os logs são JSON (`src/logger.ts`) e incluem `X-Request-Id`/`cf-ray`.

## 7. Smoke test após deploy

```bash
curl -i https://SEU_DOMINIO/api/health
curl -i https://SEU_DOMINIO/api/chains
curl -i "https://SEU_DOMINIO/api/search?q=leite&chains=atacadao,saoluiz&reverse=1"
curl -I https://SEU_DOMINIO/
curl -I https://SEU_DOMINIO/comparar
```

Verifique:

- status `200` e JSON válido nas rotas de API;
- headers CSP/HSTS/`X-Request-Id` na API;
- CSP/HSTS também no HTML e nos assets, via `_headers`;
- `/assets/*` com `Cache-Control` longo e `immutable`;
- `/api` sem rota retorna `404` JSON, não o HTML da SPA;
- `X-Radar-Cache: HIT` na segunda busca;
- `ETag` e `304` com `If-None-Match`;
- `429` + `Retry-After` após exceder a cota.

## 8. Rollback

```bash
npx wrangler deployments list
npx wrangler rollback
```

Como o Worker também serve os assets, o rollback volta o bundle e a SPA juntos.
Mantenha o secret `VIPCOMMERCE_LOJA_KEY` configurado; ele não é versionado.
