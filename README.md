# Radar de Preço CE

Comparador de preços de supermercado focado no **Ceará**, fullstack JavaScript e
pronto para a **Cloudflare**. Digite um produto e veja onde está mais barato,
com comparação justa pelo **conteúdo total da embalagem** — inclusive quando ela
é um multipack — e uma **cesta básica** comparada a partir de preços capturados
de madrugada em um snapshot no D1.

![Página inicial do Radar de Preço CE](docs/screenshot.png)

## Stack

- **Backend:** Hono no Cloudflare Workers (API + orquestração).
- **Banco:** Cloudflare D1 (SQLite) com snapshots de preços e histórico.
- **Captura:** Cron Trigger de madrugada (horário de Fortaleza) com pipeline
  incremental, retries com backoff/jitter e orçamento de subrequests.
- **Frontend:** React + Vite, servido por Cloudflare Workers Static Assets.
- **Runtime:** `fetch` nativo da Cloudflare, cache de 5 min, rate limit por rede
  e cache/single-flight de leitura de snapshot.
- **Testes:** Vitest, 100% offline (fake HTTP, fake de repositório em memória).

A versão Python/Streamlit foi preservada em [`legacy-python/`](legacy-python/)
apenas como referência histórica. A aplicação ativa é a JavaScript.

## Escopo: Ceará

O projeto mantém **13 redes implementadas com operação no Ceará**:

- **Atacado:** Atacadão (VTEX, rede nacional com lojas no CE).
- **Mercadapp/Merconnect:** São Luiz/Mercadinhos São Luiz (Fortaleza),
  Super Lagoa (Fortaleza), Carnaúba (Fortaleza), Araripe (Fortaleza),
  Moranguinho (Horizonte), Super MiniBox (Aracati), Armazém Fortali
  (Fortaleza) e Super Cumbuco (Caucaia).
- **Instabuy:** R Center Supermercados (loja de referência Messejana,
  Fortaleza).
- **VipCommerce:** Pinheiro/Bom Vizinho e Diniz (ambos CE).
- **Mateus Mais:** Grupo Mateus/Mix Mateus (lojas no CE).

Ficaram fora do pool por **não operarem no Ceará / não terem catálogo viável**:

- **Atacadão Treichel:** rede de Pelotas/RS (Treichel Macromercado Ltda);
  removida do pool cearense.
- **Villefort:** rede de Minas Gerais/Goiás; não opera no Ceará; removida do
  pool cearense.
- **GBarbosa:** fechou as lojas do CE em outubro/2026.
- **Mercantil Atacado** e **Hiperideal:** operação na Bahia.
- **Nordestão:** operação no Rio Grande do Norte e Paraíba.
- **Extra:** stack Next.js/Casas Bahia, fora do escopo.

Tier C (`implemented: false`, `access: "unsupported"`), exibidas como fora do
pool com motivo em `/api/chains` e no seletor:

- **Assaí:** sem catálogo público de produtos; compra online via app/parceiros.
- **Carrefour:** API de catálogo responde 403/503.
- **GPA / Pão de Açúcar:** API privada (Next.js) com preço por CEP.
- **Sam's Club:** catálogo online exige login de sócio/CEP e API privada.
- **Cometa:** delivery em Flutter/Firebase com backend custom sem API pública.
- **Frangolândia:** só divulga encartes/ofertas.
- **Centerbox:** app Instabuy sem storeId público resolvido e egress local
  bloqueia `instabuy.app.br`.

## O que o painel entrega

- Busca agregada e comparação por preço unitário (`kg`, `L` ou `un`).
- **Cesta básica** em `/cesta` (API `GET /api/basket`) lida do snapshot mais
  recente no D1, sem consultar catálogos externos por request.
- 12 itens da cesta na quantidade-alvo, aceitando embalagens equivalentes pelo
  preço por unidade-base (ex.: `5 × 1 kg` para arroz 5 kg, `2 × 250 g` para café
  500 g, `0,4 × 500 g` para manteiga 200 g), com embalagem escolhida explícita
  em `packagesLabel`/`quantity`/`equivalent`.
- Ranking só de redes com 100% dos itens; cobertura parcial fora do ranking,
  nunca somando item ausente como zero.
