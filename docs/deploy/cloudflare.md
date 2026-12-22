# Deploy e hardening na Cloudflare

Checklist operacional para publicar o Radar de Preço CE (Worker + D1 + Cron)
sem depender de configuração implícita de dashboard.

## 0. Versionamento

Antes do primeiro deploy, a migração JavaScript e `migrations/` precisam estar
commitadas. O workflow usa `npm ci`, portanto `package-lock.json` também precisa
estar no Git. `dist/`, `node_modules/`, `.wrangler/`, `coverage/` e `.dev.vars`
não entram no commit. O estado local do D1 fica em `.wrangler/state` (ignorado).

## 1. Pré-requisitos

- Node.js 22 (`.nvmrc`) e `npm ci`.
- Conta Cloudflare com Workers habilitado.
- Banco D1 de produção já criado: `radar-preco-ce-db`
  (`database_id` `271ebb03-3ea3-4a0d-9796-8c075a0ac386`, região WEUR). Para
  staging, o D1 separado `radar-preco-ce-staging-db`
  (`database_id` `a742b67c-09e6-469e-abf7-d7f6b4a88dfd`) também precisa existir.
- `wrangler login` local ou `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`
  no GitHub Actions.
- Token de API com escopo mínimo de **Workers Scripts: Edit**, **D1: Edit** e
  leitura da conta. Não use token global.

## 2. Segredos

```bash
npx wrangler secret put VIPCOMMERCE_LOJA_KEY
npx wrangler secret put MERCADAPP_CLIENT_ID
```

- `VIPCOMMERCE_LOJA_KEY`: chave pública de loja do VipCommerce (Pinheiro e
  Diniz); sem ela as 2 redes ficam indisponíveis.
- `MERCADAPP_CLIENT_ID`: `client_id` público do bundle do SPA
  Mercadapp/Merconnect; sem ele as 8 redes Mercadapp ficam indisponíveis no
  seletor e fora da captura.
- `MERCADAPP_ORIGIN` é opcional: por padrão o adapter deriva `Origin`/`Referer`
  do `baseUrl` de cada marca (validado ao vivo). Use apenas se precisar forçar
  um origin único.
- `CONTACT_EMAIL` continua em `wrangler.jsonc` e deve ser trocado antes de
  publicar. Nunca versione `.dev.vars`, tokens ou cookies.

## 3. D1, migrações e cron

O `wrangler.jsonc` configura o binding `DB` de produção para
`radar-preco-ce-db` (`271ebb03-3ea3-4a0d-9796-8c075a0ac386`) e o Cron Trigger
`*/10 6-8 * * *` (06:00–08:50 UTC = 03:00–05:50 em Fortaleza). O ambiente
`staging` usa um D1 separado, `radar-preco-ce-staging-db`
(`a742b67c-09e6-469e-abf7-d7f6b4a88dfd`), com `triggers.crons: []` (sem captura
automática).

```bash
npm run db:migrate          # local (.wrangler/state), para dev/testes
npm run db:migrate:remote   # produção — aplicar pelo coordenador/dono
npm run db:migrate:staging  # D1 separado de staging (radar-preco-ce-staging-db)
```

A migração `migrations/0001_snapshot_pipeline.sql` cria `capture_runs`,
`capture_run_chains`, `products`, `price_history`, `capture_terms` e
`capture_term_products`, com índices e constraints de unicidade (run+rede,
rede+chave de produto, run+produto no histórico).

Fluxo do cron:

- Cada tick cria/retoma a execução do dia (data local de Fortaleza; execução
  existente sem linhas em `capture_run_chains` é re-semeada), enfileira as redes
  implementadas e disponíveis, recupera redes `running` stale
  (`CAPTURE_STALE_MINUTES=30`, reenfileira ou marca `error` após
  `CAPTURE_MAX_ATTEMPTS`) e reivindica até `CAPTURE_BATCH_SIZE` redes pendentes
  (padrão **1**, máximo 2).
- Cada rede captura 12 itens da cesta + 5 termos monitorados (17 buscas
  primárias), com fallback/retries e erro isolado por termo/item (inclusive
  termos extras com erro). Termo extra com erro não invalida a cesta completa.
  O orçamento do tick inteiro é `CAPTURE_MAX_SUBREQUESTS=42`, contando HTTP
  (retries internos, auth/token/login e resolução de loja) + D1.
