# Custo de manutenção do back-end — Radar de Preço CE

**Data:** 22/12/2026
**Escopo:** `src/`, `shared/`, `migrations/`, `wrangler.jsonc`, CI/CD, testes e operação na Cloudflare
**Método:** leitura do código, cobertura de testes, configuração de deploy e preços públicos da Cloudflare
**Limitação:** não há dados de tráfego no repositório; os custos operacionais são cenários, não uma fatura.

---

## 1. Sumário executivo

| Indicador | Situação |
|---|---|
| Tamanho do back-end | ~6.600 linhas TypeScript em 24 arquivos em `src/` |
| Redes implementadas | 12 (1 Tier A + 11 Tier B) |
| Redes fora do pool (Tier C) | 7 (Assaí, Carrefour, GPA/Pão de Açúcar, Sam's Club, Cometa, Frangolândia e Centerbox) |
| Plataformas integradas | 5 suportadas no código, 4 com rede ativa (VTEX, Mercadapp/Merconnect, Mateus Mais e VipCommerce); Instabuy/IBEcom sem rede ativa |
| Adaptadores | 6 arquivos (VTEX, Instabuy, Mercadapp, Mateus, VipCommerce e base) |
| Redes em APIs não documentadas/reversas | 11 de 12 (~92%) |
| Dependências de runtime | 4 (`hono`, `fuzzball`, `react`, `react-dom`) |
| Banco | Cloudflare D1 `radar-preco-ce-db` (snapshots, produtos, histórico, execuções) |
| Automação | Cron `*/10 6-8 * * *` (03:00–05:50 em Fortaleza) |
| Testes | 328 testes em 23 arquivos |
| Cobertura global | ~81% statements / ~70% branches / ~84,8% lines (thresholds: 75/65/70/80) |
| Banco de dados / migrações | D1, migração `0001_snapshot_pipeline.sql` |
| Infraestrutura | Cloudflare Workers + Static Assets + D1 + Cache API + Rate Limit |

**Conclusão:** o custo de infraestrutura segue baixo (US$ 0–5/mês na maior parte
dos cenários), com D1 e Cron incluídos no modelo de Workers. O custo de
**engenharia** continua moderado por causa das APIs reversas e agora também do
pipeline de captura/snapshot. A estimativa realista é de **10–16 h/mês**; em um
mês com quebra de VipCommerce, Mercadapp ou Mateus pode chegar a
**16–24 h**.

**Maior alavanca de redução:** as 11 redes Tier B concentram quase todo o risco.
Desligar `ENABLE_REVERSE_API` reduziria a manutenção para ~2–3 h/mês, ao custo
de perder as redes regionais (o snapshot continua servindo o Atacadão).

---

## 2. Inventário técnico

### 2.1 Tamanho e distribuição

| Bloco | Arquivos | Linhas aprox. | Observação |
|---|---:|---:|---|
| Adaptadores | 6 | 1.276 | VTEX, Instabuy, Mercadapp, Mateus, VipCommerce e base |
| Captura/snapshot | 3 | 1.610 | `capture.ts`, `snapshot-store.ts`, `snapshot-service.ts` |
| Orquestração e serviços | 3 | 1.174 | `aggregator.ts`, `service.ts`, `basket.ts` |
| API e segurança | 1 | 614 | `app.ts` (rotas, headers, rate limit, snapshot) |
| Configuração | 1 | 567 | `config.ts` (12 redes, 7 Tier C, flags, captura) |
| HTTP e retry | 1 | 202 | `http.ts` (backoff exponencial + jitter) |
| Parser de embalagens | 1 | 470 | `units.ts` |
| Matching e insights | 2 | 304 | `matching.ts`, `insights.ts` |
| Cache, rate limit, single-flight, logs, utils | 5 | 328 | Baixo acoplamento |
| Entrada do Worker | 1 | 24 | `index.ts` (`fetch` + `scheduled`) |
| **Total** | **24** | **~6.614** | ~6,6 mil linhas em `src/` |

### 2.2 Dependências

- Runtime: `hono`, `fuzzball`, `react`, `react-dom`.
- Nenhuma dependência de ORM, fila, Redis ou SDK de terceiros; D1 é acessado
  via SQL nativo (`D1Database`).
- Dependabot semanal para npm e GitHub Actions.
- CI roda `npm audit --omit=dev --audit-level=high`, lint, typecheck, testes com
  cobertura, build, smoke e `wrangler deploy --dry-run`.

### 2.3 Infraestrutura

| Recurso | Uso | Custo de manutenção |
|---|---|---|
| Workers | API + headers + `scheduled` | Baixo |
| Static Assets | SPA compilada, headers via `_headers` | Baixo |
| D1 `DB` | Snapshots, produtos, histórico, execuções | Baixo; cresce com retenção |
| Cron Trigger | `*/10 6-8 * * *` (18 ticks/dia) | Baixo |
| Cache API | Cache de busca/snapshot (5 min) | Baixo |
| Memória do isolate | Throttle, token Mercadapp, sessão VipCommerce, loja Mateus | Baixo |
| Rate limit nativo | Entrada (`/api/search` 5, `/api/basket` 10) e saída por rede | Baixo |
| Workers Logs | Logs JSON estruturados (inclui pipeline) | Baixo, mas cresce com tráfego |
| Secrets | `VIPCOMMERCE_LOJA_KEY` e `MERCADAPP_CLIENT_ID` | Rotação eventual |
| Config opcional | `CAPTURE_*`, `BASKET_TIMEOUT`, `MERCADAPP_ORIGIN` | Baixo |

Sem KV/R2/DO. A migração `0001_snapshot_pipeline.sql` é aditiva; backups podem
ser feitos com `wrangler d1 export`.

---

## 3. Mapa de risco por fonte

| Fonte | Plataforma | Acesso | Fragilidade | Esforço mensal estimado |
|---|---|---|---|---|
| Atacadão | VTEX | Pública | Baixa; API documentada | 0,5–1 h |
| São Luiz e Super Lagoa, Carnaúba, Araripe, Moranguinho, Super MiniBox, Armazém Fortali, Super Cumbuco | Mercadapp/Merconnect | Tier B | Média-alta; OAuth, origin por marca, loja e payload | 1,5–2,5 h (compartilhado) |
| Grupo Mateus | Mateus Mais | Tier B, endpoint interno | Alta; Meilisearch não documentado e resolução de loja | 1,5–2,5 h |
| Pinheiro e Diniz | VipCommerce | Tier B, login anônimo | Alta; organização, token, chave e sessão | 2,5–4 h (compartilhado) |
| Pipeline D1/Cron | Interno | — | Médio; binding DB, migrações, retenção, cron, snapshot | 1–2 h |
| Parser/matching/ranking/cesta | Interno | — | Médio; nomes reais, equivalência de embalagem | 1,5–3 h |
| Infra/CI/config/logs | Interna | — | Baixo | ~1 h |
| **Total** | | | | **10–16 h/mês** |

As faixas incluem monitoramento, pequenas correções e incidentes amortizados.
Não incluem desenvolvimento de features.

### 3.1 Custo marginal de uma nova fonte

| Tipo de fonte | Esforço inicial | Manutenção recorrente |
|---|---:|---:|
| VTEX pública | 2–4 h | 0,25–0,5 h/mês |
| Instabuy (sem rede ativa) | 4–8 h | 1–2 h/mês |
| Mercadapp (nova marca na mesma plataforma) | 0,5–1 h | 0,25–0,75 h/mês |
| VipCommerce (nova rede na mesma plataforma) | 2–4 h | 0,5–1 h/mês |
| Mateus | 8–16 h | 1,5–2,5 h/mês |
| Plataforma desconhecida/reversa | 16–40 h | 3–6 h/mês |

Cada marca Mercadapp nova entra em `src/config.ts` (brandId/marketId/city) e no
seed diário do pipeline; custo baixo.

---

## 4. Drivers do custo de manutenção

### 4.1 APIs externas

1. **Mudança de contrato:** campos, paginação ou formato de preço mudam sem aviso.
2. **Bloqueio/anti-bot:** 403, 429 ou challenge em Mercadapp, VipCommerce e Mateus (Instabuy sem rede ativa).
3. **Preço por loja/CEP:** variam sem mudança de código; a captura usa a loja de referência de cada rede.
4. **Rotação de chaves públicas:** `VIPCOMMERCE_LOJA_KEY` e `MERCADAPP_CLIENT_ID` vêm do bundle público e podem rotacionar; o adapter Mercadapp deriva Origin/Referer do `baseUrl` de cada marca (`MERCADAPP_ORIGIN` é override).
5. **ToS:** as fontes Tier B exigem revisão de termos; uma restrição pode forçar remoção da fonte.
6. **Sem contrato formal:** não há SLA nem versionamento das APIs reversas.

### 4.2 Lógica interna

1. **Pipeline de captura (`capture.ts`):** execução diária no D1, recuperação de redes `running` stale, claim de lote, 12 itens da cesta + 5 termos monitorados, orçamento real de subrequests (HTTP + retries/auth + D1), limite de produtos por termo, retries com backoff exponencial + jitter, erro isolado por termo/rede, publicação só com ao menos uma rede `done` (execução toda em erro vira `failed` e preserva o snapshot anterior), gravação em batch atômico e retenção.
2. **Store D1 (`snapshot-store.ts`):** SQL + upsert incremental em batch único, produto inalterado só atualiza `collected_at`/`last_seen_at`, histórico `price_history` só em mudança, idempotência por run+rede/produto, `markChainError` preserva snapshot parcial/erro, recuperação stale, filtros/listagem de termos. Cobertura por fake D1 offline; validar SQL localmente com `npm run db:migrate`.
3. **Parser de embalagens (`units.ts`, 470 linhas):** regexes de tamanho, multipacks, dúzia/dz e múltiplos, `COM N`/`C10`, pão por `KG`.
4. **Cesta (`basket.ts`, 688 linhas):** 12 itens, equivalência de embalagem pelo preço por unidade-base, fallback limitado, ranking só de cestas completas; leitura de snapshot em `snapshot-service.ts`.
5. **Matching fuzzy (`matching.ts`):** `fuzzball` com thresholds 85/60.
6. **Cache e single-flight:** cache de leitura de snapshot e busca ao vivo por 5 min (erros de busca 60s; `/api/basket` até 30s), single-flight de busca e do token OAuth Mercadapp.

### 4.3 Operação e configuração

1. **`CONTACT_EMAIL` ainda é placeholder** (`contato@seudominio.com.br`) no `wrangler.jsonc`.
2. **`MATEUS_MARKET_ID` vazio** faz o adapter resolver a loja em runtime (1 chamada extra por captura/busca).
3. **Secrets atuais:** `VIPCOMMERCE_LOJA_KEY` (Pinheiro/Diniz) e `MERCADAPP_CLIENT_ID` (8 redes Mercadapp). Sem a chave a rede fica fora da captura/busca.
4. **Config de captura:** `CAPTURE_BATCH_SIZE` (padrão 1, máx 2), `CAPTURE_MAX_SUBREQUESTS` (42 total: HTTP + D1), `CAPTURE_MAX_PRODUCTS_PER_TERM` (6), `CAPTURE_STALE_MINUTES` (30), `CAPTURE_MAX_ATTEMPTS` (2), `CAPTURE_RETENTION_DAYS` (45), `BASKET_TIMEOUT` (25s). Staging usa D1 separado e cron desligado.
5. **Uma flag global (`ENABLE_REVERSE_API`)** desliga todas as fontes regionais; não existem flags por plataforma.
6. **Migrações D1:** novas migrações em `migrations/`; aplicar local com `npm run db:migrate` e remoto pelo coordenador/dono com `npm run db:migrate:remote`.
7. **Snapshot vazio:** após deploy inicial ou se o cron não rodar, `/api/basket` retorna `503 snapshot_unavailable` até a primeira execução `completed`.
8. **Sem monitoramento sintético das fontes:** quebra pode ficar silenciosa até alguém reclamar; `/api/snapshot` e logs `capture_*` ajudam no diagnóstico.

---

## 5. Custo operacional na Cloudflare

### 5.1 Preços de referência (dezembro/2026)

| Item | Free | Paid |
|---|---|---|
| Requisições ao Worker | 100.000/dia | 10 milhões/mês inclusos; US$ 0,30/milhão extra |
| CPU | 10 ms por invocação | 30 milhões ms/mês inclusos; US$ 0,02/milhão ms extra |
| Subrequests por invocação | **50** | **10.000** |
| Cron Triggers | Incluídos | Incluídos |
| D1 | Franquia diária de leituras/escritas e 5 GB de storage | Storage/leituras/escritas ampliados no plano pago |
| Assets estáticos | Gratuitos e ilimitados | Gratuitos e ilimitados |
| Workers Logs | 0,5 GB/dia, retenção 7 dias | 50 GB/mês de ingestão + 10 GB-month de storage inclusos |
| Rate limit binding | Sem cobrança separada documentada | Sem cobrança separada documentada |
| Plano mínimo | US$ 0 | US$ 5/mês por conta |

Observações:

- Assets são servidos diretamente pelo binding; com `run_worker_first` seletivo
  (`["/api", "/api/*"]`), apenas a API/scheduled invocam o Worker.
- Subrequests contam contra o limite por invocação (**50 Free / 10.000 Paid**)
  e somam latência. O orçamento padrão do tick é **42**, contabilizando HTTP
  (retries internos, auth/token/login e resolução de loja) **e** chamadas D1:
  reserva 10 para D1 e deixa o HTTP com ~25 no início da rede (até 32 nominais,
  descontado o D1 já consumido), com margem de 8 sob 50. Isso não
  garante captura completa no Free em redes com falhas; para captura completa
  com retries/lote 2, recomenda-se Paid e subir `CAPTURE_MAX_SUBREQUESTS`.
- O D1 guarda apenas o catálogo/preços (até 6 produtos por termo/rede/dia e
  histórico incremental); o volume é pequeno para a franquia mesmo no Free.
- O plano Free tem limite de **10 ms de CPU por invocação**; parsing de cesta,
  matching e a captura (agora com menos produtos por termo, batch único e menos
  chamadas D1) podem se aproximar disso. Para produção e para captura completa,
  o Paid (US$ 5/mês) é o mais confortável; `/cesta` e `/api/basket` lendo
  snapshot devem caber no Free, mas o risco de CPU existe e deve ser monitorado.

### 5.2 Cenários de tráfego

Premissas:

- Assets servidos diretamente e gratuitos; apenas API/scheduled invocam o Worker.
- `/api/basket` lê snapshot (1 request por carga de `/cesta`, sem upstream;
  2 consultas D1 no cache miss e 0 no HIT do cache curto de 30s).
- O cron roda 18 vezes por dia (03:00–05:50 Fortaleza), ~12 execuções de rede
  por dia com batch 1 (+ folga/retries).
- Logs: ~0,5 KB por evento; ~15 `chain_search` por busca ao vivo e ~2–3 logs
  por rede capturada (+ logs de tick).

| Cenário | Page views/mês | Buscas/cestas/mês | Requests ao Worker/mês | Custo estimado |
|---|---:|---:|---:|---:|
| Baixo | 30 mil | 5 mil | ~5,5 mil | US$ 0–5 |
| Médio | 300 mil | 50 mil | ~50,5 mil | US$ 5 |
| Alto | 1 milhão | 150 mil | ~151 mil | US$ 5 |
| Muito alto | 5 milhões | 500 mil | ~500,5 mil | US$ 5 |
| Escala | 20 milhões | 2 milhões | ~2 milhões | ~US$ 5–7 (CPU) |
| Extremo | 100 milhões | 10 milhões | ~10 milhões | ~US$ 8–15 (CPU/logs) |

**Leitura:** o snapshot tira o custo de catálogo do caminho da cesta
(`/api/basket`); `/api/search` continua ao vivo usando catálogos com cache e
single-flight. O custo variável inclui CPU/logs, leituras de D1 e subrequests da
busca ao vivo.

### 5.3 Otimização aplicada: `run_worker_first` seletivo

Configuração atual:

```jsonc
"assets": {
  "directory": "./dist",
  "binding": "ASSETS",
  "not_found_handling": "single-page-application",
  "run_worker_first": ["/api", "/api/*"]
}
```

- HTML/CSS/JS e o fallback `/comparar`/`/cesta` são servidos diretamente pelos assets.
- `web/public/_headers` aplica CSP, HSTS, COOP/CORP, Permissions Policy, `X-Content-Type-Options`, `X-Frame-Options` e cache `immutable` de 1 ano em `/assets/*`.
- A API mantém os headers em `src/app.ts`, porque `_headers` não se aplica a respostas geradas pelo Worker.

### 5.4 Custo específico do pipeline (`/api/basket` + cron)

- **Leitura (`/api/basket`):** 2 consultas ao D1 no cache miss (execução
  publicada + redes do snapshot) e 0 no HIT do cache curto de 30s por
  filtros/cidade, sem adapters/fetch externo; `/cesta` faz uma única chamada
  para todas as redes e filtros com timeout de 15s. Cache de resposta/ETag e
  rate limit de 10 unidades por request continuam protegendo a rota. Não há mais
  lotes de 3 redes no navegador.
- **Captura (cron):** cada rede executa 12 itens da cesta + 5 termos monitorados
  = 17 buscas primárias; mais 1–3 chamadas de token/login/resolução de loja e
  fallbacks/retries, tudo dentro do orçamento total de
  `CAPTURE_MAX_SUBREQUESTS=42` (HTTP + chamadas D1) por invocação. O Workers
  Free limita **50 subrequests** e **10 ms de CPU** por invocação; o Paid permite
  **10.000 subrequests**. Com `CAPTURE_BATCH_SIZE=1` (padrão) o tick fica abaixo
  de 50, mas não há garantia de captura completa no Free; no Paid é possível
  usar lote 2 e/ou subir o orçamento. O cron tem 18 ticks/dia para 12 redes.
- **Retries:** `HttpClient` faz backoff exponencial + jitter em 429/5xx e cada
  tentativa consome o orçamento; o pipeline repete itens/termos faltantes
  (inclusive termos extras com erro) até `CAPTURE_MAX_ATTEMPTS=2`, com backoff
  exponencial + jitter e sem derrubar as outras redes/termos.
- **Incremental/retenção:** `products` atualiza `collected_at`/`last_seen_at`
  mesmo quando o preço não muda, mas sem reescrever preço/histórico;
  `price_history` grava apenas novas entradas por mudança de preço/preço de
  lista/unidade; a gravação da rede é um único batch atômico; execuções e
  histórico acima de `CAPTURE_RETENTION_DAYS=45` são removidos preservando o
  snapshot mais recente. Isso mantém o D1 pequeno.
- **Disponibilidade:** snapshot só é publicado quando a execução diária termina
  todas as redes (`done`/`error`) e há ao menos uma rede `done`; execução toda
  em erro vira `failed` e preserva o snapshot anterior. Execuções incompletas
  não sobrescrevem o anterior. Redes `running` stale são recuperadas no início
  do tick. Sem snapshot/DB `/api/basket` responde `503 snapshot_unavailable`;
`/api/search` segue ao vivo nos catálogos.

---

## 6. Custo de engenharia

### 6.1 Rotina mensal

| Atividade | Horas/mês |
|---|---:|
| Revisão de dependabot e dependências | 1–2 |
| Revisão de logs, erros e alertas (`/api/snapshot`, `capture_*`) | 1–1,5 |
| Validação manual/amostral das fontes | 1,5–2,5 |
| Pequenas correções de parser/matching/cesta/captura | 1–2 |
| CI, deploy, secrets, D1/migrações e configuração | 1–1,5 |
| Documentação e changelog | 0,5 |
| **Subtotal preventivo** | **6–10,5** |

### 6.2 Incidentes amortizados

| Incidente | Frequência assumida | Esforço por evento |
|---|---|---:|
| Ajuste de parser/nome de produto/cesta | 1–2/trimestre | 1–3 h |
| Mercadapp token/chave/origem/loja | 1/trimestre | 2–5 h |
| Mateus mudou endpoint/loja | 1/trimestre | 4–8 h |
| VipCommerce token/chave/fluxo | 1/trimestre | 4–12 h |
| D1/cron/migração/snapshot | 1/trimestre | 2–6 h |
| CVE/dependência crítica | 1/trimestre | 1–4 h |
| **Média amortizada** | | **~3–6 h/mês** |

### 6.3 Cenários de esforço

| Cenário | Horas/mês | Custo a R$ 100/h | Custo a R$ 150/h |
|---|---:|---:|---:|
| Estável, sem incidentes | 6–9 | R$ 600–900 | R$ 900–1.350 |
| Realista, com incidentes amortizados | 10–16 | R$ 1.000–1.600 | R$ 1.500–2.400 |
| Mês com quebra de VipCommerce/Mercadapp/Mateus | 16–24 | R$ 1.600–2.400 | R$ 2.400–3.600 |
| Expansão de fonte reversa | +8–16 no mês | +R$ 800–1.600 | +R$ 1.200–2.400 |

**Anual realista:** 120–192 h de engenharia (R$ 12.000–28.800 entre
R$ 100–150/h), mais US$ 60/ano de Workers Paid (opcional para a leitura, útil
pela CPU e por lote maior) e domínio opcional.

---

## 7. Hotspots e dívida técnica

| Item | Risco | Impacto | Ação sugerida |
|---|---|---|---|
| Mercadapp (8 redes) | Médio-alto | Token/chave, origin por marca, 8 catálogos | Monitorar; single-flight já aplicado |
| VipCommerce (2 redes) | Alto | Token, chave, sessão, 2 catálogos | Flag por plataforma; avaliar custo/benefício |
| Mateus | Alto | Endpoint interno e resolução de loja | Definir `MATEUS_MARKET_ID`; monitorar |
| Instabuy (sem rede ativa) | Baixo | Nenhuma rede no pool; plataforma protegida por Cloudflare | Manter adapter sem rede ativa; não readicionar fonte com challenge |
| Pipeline/D1 | Médio | Migração, retenção, snapshot parado | Monitorar `/api/snapshot` e `capture_*`; backup antes de migrar |
| Snapshot stale | Médio | Preço da madrugada até próximo ciclo | Exibir `capturedAt` na UI; alerta se não houver snapshot novo |
| Cobertura `cache.ts` | Médio | Cache quebrado multiplica chamadas | Testes com `caches` mockado |
| Cobertura `snapshot-store.ts` | Médio | SQL D1 validado com fake, não em D1 real | Testes locais com `wrangler d1 execute`/migração |
| `CONTACT_EMAIL` placeholder | Baixo | User-Agent e contato inválidos | Trocar antes do uso público |
| `MATEUS_MARKET_ID` vazio | Baixo | Chamada extra por isolate | Configurar em produção |
| `ENABLE_REVERSE_API` global | Médio | Não permite desligar só uma fonte | Flags por plataforma |
| Sem monitoramento sintético | Alto | Quebra silenciosa | Check diário das fontes e do snapshot |
| Logs 100% | Baixo/médio | Custo em tráfego alto | Sampling quando necessário |
| ToS das fontes Tier B | Alto (não técnico) | Remoção forçada de fontes | Revisão jurídica e plano B |

---

## 8. Plano de redução de custo

### P0 — próximos 30 dias (8–12 h)

1. **Trocar `CONTACT_EMAIL`** no `wrangler.jsonc` por um endereço real.
2. **Configurar secrets** `MERCADAPP_CLIENT_ID` e `VIPCOMMERCE_LOJA_KEY` em produção e monitorar rotação.
3. **Aplicar a migração D1** e validar o primeiro ciclo do cron (`GET /api/snapshot` com `available: true` e `capturedAt`).
4. **Definir `MATEUS_MARKET_ID`** em produção.
5. **Monitorar `/api/snapshot` e logs `capture_*`**; alertar se não houver snapshot novo após 06:00 (Fortaleza) ou se uma rede falhar repetidamente.

### P1 — próximo trimestre (12–20 h)

1. **Flags por plataforma:** `ENABLE_MERCADAPP`, `ENABLE_INSTABUY`, `ENABLE_VIPCOMMERCE`, `ENABLE_MATEUS`.
2. **Testes de integração D1 local** (além do fake) e teste de retenção real.
3. **Testes adicionais de VipCommerce** (login, token expirado, sessão em cache).
4. **Runbook por fonte** com sintomas, endpoint, campos e rollback.
5. **Avaliar `head_sampling_rate`** nos logs se o tráfego crescer.

### P2 — decisão estratégica

1. **Avaliar VipCommerce:** 2 redes com 2,5–4 h/mês e risco de ToS.
2. **Manter a otimização de assets** (`run_worker_first` só `/api`).
3. **Só adicionar novas fontes reversas** com orçamento explícito de manutenção.
4. **D1:** se quiser histórico público, considerar D1 + endpoints paginados antes de expor alertas.

---

## 9. Recomendação

1. **Orçamento de manutenção:** reservar **10 h/mês** e **1 dia por trimestre** para validação ao vivo das fontes/snapshot.
2. **Prioridade:** aplicação da migração, cron saudável e monitoramento de `/api/snapshot` antes de novas features.
3. **Custo operacional:** Workers Paid (US$ 5/mês, 10.000 subrequests/invocação e mais CPU) é recomendado para captura completa com retries/lote 2; `/cesta` lendo snapshot deve caber no Free, mas o limite de 10 ms de CPU é um risco a monitorar.
4. **Decisão de portfólio:** manter VTEX Atacadão + Mercadapp (8 redes, 1 adapter) + Mateus + VipCommerce (Pinheiro/Diniz), conforme uso real.
5. **Se o orçamento for zero:** desligar `ENABLE_REVERSE_API` e operar apenas com Atacadão; o snapshot diário continua funcionando com 1 rede/tick.

---

## 10. Referências

- Cloudflare Workers — Pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Workers — Limits (subrequests): https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare D1 — Pricing: https://developers.cloudflare.com/d1/platform/pricing/
- Cloudflare D1 — Migrations: https://developers.cloudflare.com/d1/reference/migrations/
- Cloudflare Workers — Cron Triggers: https://developers.cloudflare.com/workers/configuration/cron-triggers/
- Cloudflare Workers — Static Assets: https://developers.cloudflare.com/workers/static-assets/
- Cloudflare Workers Logs: https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- Cloudflare Workers Rate Limiting API: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/

> Valores em dólar são preços públicos de lista, sem impostos e sujeitos a
> alteração. Valores em reais usam uma referência ilustrativa de câmbio e
> servem apenas para dimensionar ordem de grandeza.