- Melhor rede, economia em R$/%; filtros de `chains` e `city`.
- **Captura agendada de madrugada** em D1 (`capture_runs`, `capture_run_chains`,
  `products`, `price_history`, `capture_terms`, `capture_term_products`), com
  upsert incremental e histórico de mudança de preço.
- `/api/search` serve os termos monitorados do snapshot e usa fallback ao vivo
  somente quando necessário (`SEARCH_LIVE_FALLBACK`, padrão `true`), informando
  `source: "snapshot" | "live"`, `capturedAt` e `snapshotRunId`.
- Status operacional em `GET /api/snapshot`.
- Filtros/ordenação na tabela e exportação CSV compatível com Excel BR.
- Matching cross-chain por EAN e fuzzy, backfill de tamanho por EAN.

## Status das fontes

| Tier | Redes | Situação |
|---|---|---|
| A — API pública VTEX | Atacadão | Homologado |
| B — API reversa | Mercadapp/Merconnect (8 redes); R Center (Instabuy); Pinheiro e Diniz (VipCommerce); Grupo Mateus (Mateus Mais) | Experimental, habilitado por padrão |
| C — fora do escopo | Assaí, Carrefour, GPA/Pão de Açúcar, Sam's Club, Cometa, Frangolândia e Centerbox | Sem catálogo público viável; motivo em `/api/chains` |

As fontes Tier B podem ser desligadas com `ENABLE_REVERSE_API=false`. As fontes
Mercadapp exigem `MERCADAPP_CLIENT_ID` e as VipCommerce exigem
`VIPCOMMERCE_LOJA_KEY` (valores públicos obtidos no bundle das plataformas, não
versionados); sem a chave, aparecem desabilitadas no seletor com motivo.

## Como rodar

Pré-requisitos: Node.js 20.19+ e npm.

```bash
npm install
npm run db:migrate   # aplica migrações no D1 local (.wrangler/state)
npm run dev
```

O comando sobe dois processos:

- API Hono no Worker local: `http://127.0.0.1:8787`
- SPA com Vite: `http://localhost:5173` (proxy de `/api` para o Worker)

Para rodar separadamente:

```bash
npm run dev:api
npm run dev:web
```

> Sem snapshot publicado no banco, `/api/basket` responde
> `503 snapshot_unavailable`. Rode o pipeline local com
> `wrangler dev --test-scheduled` (ou aguarde o cron) após configurar as chaves
> e aplicar as migrações.

## Configuração local

Copie `.dev.vars.example` para `.dev.vars` e ajuste o que precisar:

```bash
cp .dev.vars.example .dev.vars
```

`VIPCOMMERCE_LOJA_KEY` é uma chave pública de loja obtida no bundle do site da
plataforma (`lojaAuthJWT` no objeto de ambiente), mas **não é versionada**. A
mesma chave atende Pinheiro e Diniz e pode rotacionar quando a plataforma
atualiza o bundle.

`MERCADAPP_CLIENT_ID` é o `client_id` público do bundle do SPA da plataforma
Mercadapp/Merconnect (veja [`docs/api/mercadapp.md`](docs/api/mercadapp.md)).
Também **não é versionado** e pode rotacionar. Por padrão o adapter deriva
`Origin`/`Referer` do `baseUrl` de cada rede (validado ao vivo nas 8 marcas);
`MERCADAPP_ORIGIN` é apenas um override opcional. O token OAuth obtido é
anônimo, fica só em memória e tem single-flight: no cold start as 8 marcas
compartilham um único `POST /oauth/token`.

Para as fontes funcionarem em produção, cadastre as chaves como secrets:

```bash
npx wrangler secret put VIPCOMMERCE_LOJA_KEY
npx wrangler secret put MERCADAPP_CLIENT_ID
```