- Produtos inalterados atualizam `collected_at`/`last_seen_at`, sem reescrever
  preço/histórico; a gravação da rede é um único batch atômico.
- Ao terminar todas as redes, a execução vira `completed`/`published_at` somente
  se houver ao menos uma rede `done`; se todas falharem, vira `failed` e preserva
  o snapshot publicado anterior.
- Retenção padrão de 45 dias (`CAPTURE_RETENTION_DAYS`) remove execuções
  antigas (preservando o snapshot mais recente) e histórico vencido.

**Orçamento de subrequests:** o Workers **Free limita 50
subrequests/invocação** e **10 ms de CPU/invocação**; o Workers **Paid permite
10.000 subrequests/invocação** e mais CPU. O padrão de 42 no tick reserva 10
chamadas para D1 e deixa o HTTP com ~25 no início da rede (até 32 nominais,
descontado o D1 já consumido no tick), incluindo retries/auth/login/resolução de
loja; há margem de 8 sob 50, mas **não** há garantia de capturar
todos os termos/retries no Free. O `CAPTURE_MAX_PRODUCTS_PER_TERM=6` limita a
CPU e a escrita por termo. `CAPTURE_BATCH_SIZE=2` divide o orçamento por rede e
é recomendado apenas no Paid. Para captura completa das 12 redes com retries,
recomenda-se Workers Paid e subir `CAPTURE_MAX_SUBREQUESTS` (limite Paid:
10.000). Há 18 ticks entre 03:00 e 05:50, então cada rede pode ser capturada em
seu tick.

A leitura é barata: `/api/basket` (e `/api/search` para termos capturados) lê
somente o snapshot no D1, sem chamadas a catálogos. `/api/basket` faz 2
consultas D1 no cache miss (execução publicada + redes) e 0 no HIT do cache
curto de 30s por filtros/cidade; `/cesta` faz uma única chamada HTTP e usa
timeout de 15s. Sem snapshot publicado ou sem binding `DB`, `/api/basket`
responde `503 snapshot_unavailable` (a UI mostra erro amigável com retry).

## 4. Ambientes

| Ambiente | Comando | Worker |
|---|---|---|
| Produção | `npm run deploy` | `radar-preco-ce` |
| Staging | `npm run deploy:staging` | `radar-preco-ce-staging` |

Os workflows usam os GitHub Environments `production` e `staging`; configure
required reviewers/proteção de branch neles para evitar deploy acidental.

Os ambientes usam namespaces de rate limit diferentes. Se criar outro Worker
na mesma conta, troque `namespace_id` em `wrangler.jsonc` para não compartilhar
contadores. Produção e staging usam bancos D1 separados
(`radar-preco-ce-db` vs. `radar-preco-ce-staging-db`) e o staging tem
`triggers.crons: []`, então não dispara a captura agendada nem escreve no banco
de produção. Aplique as migrações de staging com `npm run db:migrate:staging`.

## 5. Rate limiting em duas camadas

1. **Worker** — binding `RATE_LIMITER`, 60 unidades/min por cliente e
   localização. `/api/search` consome 5, `/api/basket` consome 10 e as rotas
   baratas consomem 1.
2. **Edge/WAF** — crie regras no dashboard:
   - `/api/search`: chave IP do cliente, limite 30 req/min, block por 60s;
     escopo `URI Path equals /api/search`.
   - `/api/basket`: chave IP do cliente, limite recomendado 20 req/min, block
     por 60s; escopo `URI Path equals /api/basket`. A página `/cesta` faz uma
     única chamada por carga; o limite protege contra abuso mesmo com leitura
     barata de D1.

A regra de WAF não substitui o binding: ela protege antes do Worker acordar e
reduz custo; o binding protege a lógica e o D1.

O binding `UPSTREAM_RATE_LIMITER` também limita a saída por rede/catálogo na
captura/busca ao vivo (20 chamadas/10 s por localização), reduzindo a chance de
abuso entre isolates. Ele é aproximado por colo; para um limite estrito global
seria necessário um Durable Object por rede.

### 5.1 Flags e timeout

- A flag `mercappKeyConfigured` (alias de `mercappClientIdConfigured`) é
  exposta em `/api/chains` para a UI exibir o hint quando
  `MERCADAPP_CLIENT_ID` não estiver configurado.
