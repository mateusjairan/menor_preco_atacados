# Custo de manutenção do back-end — Radar de Preço CE

**Data:** 22/12/2026
**Escopo:** `src/`, `shared/`, `wrangler.jsonc`, CI/CD, testes e operação na Cloudflare
**Método:** leitura do código, cobertura de testes, configuração de deploy e preços públicos da Cloudflare
**Limitação:** não há dados de tráfego no repositório; os custos operacionais são cenários, não uma fatura.

---

## 1. Sumário executivo

| Indicador | Situação |
|---|---|
| Tamanho do back-end | ~4.550 linhas TypeScript em 21 arquivos em `src/` |
| Redes implementadas | 15 (2 Tier A + 13 Tier B) |
| Redes fora do pool (Tier C) | 7 (Assaí, Carrefour, GPA/Pão de Açúcar, Sam's Club, Cometa, Frangolândia e Centerbox) |
| Plataformas integradas | 5 (VTEX, Instabuy/IBEcom, Mercadapp/Merconnect, Mateus Mais e VipCommerce) |
| Adaptadores | 6 arquivos (VTEX, Instabuy, Mercadapp, Mateus, VipCommerce e base) |
| Redes em APIs não documentadas/reversas | 13 de 15 (~87%) |
| Dependências de runtime | 4 (`hono`, `fuzzball`, `react`, `react-dom`) |
| Vulnerabilidades conhecidas | 0 no `npm audit --omit=dev` |
| Testes | 292 testes em 21 arquivos |
| Cobertura do back-end (`src/`) | ~90,9% statements / 81,5% branches / 94,0% lines |
| Cobertura dos adapters | ~83,5% statements / 65,3% branches / 90,7% lines |
| Banco de dados / migrações | Nenhum |
| Infraestrutura | Cloudflare Workers + Static Assets + Cache API + rate limit nativo |
| Feature extra | Cesta básica (`GET /api/basket`, `/cesta`) com 12 itens e regra de embalagem equivalente |

**Conclusão:** o custo de infraestrutura é baixo (US$ 0–5/mês na maior parte dos
cenários), mas o custo de **engenharia** é moderado por causa das APIs reversas
e da cesta. A estimativa realista é de **10–16 h/mês** de manutenção. Em um mês
com quebra de VipCommerce, Mercadapp ou Mateus, o esforço pode chegar a
**16–24 h**. Para expor `/api/basket` com todas as redes é necessário o plano
**Workers Paid** (limite de 1000 subrequests/invocação; o Free aceita 50).

**Maior alavanca de redução:** as 13 redes Tier B concentram quase todo o
risco. Desligar `ENABLE_REVERSE_API` reduziria a manutenção para ~2–3 h/mês,
ao custo de perder as redes regionais. Alternativa intermediária: restringir a
cesta via `chains` e/ou criar flags por plataforma.

---

## 2. Inventário técnico

### 2.1 Tamanho e distribuição

| Bloco | Arquivos | Linhas aprox. | Observação |
|---|---:|---:|---|
| Adaptadores | 6 | 1.276 | VTEX, Instabuy, Mercadapp, Mateus, VipCommerce e base |
| Orquestração e serviços | 3 | 1.016 | `aggregator.ts`, `service.ts`, `basket.ts` |
| API e segurança | 1 | 444 | `app.ts` (rotas, headers, rate limit, cache) |
| Configuração | 1 | 531 | `config.ts` (15 redes, 7 Tier C, flags, timeouts) |
| HTTP e retry | 1 | 199 | `http.ts` |
| Parser de embalagens | 1 | 448 | `units.ts` (tamanho, dúzia/dz, preço por kg) |
| Matching e insights | 2 | 304 | `matching.ts`, `insights.ts` |
| Cache, rate limit, single-flight, logs, utils | 5 | 328 | Baixo acoplamento |
| Entrada do Worker | 1 | 5 | `index.ts` |
| **Total** | **21** | **~4.551** | ~4,5 mil linhas em `src/` |

Os adaptadores e a cesta concentram a maior parte do risco operacional.

### 2.2 Dependências

- Runtime: `hono`, `fuzzball`, `react`, `react-dom`.
- Nenhuma dependência de banco, ORM, fila, Redis ou SDK de terceiros.
- Dependabot semanal para npm e GitHub Actions.
- CI roda `npm audit --omit=dev --audit-level=high`, lint, typecheck, testes com
  cobertura, build, smoke e `wrangler deploy --dry-run`.
- **Risco de dependências:** baixo. O maior acoplamento externo são os
  catálogos das redes.

### 2.3 Infraestrutura

| Recurso | Uso | Custo de manutenção |
|---|---|---|
| Workers | API + headers de segurança | Baixo |
| Static Assets | SPA compilada, headers via `_headers` | Baixo |
| Cache API | Cache de busca e da cesta (5 min) | Baixo |
| Memória do isolate | Fallback de cache/rate limit, token Mercadapp, sessão VipCommerce, loja Mateus | Baixo |
| Rate limit nativo | Entrada (`/api/search` 5, `/api/basket` 10) e saída por rede | Baixo |
| Workers Logs | Logs JSON estruturados | Baixo, mas cresce com tráfego |
| Secrets | `VIPCOMMERCE_LOJA_KEY` e `MERCADAPP_CLIENT_ID` | Rotação eventual |
| Config opcional | `MERCADAPP_ORIGIN` (override de Origin/Referer), `BASKET_TIMEOUT` (padrão 25s) | Baixo |
| Banco / KV / D1 / R2 | Não usado | Zero |

Não há migrações, esquema de banco, backup ou restauração. Isso reduz muito o
custo operacional.

---

## 3. Mapa de risco por fonte

| Fonte | Plataforma | Acesso | Fragilidade | Esforço mensal estimado |
|---|---|---|---|---|
| Atacadão | VTEX | Pública | Baixa; API documentada | 0,5–1 h |
| Atacadão Treichel | VTEX | Pública | Baixa; mesma integração | incluído acima |
| São Luiz | Mercadapp/Merconnect | Tier B | Média-alta; OAuth, origin por marca, loja e payload | 1–2 h (compartilhado) |
| Super Lagoa, Carnaúba, Araripe, Moranguinho, Super MiniBox, Armazém Fortali, Super Cumbuco | Mercadapp/Merconnect | Tier B | Média-alta; mesmo adapter, brand/market por rede | incluído acima |
| R Center | Instabuy/IBEcom | Tier B | Média-alta; store ID, Cloudflare challenge/403 intermitente | 1–2 h |
| Grupo Mateus | Mateus Mais | Tier B, endpoint interno | Alta; Meilisearch não documentado e resolução de loja | 1,5–2,5 h |
| Pinheiro, Diniz e Villefort | VipCommerce | Tier B, login anônimo | Alta; organização, token, chave e sessão | 2,5–4 h (compartilhado) |
| Parser/matching/ranking/cesta | Interno | — | Médio; nomes reais, equivalência de embalagem e cobertura | 1,5–3 h |
| Infra/CI/config/logs | Interna | — | Baixo | ~1 h |
| **Total** | | | | **9–15,5 h/mês** |

As faixas incluem monitoramento, pequenas correções e incidentes amortizados.
Não incluem desenvolvimento de features.

### 3.1 Custo marginal de uma nova fonte

| Tipo de fonte | Esforço inicial | Manutenção recorrente |
|---|---:|---:|
| VTEX pública | 2–4 h | 0,25–0,5 h/mês |
| Instabuy | 4–8 h | 1–2 h/mês |
| Mercadapp (nova marca na mesma plataforma) | 0,5–1 h | 0,25–0,75 h/mês |
| VipCommerce (nova rede na mesma plataforma) | 2–4 h | 0,5–1 h/mês |
| Mateus | 8–16 h | 1,5–2,5 h/mês |
| Plataforma desconhecida/reversa | 16–40 h | 3–6 h/mês |

Adicionar rede VTEX ou marca Mercadapp é barato. Adicionar uma plataforma
reversa nova pode custar mais do que manter o restante do back-end.

---

## 4. Drivers do custo de manutenção

### 4.1 APIs externas

1. **Mudança de contrato:** campos, paginação ou formato de preço mudam sem aviso.
2. **Bloqueio/anti-bot:** 403, 429 ou challenge em Instabuy, Mercadapp, VipCommerce e Mateus.
3. **Preço por loja/CEP:** exigem configuração de praça/loja e podem variar sem mudança de código.
4. **Rotação de chaves públicas:** `VIPCOMMERCE_LOJA_KEY` e `MERCADAPP_CLIENT_ID` vêm do bundle público das plataformas, mas podem rotacionar.
5. **Origin/Referer Mercadapp:** o adapter deriva do `baseUrl` de cada marca; `MERCADAPP_ORIGIN` é apenas override. Se uma marca mudar de domínio, valide o origin.
6. **ToS:** as fontes Tier B exigem revisão de termos; uma restrição pode forçar remoção da fonte.
7. **Sem contrato formal:** não há SLA nem versionamento das APIs reversas.

### 4.2 Lógica interna

1. **Parser de embalagens (`units.ts`, 448 linhas):** regexes de tamanho, multipacks, dúzia/dz, `COM N`/`C10`, pão vendido por `KG`. Ponto sensível a nomes reais.
2. **Cesta (`src/basket.ts`, 557 linhas):** 12 itens, equivalência de embalagem pelo preço por unidade-base, termos alternativos limitados, deadline próprio e ranking só de cestas completas.
3. **Matching fuzzy (`matching.ts`):** `fuzzball` com thresholds 85/60; falsos positivos/negativos exigem ajuste manual.
4. **Ranking por unidade:** depende de tamanho confiável; itens sem tamanho saem do ranking.
5. **Cache e single-flight:** reduzem chamadas upstream; a cobertura de `cache.ts` segue baixa (~51,9% statements).
6. **Rate limit:** aproximado por localização; não é um limite global estrito.

### 4.3 Operação e configuração

1. **`CONTACT_EMAIL` ainda é placeholder** (`contato@seudominio.com.br`) no `wrangler.jsonc`; deve ser trocado antes de uso público.
2. **`MATEUS_MARKET_ID` vazio** faz o adapter resolver a loja em runtime; definir o ID reduz uma chamada e um ponto de falha por isolate.
3. **`run_worker_first: true`** já foi resolvido: só `/api` e `/api/*` passam pelo Worker; assets são servidos diretamente.
4. **Logs com 100% de amostragem** (padrão): volume cresce com o tráfego; a cesta gera log `basket_chain_search` por rede.
5. **Uma flag global (`ENABLE_REVERSE_API`)** desliga todas as fontes regionais (Mercadapp, Instabuy, Mateus e VipCommerce); não existem hoje flags por plataforma (`ENABLE_MERCADAPP`, `ENABLE_INSTABUY`, etc.).
6. **Secrets atuais:** `VIPCOMMERCE_LOJA_KEY` e `MERCADAPP_CLIENT_ID`. Sem `MERCADAPP_CLIENT_ID` as 8 redes Mercadapp ficam indisponíveis; sem `VIPCOMMERCE_LOJA_KEY` as 3 VipCommerce ficam indisponíveis.
7. **`BASKET_TIMEOUT` (25s)** é o deadline por rede da cesta; `HTTP_TIMEOUT` (10s) é por request e `globalTimeout` (20s) vale para busca.
8. **Sem monitoramento sintético das fontes:** uma quebra pode ficar silenciosa até alguém reclamar.

---

## 5. Custo operacional na Cloudflare

### 5.1 Preços de referência (dezembro/2026)

| Item | Free | Paid |
|---|---|---|
| Requisições ao Worker | 100.000/dia | 10 milhões/mês inclusos; US$ 0,30/milhão extra |
| CPU | 10 ms por invocação | 30 milhões ms/mês inclusos; US$ 0,02/milhão ms extra |
| Subrequests por invocação | **50** | **1.000** |
| Assets estáticos | Gratuitos e ilimitados | Gratuitos e ilimitados |
| Workers Logs | 0,5 GB/dia, retenção 7 dias | 50 GB/mês de ingestão + 10 GB-month de storage inclusos |
| Rate limit binding | Sem cobrança separada documentada | Sem cobrança separada documentada |
| Plano mínimo | US$ 0 | US$ 5/mês por conta |

Observações:

- Assets são servidos diretamente pelo binding; com `run_worker_first` seletivo
  (`["/api", "/api/*"]`), apenas a API invoca o Worker.
- Subrequests não são cobrados individualmente, mas **contam contra o limite
  por invocação** (50 no Free, 1000 no Paid) e somam latência.
- O plano Free tem limite de **10 ms de CPU por invocação**; uma busca ou cesta
  com parsing de centenas de produtos pode ultrapassar isso. Para produção, o
  plano Paid (US$ 5/mês) é o mais realista.
- A cotação do dólar varia; valores em reais são ilustrativos.

### 5.2 Cenários de tráfego

Premissas:

- Assets servidos diretamente e gratuitos; apenas buscas/cesta/rotas de API invocam o Worker.
- 1 request de API por busca/cesta; page views não entram na conta de requests do Worker.
- CPU média: 20–50 ms por busca; a cesta faz mais parsing e buscas (mais CPU e subrequests).
- Logs: ~0,5 KB por evento; ~15 eventos `chain_search` por busca e ~15 `basket_chain_search` por cesta.

| Cenário | Page views/mês | Buscas ou cestas/mês | Requests ao Worker/mês | Custo estimado |
|---|---:|---:|---:|---:|
| Baixo | 30 mil | 5 mil | ~5 mil | US$ 0–5 (CPU/subrequests podem exigir Paid) |
| Médio | 300 mil | 50 mil | ~50 mil | US$ 5 |
| Alto | 1 milhão | 150 mil | ~150 mil | US$ 5 |
| Muito alto | 5 milhões | 500 mil | ~500 mil | US$ 5 |
| Escala | 20 milhões | 2 milhões | ~2 milhões | ~US$ 5–7 (CPU) |
| Extremo | 100 milhões | 10 milhões | ~10 milhões | ~US$ 8–15 (CPU + possível excesso de logs) |

**Leitura:** com assets fora do Worker, o custo de requests praticamente
desaparece. O que pesa é CPU, logs e — na cesta — o limite de subrequests.
Até 10 milhões de buscas/cestas/mês, os 10 milhões de requests inclusos no
Paid cobrem a API.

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
- `X-Request-Id` continua nas respostas da API; assets estáticos não têm esse header dinâmico.
- Custo de manutenção: manter as duas listas de headers em sincronia; o arquivo `_headers` é copiado pelo Vite a partir de `web/public/`.

### 5.4 Custo específico de `/api/basket` (subrequests)

- **Custo por invocação:** 12 buscas por rede (1 página por termo). Com as 15
  redes implementadas e `MERCADAPP_CLIENT_ID` + `VIPCOMMERCE_LOJA_KEY`
  configuradas, espere **~180–250 subrequests**: 15 × 12 = 180 + 1 token
  Mercadapp (single-flight) + domínio/login das 3 VipCommerce + resolução de
  loja Mateus + até 2 termos alternativos por item que não casou.
- **Limite da plataforma:** Workers Free = **50 subrequests/invocação**;
  Workers Paid = **1000**. Uma invocação única com todas as redes **não cabe
  no Free**; chamadas diretas a `/api/basket` com muitas redes exigem plano
  pago ou `chains` reduzido (até 3 redes por chamada).
- **Mitigação na UI:** a página `/cesta` busca as redes disponíveis em
  **lotes de até 3 por invocação** (`web/client.ts`, `fetchBasketBatched`) e
  mescla no cliente ranking, parciais, melhor cesta e economia
  (`mergeBasketResponses`). Cada lote tem ~36–40 subrequests (cabe no Free);
  9 redes = 3 lotes = 30 unidades de rate limit; 15 redes = 5 lotes = 50
  unidades, dentro dos 60/min por cliente. A página funciona no Workers Free;
  `GET /api/basket` continua compatível para chamadas diretas reduzidas.
- **Mitigações no código/API:** `pages` da cesta é fixo em 1; fallback
  limitado a 2 termos extras por item e só quando o termo principal não casa;
  deadline próprio `BASKET_TIMEOUT=25s` por rede (maior que o global de 20s)
  para não cortar redes boas; cache de 5 min (60s quando há rede parcial/erro);
  single-flight de respostas concorrentes; single-flight do token OAuth
  Mercadapp entre as 8 marcas; rate limit de entrada de 10 unidades por
  request e recomendação de WAF de 10 req/min em `/api/basket`.
- **Leitura de custo:** mesmo com cache, um cache miss de cesta consome
  centenas de subrequests e ~6–15s de latência (throttle de 2 req/s por rede).
  Em produção, monitore erros de "Too many subrequests" e mantenha o cache
  aquecido; a UI faz até 5 requisições paralelas por carga completa (15 redes),
  então monitore também 429 do rate limit/binding e WAF.

---

## 6. Custo de engenharia

### 6.1 Rotina mensal

| Atividade | Horas/mês |
|---|---:|
| Revisão de dependabot e dependências | 1–2 |
| Revisão de logs, erros e alertas | 1–1,5 |
| Validação manual/amostral das fontes | 1,5–2,5 |
| Pequenas correções de parser/matching/cesta | 1–2 |
| CI, deploy, secrets e configuração | 0,5–1 |
| Documentação e changelog | 0,5 |
| **Subtotal preventivo** | **5,5–9,5** |

### 6.2 Incidentes amortizados

| Incidente | Frequência assumida | Esforço por evento |
|---|---|---:|
| Ajuste de parser/nome de produto/cesta | 1–2/trimestre | 1–3 h |
| Instabuy 403/429 ou payload | 1/trimestre | 2–4 h |
| Mercadapp token/chave/origem/loja | 1/trimestre | 2–5 h |
| Mateus mudou endpoint/loja | 1/trimestre | 4–8 h |
| VipCommerce token/chave/fluxo | 1/trimestre | 4–12 h |
| CVE/dependência crítica | 1/trimestre | 1–4 h |
| **Média amortizada** | | **~3–5 h/mês** |

### 6.3 Cenários de esforço

| Cenário | Horas/mês | Custo a R$ 100/h | Custo a R$ 150/h |
|---|---:|---:|---:|
| Estável, sem incidentes | 5–8 | R$ 500–800 | R$ 750–1.200 |
| Realista, com incidentes amortizados | 10–16 | R$ 1.000–1.600 | R$ 1.500–2.400 |
| Mês com quebra de VipCommerce/Mercadapp/Mateus | 16–24 | R$ 1.600–2.400 | R$ 2.400–3.600 |
| Expansão de uma fonte reversa | +8–16 no mês | +R$ 800–1.600 | +R$ 1.200–2.400 |

**Anual realista:** 120–192 h de engenharia (R$ 12.000–28.800 entre
R$ 100–150/h), mais US$ 60/ano de Workers Paid (≈ R$ 324) e domínio opcional.

Se a manutenção for feita pelo próprio fundador, o custo é de oportunidade:
cada hora em API reversa é uma hora que não vai para produto, conteúdo ou
aquisição.

---

## 7. Hotspots e dívida técnica

| Item | Risco | Impacto | Ação sugerida |
|---|---|---|---|
| Mercadapp (8 redes) | Médio-alto | Token/chave, origin por marca, 8 catálogos | Monitorar; single-flight já aplicado; validar origins ao vivo |
| VipCommerce (3 redes) | Alto | Token, chave, sessão, 3 catálogos | Flag por plataforma; avaliar custo/benefício |
| Mateus | Alto | Endpoint interno e resolução de loja | Definir `MATEUS_MARKET_ID`; monitorar |
| Instabuy (R Center) | Médio-alto | 403/429/challenge Cloudflare e payload aninhado | Monitorar; manter fonte desligável |
| Cesta `/api/basket` | Médio-alto (operacional) | 180–250 subrequests em chamada única; UI usa lotes de 3 | Manter batching no cliente; exigir Workers Paid para chamadas diretas amplas; WAF 10 req/min |
| Cobertura de `cache.ts` | Médio | Cache quebrado multiplica chamadas upstream | Testes com `caches` mockado |
| Cobertura de `http.ts` | Médio | Retry/timeout regressivo | Testes de erro e abort |
| Cobertura VipCommerce | Médio | Menor cobertura entre adapters | Testes de login e sessão |
| `CONTACT_EMAIL` placeholder | Baixo | User-Agent e contato inválidos | Trocar antes do uso público |
| `MATEUS_MARKET_ID` vazio | Baixo | Uma chamada extra por isolate | Configurar o ID em produção |
| `ENABLE_REVERSE_API` global | Médio | Não permite desligar só a fonte quebrada | Flags por plataforma |
| `MERCADAPP_CLIENT_ID` não configurado | Médio | 8 redes indisponíveis | Configurar secret e monitorar rotação |
| Sem monitoramento sintético | Alto | Quebra silenciosa | Check diário das fontes |
| `run_worker_first` seletivo (aplicado) | Baixo | Headers em dois lugares | Manter `_headers` e `src/app.ts` em sincronia |
| Logs 100% | Baixo/médio | Custo em tráfego alto | Sampling quando necessário |
| ToS das fontes Tier B | Alto (não técnico) | Remoção forçada de fontes | Revisão jurídica e plano B |
| Bus factor 1 | Médio | Conhecimento concentrado | Runbooks e docs por fonte |

---

## 8. Plano de redução de custo

### P0 — próximos 30 dias (8–12 h)

1. **Trocar `CONTACT_EMAIL`** no `wrangler.jsonc` por um endereço real.
2. **Configurar secrets** `MERCADAPP_CLIENT_ID` e `VIPCOMMERCE_LOJA_KEY` em produção e monitorar rotação.
3. **Definir `MATEUS_MARKET_ID`** em produção para eliminar a resolução de loja em runtime.
4. **Validar `/cesta` no Worker Free** (lotes de até 3 redes) e confirmar Workers Paid caso chamadas diretas a `/api/basket` com muitas redes sejam necessárias.
5. **Criar verificação sintética diária das fontes:** consulta à produção verificando `sources[].status` e cobertura da cesta.
6. **Configurar alertas** para 5xx, 429, subrequests, e `chain_search`/`basket_chain_search` com `status != ok`.

**Impacto:** reduz o tempo de detecção de dias/semanas para horas.

### P1 — próximo trimestre (12–20 h)

1. **Flags por plataforma:** `ENABLE_MERCADAPP`, `ENABLE_INSTABUY`, `ENABLE_VIPCOMMERCE`, `ENABLE_MATEUS`.
2. **Testes para `cache.ts` e caminhos de erro de `http.ts`.**
3. **Testes adicionais de VipCommerce** (login, token expirado, sessão em cache).
4. **Runbook por fonte** com sintomas, endpoint, campos e rollback.
5. **Avaliar `head_sampling_rate`** nos logs se o tráfego crescer.
6. **Opcional:** cache por item/rede ou pré-aquecimento da cesta para reduzir custo de subrequests.

### P2 — decisão estratégica

1. **Avaliar VipCommerce:** 3 redes, mas 2,5–4 h/mês de manutenção e risco de ToS.
2. **Manter a otimização de assets:** `run_worker_first` cobre só `/api` e `/api/*`; revise `web/public/_headers` e `src/app.ts` juntos ao alterar CSP/headers.
3. **Só adicionar novas fontes reversas** se houver orçamento explícito de manutenção (2–6 h/mês por fonte).
4. **Cesta:** se o tráfego crescer no Free, manter apenas 2–3 redes ou avaliar cache compartilhado mais agressivo.

---

## 9. Recomendação

1. **Orçamento de manutenção:** reservar **10 h/mês** e **1 dia por trimestre** para validação ao vivo das fontes.
2. **Prioridade:** monitoramento sintético, secrets configurados e flags por fonte antes de qualquer nova feature de catálogo.
3. **Custo operacional:** manter Workers Paid (US$ 5/mês) pela CPU, limite diário e chamadas diretas amplas à cesta; a página `/cesta` funciona no Free graças aos lotes de até 3 redes.
4. **Decisão de portfólio:** manter VTEX + as fontes regionais de maior valor; Mercadapp traz 8 redes com um único adapter, mas concentra token/chave/origem; VipCommerce segue a fonte mais cara de manter.
5. **Se o orçamento for zero:** desligar `ENABLE_REVERSE_API` e operar apenas com Atacadão e Treichel; a cesta fica limitada a essas redes e cabe no limite de subrequests.

---

## 10. Referências de preço

- Cloudflare Workers — Pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Workers — Limits (subrequests): https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers — Static Assets billing: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- Cloudflare Observability — Pricing: https://developers.cloudflare.com/observability/pricing/
- Cloudflare Workers Logs: https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- Cloudflare Workers Rate Limiting API: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- Cloudflare Workers Static Assets — Headers: https://developers.cloudflare.com/workers/static-assets/headers/
- Cloudflare Workers — `run_worker_first`: https://developers.cloudflare.com/workers/static-assets/binding/

> Valores em dólar são preços públicos de lista, sem impostos e sujeitos a
> alteração. Valores em reais usam uma referência ilustrativa de câmbio e
> servem apenas para dimensionar ordem de grandeza.