| Variável | Padrão | Função |
|---|---|---|
| `ENABLE_REVERSE_API` | `true` | Liga os adapters Tier B (Mercadapp, Instabuy, Mateus e VipCommerce) e a captura deles |
| `RATE_LIMIT_ENABLED` | `true` | Liga o rate limit de entrada por cliente |
| `HTTP_TIMEOUT` | `10` | Timeout por request, em segundos |
| `BASKET_TIMEOUT` | `25` | Deadline por rede na captura/coleta da cesta, em segundos |
| `MAX_PAGES` | `2` | Páginas por rede na busca ao vivo (50 itens VTEX etc.) |
| `CACHE_TTL` | `300` | TTL do cache de busca/snapshot em segundos |
| `CONTACT_EMAIL` | `contato@seudominio.com.br` | Contato no `User-Agent` |
| `MATEUS_CITY_CODE` | `2304400` | Cidade usada para resolver a loja Mateus (Fortaleza/CE) |
| `MATEUS_LATITUDE` | `-3.7319` | Latitude da praça Mateus |
| `MATEUS_LONGITUDE` | `-38.5267` | Longitude da praça Mateus |
| `MATEUS_MARKET_ID` | vazio | Força uma loja específica do Mateus |
| `VIPCOMMERCE_LOJA_KEY` | vazio | Chave pública de loja do VipCommerce |
| `MERCADAPP_CLIENT_ID` | vazio | `client_id` público do Mercadapp/Merconnect |
| `MERCADAPP_ORIGIN` | vazio | Override opcional de `Origin`/`Referer`; padrão derivado do `baseUrl` da rede |
| `SEARCH_LIVE_FALLBACK` | `true` | Permite busca ao vivo para termos não capturados no snapshot |
| `CAPTURE_BATCH_SIZE` | `1` | Redes capturadas por tick de cron (1–2; 1 é o recomendado no Worker Free) |
| `CAPTURE_RETENTION_DAYS` | `45` | Retenção de execuções antigas e histórico de preços (1–365 dias) |
| `CAPTURE_MAX_ATTEMPTS` | `2` | Tentativas por rede na captura (1–4) |
| `CAPTURE_MAX_SUBREQUESTS` | `40` | Orçamento de fetches de termos por rede/tick (inclui retries) |

## Captura agendada e snapshots no D1

### Cron e pipeline

`wrangler.jsonc` configura:

```jsonc
"triggers": { "crons": ["*/10 6-8 * * *"] },
"d1_databases": [{
  "binding": "DB",
  "database_name": "radar-preco-ce-db",
  "database_id": "271ebb03-3ea3-4a0d-9796-8c075a0ac386",
  "migrations_dir": "migrations"
}]
```

`*/10 6-8 * * *` roda a cada 10 minutos entre 06:00 e 08:50 UTC =
**03:00–05:50 no horário de Fortaleza (UTC-3)**, com 18 ticks por dia. O handler
`scheduled` em `src/index.ts` chama `runScheduledCapture` (`src/capture.ts`) e
nunca derruba o Worker (erros viram log JSON).

A cada tick:

1. Calcula a data local de Fortaleza e encontra/cria a execução do dia em
   `capture_runs` (chave única por data).
2. Enfileira em `capture_run_chains` as redes implementadas e disponíveis
   (`searchableChains`: pula Tier C, redes sem chave e Tier B desligado).
3. Reivindica um lote de `CAPTURE_BATCH_SIZE` redes pendentes (padrão **1**,
   máximo 2) com atualização condicional `pending -> running` (idempotente).
4. Para cada rede, executa a coleta de **12 itens da cesta + 5 termos
   monitorados** (`leite integral 1l`, `arroz 5kg`, `detergente`, `café 500g`,
   `coca cola 2l`), com termos fallback e embalagens equivalentes; o orçamento
   padrão é **40 fetches por rede** (`CAPTURE_MAX_SUBREQUESTS`).
5. Em falha transitória (rede/429/5xx), o `HttpClient` já faz retry com backoff
   exponencial + jitter e o pipeline repete apenas itens/termos faltantes com
   backoff exponencial + jitter, até `CAPTURE_MAX_ATTEMPTS` (padrão 2).
6. Persiste produtos/preços atuais (`products`) e histórico
   (`price_history`) **somente quando há mudança**, e a associação de termos do
   snapshot (`capture_terms`/`capture_term_products`).
7. Quando todas as redes estão em `done`/`error`, finaliza a execução
   (`status = completed`, `completed_at`/`published_at`). Execuções incompletas
   não sobrescrevem o último snapshot publicado.
8. Aplica retenção (`CAPTURE_RETENTION_DAYS`, padrão 45): remove execuções
   antigas (preservando o snapshot publicado mais recente) e histórico vencido.