- `/api/search` é sempre busca ao vivo nos catálogos das redes selecionadas para
  qualquer termo (cache, single-flight, rate limit e erro isolado por fonte); não
  consulta o snapshot e não depende de termos monitorados. `/api/basket` é a
  rota servida somente pelo snapshot do D1.
- `BASKET_TIMEOUT` (25s) é o deadline por rede na coleta da cesta/captura;
  `HTTP_TIMEOUT` (10s) é por request. A UI `/cesta` usa timeout de 15s para a
  leitura do snapshot.
- OAuth Mercadapp usa single-flight por `client_id`: as 8 marcas em paralelo no
  cold start fazem um único `POST /oauth/token`.

## 6. TLS, HSTS e cache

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

## 7. Observabilidade e alertas

- Workers Logs/observability já estão habilitados no `wrangler.jsonc`.
- Logs JSON do pipeline: `capture_tick_start`, `capture_chain_start`,
  `capture_chain_retry`, `capture_stale_recovered`,
  `capture_chain_done`/`capture_chain_failed`, `capture_run_completed`/
  `capture_run_failed`, `capture_tick_done`, `capture_scheduled_failed`, com
  `subrequestsUsed`/orçamento nos logs de tick e rede.
- `GET /api/snapshot` mostra `lastRun` (status/iniciada/concluída/redes
  done/error/pending/running) e `capturedAt` do snapshot publicado.
- Alertas recomendados:
  - taxa de 5xx acima de 1% em 5 min;
  - picos de 429;
  - falhas por fonte (`capture_chain_failed`/`basket_chain_search` com erro);
  - `capture_no_store` / `snapshot_unavailable` em `/api/basket`;
  - ausência de snapshot novo após 06:00 (Fortaleza) ou `lastRun.chainsError`
    acima do esperado, execuções `failed` ou redes stale recuperadas;
  - erros de subrequest (`Too many subrequests`) ou de CPU no cron; se a captura
    completa importar, migrar para Workers Paid e revisar o orçamento.
- Os logs são JSON (`src/logger.ts`) e incluem `X-Request-Id`/`cf-ray`.

## 8. Smoke test após deploy

```bash
curl -i https://SEU_DOMINIO/api/health
curl -i https://SEU_DOMINIO/api/chains
curl -i https://SEU_DOMINIO/api/snapshot
curl -i "https://SEU_DOMINIO/api/search?q=leite&chains=atacadao,saoluiz&reverse=1"
curl -i "https://SEU_DOMINIO/api/basket?chains=atacadao,saoluiz&city=Fortaleza"
curl -I https://SEU_DOMINIO/
curl -I https://SEU_DOMINIO/comparar
curl -I https://SEU_DOMINIO/cesta
```

Verifique:

- status `200` e JSON válido nas rotas de API;
- `/api/snapshot` com `databaseAvailable: true` e, após o primeiro ciclo do
  cron, `available: true` e `capturedAt`;
- `/api/basket` com `source: "snapshot"`, `capturedAt` e `snapshotRunId`; antes
  do primeiro snapshot ele deve responder `503 snapshot_unavailable`;
- `/api/search` com `source: "live"`, `capturedAt: null` e produtos vindos dos
  catálogos para qualquer termo (inclusive `detergente` e `coca cola 2l`); erro
  de uma rede aparece isolado na fonte, sem bloquear as demais;
- headers CSP/HSTS/`X-Request-Id` na API e nos assets via `_headers`;
- `/assets/*` com `Cache-Control` longo e `immutable`;
- `/api` sem rota retorna `404` JSON, não o HTML da SPA;
- `ETag` e `304` com `If-None-Match`; `429` + `Retry-After` após exceder cota;
- logs do cron sem erro de subrequest. Para forçar a captura local:
  `npx wrangler dev --test-scheduled` e chame `/__scheduled` conforme a doc do
  Wrangler.

## 9. Rollback

```bash
npx wrangler deployments list
npx wrangler rollback
```

Como o Worker também serve os assets, o rollback volta o bundle e a SPA juntos.
As migrações D1 são aditivas e os dados persistem no banco; não reverta o schema
sem backup (`wrangler d1 export radar-preco-ce-db --remote --output backup.sql`).
Mantenha os secrets `VIPCOMMERCE_LOJA_KEY` e `MERCADAPP_CLIENT_ID` configurados;
eles não são versionados. Se uma fonte Tier B quebrar, desligue-a globalmente
com `ENABLE_REVERSE_API=false` ou remova-a do pool em `src/config.ts`.