**Orçamento de subrequests (Worker Free = 50/invocação):** uma rede custa 17
buscas primárias (12 cesta + 5 termos extras) + 1 token OAuth (Mercadapp,
single-flight entre marcas) ou 1–2 chamadas de login/domínio (VipCommerce) ou
1 resolução de loja (Mateus) + fallbacks/retries dentro do orçamento de 40
fetches por rede. Com `CAPTURE_BATCH_SIZE=1` cabe com folga nos 50 subrequests
do Free. Com 2 redes no mesmo tick o orçamento é dividido (20 fetches/rede) e
pode pular termos extras; use lote 2 apenas com Workers Paid ou redes simples.
Não há mais chamadas a catálogos por request de usuário em `/cesta`.

### Migrações e scripts

```bash
npm run db:migrate          # wrangler d1 migrations apply radar-preco-ce-db --local
npm run db:migrate:remote   # produção (aplicar pelo coordenador/dono)
npm run db:migrate:staging  # ambiente staging
```

Schema em [`migrations/0001_snapshot_pipeline.sql`](migrations/0001_snapshot_pipeline.sql):
`capture_runs` (execuções diárias e publicação), `capture_run_chains`
(snapshot por rede, status/erro/tentativas, JSON da cesta), `products` (preços
atuais por `chain_slug + product_key`), `price_history` (mudanças de preço por
execução), `capture_terms` e `capture_term_products` (termos monitorados).

### Leitura da API

- **`GET /api/basket`** lê **somente** o snapshot concluído mais recente no D1:
  nenhum adapter ou `fetch` externo é chamado. Aplica os mesmos filtros de
  `chains` e `city`, recalcula ranking/parciais/economia a partir das redes
  persistidas e devolve `source: "snapshot"`, `capturedAt`, `snapshotRunId` e
  `quantityRule` (com `generatedAt` determinístico igual ao `publishedAt` do
  snapshot, preservando `ETag`/`304`). Sem DB ou sem snapshot publicado responde
  `503 snapshot_unavailable` com mensagem clara.
- **`GET /api/search`** procura o termo normalizado (`normalizeName`) entre os
  termos monitorados do snapshot. Se encontrado, monta a resposta (ranking,
  produtos, insights) a partir dos produtos persistidos com
  `source: "snapshot"` e `capturedAt`. Se o termo não foi capturado, usa a
  busca ao vivo atrás de `SEARCH_LIVE_FALLBACK` (padrão `true`) e marca
  `source: "live"`, `capturedAt: null`; com o fallback desligado responde
  `503 snapshot_unavailable`.
- **`GET /api/snapshot`** expõe o estado operacional (sem dados sensíveis):
  `databaseAvailable`, `available`, `snapshotRunId`, `runDate`, `capturedAt`,
  `publishedAt`, `lastRun` (status, iniciada/concluída, total/concluídas/erro/
  pendentes/executando).
- **`GET /api/chains`** lista as 20 redes (13 implementadas + 7 Tier C) com
  disponibilidade e flags (`reverseEnabled`, `vipCommerceKeyConfigured`,
  `mercappClientIdConfigured`/`mercappKeyConfigured`).

Quem lê snapshot não paga o custo de catálogo: o custo de subrequests fica
concentrado no cron (1 rede/tick) e o `/api/basket` responde rápido mesmo no
Worker Free para todas as redes e filtros em uma única chamada.

## Deploy na Cloudflare

1. Autentique o Wrangler:

   ```bash
   npx wrangler login
   ```

2. Cadastre os secrets das fontes que for usar:

   ```bash
   npx wrangler secret put VIPCOMMERCE_LOJA_KEY
   npx wrangler secret put MERCADAPP_CLIENT_ID
   ```

3. Aplique as migrações no D1 remoto (coordenador/dono):

   ```bash
   npm run db:migrate:remote
   ```

4. Faça o build e publique:

   ```bash
   npm run deploy
   ```

O `wrangler.jsonc` já configura:

- Worker `radar-preco-ce` em `src/index.ts` (fetch + scheduled);
- assets estáticos em `dist/`;
- fallback de SPA para rotas do cliente;
- binding D1 `DB` para `radar-preco-ce-db` (também no staging, mesmo ID);
- Cron Trigger de madrugada `*/10 6-8 * * *`;
- bindings `RATE_LIMITER` e `UPSTREAM_RATE_LIMITER`;
- variáveis públicas em `vars`.

O primeiro deploy sem snapshot publicado deixa `/api/basket` em `503` até o
primeiro ciclo de captura concluir (ou uma execução manual do scheduled). O
deploy também pode ser automatizado pelo workflow
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Para staging,
use `npm run deploy:staging`. O checklist completo de WAF, TLS, D1, cron,
alertas, smoke test e rollback está em
[`docs/deploy/cloudflare.md`](docs/deploy/cloudflare.md).

### Observação sobre a rede da Cloudflare

A versão Python usava `curl_cffi` com `impersonate` para compatibilidade TLS.
No Workers usamos `fetch` nativo, sem impersonation. Alguns catálogos podem
bloquear o egress compartilhado da Cloudflare; nesse caso, a rede aparece com
erro/parcial no snapshot e as demais continuam funcionando. Não há contorno de
captcha, challenge JS ou login.

## API

| Rota | Descrição |
|---|---|
| `GET /api/health` | Status do Worker |
| `GET /api/chains` | Redes, disponibilidade e flags de configuração |
| `GET /api/snapshot` | Estado do último snapshot e da última execução de captura |
| `GET /api/search?q=leite&chains=atacadao,saoluiz,mateus&reverse=1&pages=2` | Busca no snapshot (ou fallback ao vivo) |
| `GET /api/basket?chains=atacadao,saoluiz&city=Fortaleza` | Cesta básica lida do snapshot |

`GET /api/search` devolve o payload normalizado: resultados por rede, produtos,
ranking, resumo de mercado, insights, linhas da tabela e fontes, além de
`source`, `capturedAt` e `snapshotRunId`. Quando a cota de entrada é excedida, a
API responde `429` com o erro `rate_limited` e o header `Retry-After`. As
respostas incluem `ETag` e aceitam `If-None-Match` (`304` sem corpo).

`GET /api/basket` aceita `chains` opcional (qualquer slug desconhecido ou fora
do escopo retorna `400 no_chains`) e `city` opcional (máximo 80 caracteres,
normalizada para a grafia canônica — Fortaleza, Caucaia, Horizonte e Aracati;
cidade inválida retorna `400 invalid_city`). A resposta vem do snapshot
publicada com `source: "snapshot"`, `capturedAt`, `snapshotRunId`,
`quantityRule`, `composition`, `ranking`, `partial`, `best`,
`savingsVsNext`, `savingsVsWorst`, `partialOnly` e `message`. Cada item traz
`price` (custo na quantidade-alvo), `packagePrice`, `packageSize`/`packageUnit`,
`packageLabel`, `quantity`, `packagesLabel`, `unitPrice` e `equivalent`. Sem
snapshot/DB retorna `503 snapshot_unavailable`.

## Como funciona

```mermaid
flowchart LR
    CRON[Cron madrugada UTC 06-08] --> CAP[Pipeline de captura em lotes]
    CAP -->|1 rede/tick + retries| EXT[Catálogos das redes]
    CAP --> D1[(D1: snapshots, produtos, histórico)]
    D1 --> API[Hono no Worker]
    API --> SPA[React + Vite /cesta e /comparar]
```

1. **Captura** — `scheduled` agenda a execução do dia no D1 e processa 1 rede
   por tick (configurável até 2), com 12 itens da cesta + 5 termos monitorados,
   orçamento de fetches, retries e backoff exponencial/jitter.
2. **Persistência incremental** — produtos atuais são upsertados só quando algo
   muda; `price_history` registra apenas mudanças de preço; o snapshot JSON da
   rede fica em `capture_run_chains`. A execução só é publicada quando todas as
   redes terminam (`completed`).
3. **Leitura** — `/api/basket` e `/api/search` (termos monitorados) leem o D1
   sem chamar upstream; `/api/search` mantém fallback ao vivo opcional para
   termos não capturados.
4. **Normalização e matching** — `src/units.ts` extrai conteúdo total do nome
   (`dúzia`/`dz`, `COM N`, `C10`, pão por `KG`, multipacks) e calcula preço por
   unidade-base; matching cross-chain usa EAN exato e fuzzy sem cruzar tamanhos.
5. **Cesta** — `shared/basket.ts` define os 12 itens; `src/basket.ts` casa o
   menor custo para a quantidade-alvo pelo preço por unidade-base, aceitando
   embalagens equivalentes e registrando a escolha em `packagesLabel`.
6. **UI** — a SPA só apresenta; `/cesta` faz uma leitura rápida do snapshot e
   exibe a data/hora da última captura (`capturedAt`), estados de
   loading/erro/sem snapshot e `source`.

## Estrutura

```text
src/index.ts                 entrada do Worker (fetch + scheduled)
src/app.ts                   rotas Hono e fallback da SPA
src/service.ts               payload de busca (ao vivo ou a partir de resultados)
src/capture.ts               pipeline de captura, retries, lote e retenção
src/snapshot-store.ts        interface de repositório + implementação D1
src/snapshot-service.ts      leitura/filtragem/assembly de snapshots
src/config.ts                redes, flags, timeouts, captura e disponibilidade
src/basket.ts                lógica da cesta + matching/ranking
src/http.ts                  fetch + timeout + retry exponencial/jitter + rate limit
src/rate-limit.ts            rate limit de entrada (binding + memória)
src/single-flight.ts         coalescência de buscas concorrentes
src/logger.ts                logs JSON para observabilidade
src/units.ts                 parse de tamanho e preço unitário
src/matching.ts              EAN + fuzzy + agrupamento
src/insights.ts              cobertura, comparação e insights
src/cache.ts                 Cache API + memória por isolate
src/adapters/vtex.ts         Tier A (Atacadão)
src/adapters/instabuy.ts     Tier B (R Center Supermercados)
src/adapters/mercadapp.ts    Tier B (São Luiz e regionais Mercadapp)
src/adapters/mateus.ts       Tier B (Mateus Mais)
src/adapters/vipcommerce.ts  Tier B (Pinheiro e Diniz)
shared/types.ts              tipos compartilhados entre Worker e SPA
shared/basket.ts             composição da cesta básica (12 itens)
shared/terms.ts              termos monitorados (cesta + sugestões)
migrations/                  schema SQLite/D1
web/                         React + Vite
tests/                       testes offline (Vitest) + fake em memória do D1
docs/api/                    registro de APIs descobertas
legacy-python/               versão Python/Streamlit preservada
```

## Desempenho e orçamento de subrequests

- **Requisições de usuário:** `/api/basket` e `/api/search` (snapshot) leem o
  D1 — não chamam catálogos. `/cesta` faz uma única chamada para todas as redes
  e filtros, com cache de resposta curto e ETag/304; não há mais lotes no
  navegador.
- **Busca ao vivo (fallback):** só roda para termos não capturados quando
  `SEARCH_LIVE_FALLBACK=true`; respeita `HTTP_TIMEOUT`, throttle de 2 req/s por
  rede, `UPSTREAM_RATE_LIMITER` e retries exponenciais com jitter.
- **Cron:** 1 rede/tick custa 17 buscas primárias + token/login/resolução de
  loja (1–3) + fallbacks/retries dentro de `CAPTURE_MAX_SUBREQUESTS=40`,
  cabendo no limite de **50 subrequests/invocação do Workers Free** (Paid:
  1000). O cron tem 18 ticks entre 03:00 e 05:50 (Fortaleza), suficientes para
  as 13 redes com folga. `CAPTURE_BATCH_SIZE=2` divide o orçamento por rede e
  é recomendado apenas no Paid.
- **Rate limit de entrada:** 60 unidades/min por cliente/localização;
  `/api/search` custa 5, `/api/basket` custa 10 e rotas baratas custam 1.
  Acima disso `429` com `Retry-After`.
- **Cache:** busca/snapshot ficam em cache por `CACHE_TTL=300s` (erros por até
  60s); respostas snapshot são versionadas por `snapshotRunId`.
- **Mercadapp:** um token OAuth por isolate/client_id (single-flight entre as
  8 marcas), sem persistir token; Origin/Referer derivado do `baseUrl` de cada
  marca.

## Testes e qualidade

```bash
npm run lint          # Biome
npm test              # Vitest (offline)
npm run test:coverage # Vitest + thresholds de cobertura
npm run typecheck
npm run build
npm run test:smoke    # sobe wrangler dev e valida runtime/assets/headers
npm run check         # lint + typecheck + coverage + build + smoke
```

Os testes são 100% offline: usam fakes de cliente HTTP, adapters falsos e um
fake em memória do repositório de snapshots (`tests/memory-store.ts`). Cobrem
ticks sucessivos até finalizar execução, claim/lote, retry/backoff, erro
parcial/definitivo, idempotência, upsert incremental/histórico, retenção,
`/api/basket` lendo snapshot sem chamadas externas, `/api/search` snapshot vs.
fallback, `/api/snapshot`, valores de snapshot ausente/DB ausente e UI/rotas.
O CI roda Node 22, Biome, typecheck, cobertura, build e smoke. Thresholds:
75% statements, 65% branches, 70% functions e 80% lines.

## Limitações conhecidas

- Preço do snapshot é o da captura da madrugada (madrugada de Fortaleza); pode
  variar ao longo do dia, por loja/CEP, e não inclui clube/fidelidade.
- Enquanto não houver snapshot concluído (ou se o D1 estiver indisponível),
  `/api/basket` responde `503 snapshot_unavailable` e a UI mostra erro amigável
  com botão de tentar novamente.
- O catálogo online varia por rede/loja; itens ausentes ficam como `partial`
  com `total: null` e nunca entram como zero.
- Termos não monitorados em `/api/search` usam fallback ao vivo (se habilitado);
  com `SEARCH_LIVE_FALLBACK=false` retornam `503 snapshot_unavailable`.
- Tier B é experimental e vem habilitado por padrão; pode ser desligado com
  `ENABLE_REVERSE_API=false`.
- Pinheiro e Diniz dependem de `VIPCOMMERCE_LOJA_KEY`; as 8 redes Mercadapp
  dependem de `MERCADAPP_CLIENT_ID`; as chaves públicas podem rotacionar.
- R Center (Instabuy) pode responder challenge/403 intermitente do Cloudflare
  conforme o egress; a falha fica isolada na rede/snapshot.
- Tier C (Assaí, Carrefour, GPA/Pão de Açúcar, Sam's Club, Cometa,
  Frangolândia e Centerbox) não tem catálogo público viável de preços.
- Atacadão Treichel (RS) e Villefort (MG/GO) foram removidos por não operarem
  no Ceará; GBarbosa fechou as lojas do CE em out/2026.

## Compliance

- Apenas endpoints públicos e uso anônimo.
- Captura agendada em horário de baixo uso, 1 rede por tick, throttle de
  2 req/s por rede, orçamento de subrequests e cache de leitura.
- Rate limit de entrada por cliente para evitar abuso da API.
- Nenhum token, cookie ou segredo no repositório; `VIPCOMMERCE_LOJA_KEY` e
  `MERCADAPP_CLIENT_ID` ficam em secrets, e tokens OAuth/sessões ficam apenas em
  memória do isolate.
- Nenhum dado pessoal é armazenado; o D1 guarda apenas catálogo/preços.
- Se uma rede bloquear de forma consistente, ela deve ser removida ou desligada
  em vez de contornada.
- São Luiz e regionais Mercadapp, R Center, Pinheiro, Diniz e Grupo Mateus usam
  endpoints anônimos do próprio front-end, atrás de feature flag; não há login
  de cliente, token de usuário ou contorno de proteção.

## Roadmap

- [ ] Histórico de preços público e alertas (já há histórico interno em D1).
- [x] Comparação de cesta básica (`/cesta` e `GET /api/basket`).
- [x] Captura agendada de madrugada com snapshot em D1 (Cloudflare D1 + Cron).
- [ ] Páginas públicas por produto, com SEO.
- [ ] Expansão opcional para outras praças do Nordeste.
- [ ] Adapter do Assaí somente com API de parceiro/feed oficial.

## Licença

Código sob licença MIT. Consulte `LICENSE`.

Este projeto não é afiliado às redes citadas. Os preços e marcas pertencem aos
respectivos titulares; o catálogo público é usado apenas para comparação.
