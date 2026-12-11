# Custo de manutenção do back-end — Radar de Preço CE

**Data:** 11/12/2026
**Escopo:** `src/`, `shared/types.ts`, `wrangler.jsonc`, CI/CD, testes e operação na Cloudflare
**Método:** leitura do código, cobertura de testes, configuração de deploy e preços públicos da Cloudflare
**Limitação:** não há dados de tráfego no repositório; os custos operacionais são cenários, não uma fatura.

---

## 1. Sumário executivo

| Indicador | Situação |
|---|---|
| Tamanho do back-end | ~2.995 linhas TypeScript em 19 arquivos |
| Redes implementadas | 7 (2 Tier A + 5 Tier B) |
| Plataformas integradas | 4 (VTEX, Instabuy, Mateus e VipCommerce) |
| Redes em APIs não documentadas/reversas | 5 de 7 (~71%) |
| Dependências de runtime | 4 (`hono`, `fuzzball`, `react`, `react-dom`) |
| Vulnerabilidades conhecidas | 0 no `npm audit --omit=dev` |
| Testes | 214 testes em 18 arquivos |
| Cobertura do back-end | 90,9% statements / 81,2% branches / 94,0% lines |
| Cobertura dos adapters | 81,4% statements / 66,9% branches |
| Banco de dados / migrações | Nenhum |
| Infraestrutura | Cloudflare Workers + Static Assets + Cache API + rate limit nativo |

**Conclusão:** o custo de infraestrutura é baixo (US$ 0–5/mês na maior parte dos cenários), mas o custo de **engenharia** é moderado por causa das APIs reversas. A estimativa realista é de **8–12 h/mês** de manutenção, incluindo pequenas correções e incidentes amortizados. Em um mês com quebra de VipCommerce ou Mateus, o esforço pode chegar a **12–20 h**.

**Maior alavanca de redução:** as 5 redes Tier B concentram quase todo o risco. Desligar `ENABLE_REVERSE_API` reduziria a manutenção para ~2–3 h/mês, ao custo de perder as redes regionais. Uma alternativa intermediária é criar flags por plataforma e desligar apenas a fonte quebrada.

---

## 2. Inventário técnico

### 2.1 Tamanho e distribuição

| Bloco | Arquivos | Linhas aprox. | Observação |
|---|---:|---:|---|
| Adaptadores | 5 | 854 | VTEX, Instabuy, Mateus, VipCommerce e base |
| Orquestração e serviço | 2 | 413 | `aggregator.ts`, `service.ts` |
| API e segurança | 1 | 321 | `app.ts` |
| Configuração | 1 | 296 | `config.ts` |
| HTTP e retry | 1 | 178 | `http.ts` |
| Parser de embalagens | 1 | 388 | `units.ts` |
| Matching e insights | 2 | 266 | `matching.ts`, `insights.ts` |
| Cache, rate limit, single-flight, logs, utils | 5 | 275 | Baixo acoplamento |
| **Total** | **19** | **~2.995** | ~3 mil linhas |

Os adaptadores representam ~29% do código, mas concentram a maior parte do risco operacional.

### 2.2 Dependências

- Runtime: `hono`, `fuzzball`, `react`, `react-dom`.
- Nenhuma dependência de banco, ORM, fila, Redis ou SDK de terceiros.
- Dependabot semanal para npm e GitHub Actions.
- CI roda `npm audit --omit=dev --audit-level=high`, lint, typecheck, testes com cobertura, build, smoke e `wrangler deploy --dry-run`.
- **Risco de dependências:** baixo. O maior acoplamento externo não é biblioteca, são os catálogos das redes.

### 2.3 Infraestrutura

| Recurso | Uso | Custo de manutenção |
|---|---|---|
| Workers | API + headers de segurança | Baixo |
| Static Assets | SPA compilada, headers via `_headers` | Baixo |
| Cache API | Cache de busca de 5 min | Baixo |
| Memória do isolate | Fallback de cache e rate limit | Baixo |
| Rate limit nativo | Entrada e saída por rede | Baixo |
| Workers Logs | Logs JSON estruturados | Baixo, mas cresce com tráfego |
| Secrets | `VIPCOMMERCE_LOJA_KEY` | Rotação eventual |
| Banco / KV / D1 / R2 | Não usado | Zero |

Não há migrações, esquema de banco, backup ou restauração. Isso reduz muito o custo operacional.

---

## 3. Mapa de risco por fonte

| Fonte | Plataforma | Acesso | Fragilidade | Esforço mensal estimado |
|---|---|---|---|---|
| Atacadão | VTEX | Pública | Baixa; API documentada | 0,5–1 h |
| Atacadão Treichel | VTEX | Pública | Baixa; mesma integração | incluído acima |
| São Luiz | Instabuy/IBEcom | Tier B | Média-alta; 403/429, store ID e payload aninhado | 1–2 h |
| Grupo Mateus | Mateus Mais | Tier B, endpoint interno | Alta; Meilisearch não documentado e resolução de loja | 1,5–2,5 h |
| Pinheiro | VipCommerce | Tier B, login anônimo | Alta; organização, token, chave e sessão | 2,5–4 h (compartilhado) |
| Diniz | VipCommerce | Tier B, login anônimo | Alta; mesma integração | incluído acima |
| Villefort | VipCommerce | Tier B, login anônimo | Alta; mesma integração | incluído acima |
| Parser/matching/ranking | Interno | — | Médio; nomes de produtos e fuzzy | 1–2 h |
| Infra/CI/config/logs | Interna | — | Baixo | ~1 h |
| **Total** | | | | **7,5–12,5 h/mês** |

As faixas incluem monitoramento, pequenas correções e incidentes amortizados. Não incluem desenvolvimento de features.

### 3.1 Custo marginal de uma nova fonte

| Tipo de fonte | Esforço inicial | Manutenção recorrente |
|---|---:|---:|
| VTEX pública | 2–4 h | 0,25–0,5 h/mês |
| Instabuy | 4–8 h | 1–2 h/mês |
| VipCommerce (nova rede na mesma plataforma) | 2–4 h | 0,5–1 h/mês |
| Mateus | 8–16 h | 1,5–2,5 h/mês |
| Plataforma desconhecida/reversa | 16–40 h | 3–6 h/mês |

Adicionar uma rede VTEX é barato. Adicionar uma plataforma reversa nova pode custar mais do que manter o restante do back-end.

---

## 4. Drivers do custo de manutenção

### 4.1 APIs externas

1. **Mudança de contrato:** campos, paginação ou formato de preço mudam sem aviso.
2. **Bloqueio/anti-bot:** 403, 429 ou challenge em Instabuy, VipCommerce e Mateus.
3. **Preço por loja/CEP:** exigem configuração de praça e podem variar sem mudança de código.
4. **Rotação de chave:** `VIPCOMMERCE_LOJA_KEY` é pública no bundle da loja, mas pode rotacionar.
5. **ToS:** as fontes Tier B exigem revisão de termos; uma restrição pode forçar remoção da fonte.
6. **Sem contrato formal:** não há SLA nem versionamento das APIs reversas.

### 4.2 Lógica interna

1. **Parser de embalagens (`units.ts`):** 388 linhas e muitos regexes. É o ponto mais sensível a nomes reais de produtos.
2. **Matching fuzzy (`matching.ts`):** usa `fuzzball` com thresholds 85/60. Falsos positivos e negativos exigem ajuste manual.
3. **Ranking por unidade:** depende de tamanho confiável; itens sem tamanho saem do ranking.
4. **Cache e single-flight:** reduzem chamadas upstream, mas a cobertura de `cache.ts` é baixa (51,9% statements).
5. **Rate limit:** é aproximado por localização; não é um limite global estrito.

### 4.3 Operação e configuração

1. **`CONTACT_EMAIL` ainda é placeholder** (`contato@seudominio.com.br`) no `wrangler.jsonc`; deve ser trocado antes de uso público.
2. **`MATEUS_MARKET_ID` vazio** faz o adapter resolver a loja em runtime; definir o ID reduz uma chamada e um ponto de falha por isolate.
3. ~~**`run_worker_first: true`** faz requests de assets também invocarem o Worker e serem cobrados como requests.~~ **Resolvido:** agora só `/api` e `/api/*` passam pelo Worker; assets são servidos diretamente.
4. **Logs com 100% de amostragem** (padrão): volume cresce com o tráfego.
5. **Uma flag global (`ENABLE_REVERSE_API`)** desliga todas as fontes regionais; não há como desligar só VipCommerce ou só Mateus.
6. **Sem monitoramento sintético das fontes**: uma quebra pode ficar silenciosa até alguém reclamar.

---

## 5. Custo operacional na Cloudflare

### 5.1 Preços de referência (dezembro/2026)

| Item | Free | Paid |
|---|---|---|
| Requisições ao Worker | 100.000/dia | 10 milhões/mês inclusos; US$ 0,30/milhão extra |
| CPU | 10 ms por invocação | 30 milhões ms/mês inclusos; US$ 0,02/milhão ms extra |
| Assets estáticos | Gratuitos e ilimitados | Gratuitos e ilimitados |
| Workers Logs | 0,5 GB/dia, retenção 7 dias | 50 GB/mês de ingestão + 10 GB-month de storage inclusos |
| Rate limit binding | Sem cobrança separada documentada | Sem cobrança separada documentada |
| Plano mínimo | US$ 0 | US$ 5/mês por conta |

Observações:

- Assets são gratuitos porque são servidos diretamente pelo binding de assets. Com `run_worker_first` seletivo (`["/api", "/api/*"]`), apenas a API invoca o Worker.
- Subrequests para os catálogos não são cobrados individualmente; o custo é a invocação do Worker e o CPU.
- O plano Free tem limite de **10 ms de CPU por invocação**. Uma busca com parsing de centenas de produtos e fuzzy matching pode se aproximar ou ultrapassar isso. Para produção, o plano Paid (US$ 5/mês) é o mais realista.
- A cotação do dólar varia; os valores em reais abaixo são ilustrativos.

### 5.2 Cenários de tráfego

Premissas:

- Assets servidos diretamente e gratuitos; apenas buscas/rotas de API invocam o Worker.
- 1 request de API por busca; page views não entram na conta de requests do Worker.
- CPU média: 20–50 ms por busca.
- Logs: ~0,5 KB por evento; ~7 eventos `chain_search` por busca.
- O plano Free tem limite de **10 ms de CPU por invocação**; para buscas com parsing, o Paid é o cenário realista.

| Cenário | Page views/mês | Buscas/mês | Requests ao Worker/mês | Custo estimado |
|---|---:|---:|---:|---:|
| Baixo | 30 mil | 5 mil | ~5 mil | US$ 0–5 (CPU pode exigir Paid) |
| Médio | 300 mil | 50 mil | ~50 mil | US$ 5 |
| Alto | 1 milhão | 150 mil | ~150 mil | US$ 5 |
| Muito alto | 5 milhões | 500 mil | ~500 mil | US$ 5 |
| Escala | 20 milhões | 2 milhões | ~2 milhões | ~US$ 5–7 (CPU) |
| Extremo | 100 milhões | 10 milhões | ~10 milhões | ~US$ 8–15 (CPU + possível excesso de logs) |

**Leitura:** com assets fora do Worker, o custo de requests praticamente desaparece. O que pesa é CPU e logs em volumes muito altos. Até 10 milhões de buscas/mês, os 10 milhões de requests inclusos no Paid cobrem a API.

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

- HTML/CSS/JS e o fallback `/comparar` são servidos diretamente pelos assets.
- `web/public/_headers` aplica CSP, HSTS, COOP/CORP, Permissions Policy, `X-Content-Type-Options`, `X-Frame-Options` e cache `immutable` de 1 ano em `/assets/*`.
- A API mantém os headers em `src/app.ts`, porque `_headers` não se aplica a respostas geradas pelo Worker.
- `X-Request-Id` continua nas respostas da API; assets estáticos não têm esse header dinâmico.
- Custo de manutenção: manter as duas listas de headers em sincronia; o arquivo `_headers` é copiado pelo Vite a partir de `web/public/`.

---

## 6. Custo de engenharia

### 6.1 Rotina mensal

| Atividade | Horas/mês |
|---|---:|
| Revisão de dependabot e dependências | 1–2 |
| Revisão de logs, erros e alertas | 0,5–1 |
| Validação manual/amostral das fontes | 1–2 |
| Pequenas correções de parser/matching | 0,5–1 |
| CI, deploy, secrets e configuração | 0,5–1 |
| Documentação e changelog | 0,5 |
| **Subtotal preventivo** | **4–7,5** |

### 6.2 Incidentes amortizados

| Incidente | Frequência assumida | Esforço por evento |
|---|---|---:|
| Ajuste de parser/nome de produto | 1–2/trimestre | 1–3 h |
| Instabuy 403/429 ou payload | 1/trimestre | 2–4 h |
| Mateus mudou endpoint/loja | 1/trimestre | 4–8 h |
| VipCommerce token/chave/fluxo | 1/trimestre | 4–12 h |
| CVE/dependência crítica | 1/trimestre | 1–4 h |
| **Média amortizada** | | **~2–4 h/mês** |

### 6.3 Cenários de esforço

| Cenário | Horas/mês | Custo a R$ 100/h | Custo a R$ 150/h |
|---|---:|---:|---:|
| Estável, sem incidentes | 4–6 | R$ 400–600 | R$ 600–900 |
| Realista, com incidentes amortizados | 8–12 | R$ 800–1.200 | R$ 1.200–1.800 |
| Mês com quebra de VipCommerce/Mateus | 12–20 | R$ 1.200–2.000 | R$ 1.800–3.000 |
| Expansão de uma fonte reversa | +8–16 no mês | +R$ 800–1.600 | +R$ 1.200–2.400 |

**Anual realista:** 96–144 h de engenharia (R$ 9.600–21.600 entre R$ 100–150/h), mais US$ 60/ano de Workers Paid (≈ R$ 324) e domínio opcional.

Se a manutenção for feita pelo próprio fundador, o custo é de oportunidade: cada hora em API reversa é uma hora que não vai para produto, conteúdo ou aquisição.

---

## 7. Hotspots e dívida técnica

| Item | Risco | Impacto | Ação sugerida |
|---|---|---|---|
| VipCommerce (3 redes) | Alto | Token, chave, sessão, 3 catálogos | Flag por plataforma; avaliar custo/benefício |
| Mateus | Alto | Endpoint interno e resolução de loja | Definir `MATEUS_MARKET_ID`; monitorar |
| Instabuy | Médio-alto | 403/429 e payload aninhado | Monitorar; manter fonte desligável |
| Cobertura de `cache.ts` | Médio | Cache quebrado multiplica chamadas upstream | Testes com `caches` mockado |
| Cobertura de `http.ts` | Médio | Retry/timeout regressivo | Testes de erro e abort |
| Cobertura VipCommerce | Médio | Menor cobertura entre adapters (75,4%) | Testes de login e sessão |
| `CONTACT_EMAIL` placeholder | Baixo | User-Agent e contato inválidos | Trocar antes do uso público |
| `MATEUS_MARKET_ID` vazio | Baixo | Uma chamada extra por isolate | Configurar o ID em produção |
| `ENABLE_REVERSE_API` global | Médio | Não permite desligar só a fonte quebrada | Flags por plataforma |
| Sem monitoramento sintético | Alto | Quebra silenciosa | Check diário das fontes |
| `run_worker_first` seletivo (aplicado) | Baixo | Headers em dois lugares | Manter `_headers` e `src/app.ts` em sincronia |
| Logs 100% | Baixo/médio | Custo em tráfego alto | Sampling quando necessário |
| ToS das fontes Tier B | Alto (não técnico) | Remoção forçada de fontes | Revisão jurídica e plano B |
| Bus factor 1 | Médio | Conhecimento concentrado | Runbooks e docs por fonte |

---

## 8. Plano de redução de custo

### P0 — próximos 30 dias (6–10 h)

1. **Trocar `CONTACT_EMAIL`** no `wrangler.jsonc` por um endereço real.
2. **Definir `MATEUS_MARKET_ID`** em produção para eliminar a resolução de loja em runtime.
3. **Criar verificação sintética diária das fontes:** um script/workflow que consulta a produção e verifica `sources[].status` para cada rede.
4. **Configurar alerta** para 5xx, 429 e `chain_search` com `status != ok`.
5. **Registrar no runbook** o primeiro passo de diagnóstico de cada fonte.

**Impacto:** reduz o tempo de detecção de dias/semanas para horas.

### P1 — próximo trimestre (12–18 h)

1. **Flags por plataforma:** `ENABLE_VIPCOMMERCE`, `ENABLE_MATEUS`, `ENABLE_INSTABUY`.
2. **Testes para `cache.ts` e caminhos de erro de `http.ts`.**
3. **Testes adicionais de VipCommerce** (login, token expirado, sessão em cache).
4. **Runbook por fonte** com sintomas, endpoint, campos e rollback.
5. **Avaliar `head_sampling_rate`** nos logs se o tráfego crescer.

### P2 — decisão estratégica

1. **Avaliar VipCommerce:** 3 redes, mas 2,5–4 h/mês de manutenção e risco de ToS. Se o uso for baixo, desligar ou remover pode cortar ~30–40% do esforço.
2. **Manter a otimização de assets:** `run_worker_first` cobre só `/api` e `/api/*`; revise `web/public/_headers` e `src/app.ts` juntos quando alterar CSP ou headers de segurança.
3. **Só adicionar novas fontes reversas** se houver orçamento explícito de manutenção (2–6 h/mês por fonte).

---

## 9. Recomendação

1. **Orçamento de manutenção:** reservar **8 h/mês** e **1 dia por trimestre** para validação ao vivo das fontes.
2. **Prioridade:** monitoramento sintético e flags por fonte antes de qualquer nova feature de catálogo.
3. **Custo operacional:** manter Workers Paid (US$ 5/mês) pela CPU e pelo limite diário; o Free é arriscado para buscas com parsing.
4. **Decisão de portfólio:** manter VTEX + uma ou duas fontes regionais de maior valor. VipCommerce é a fonte mais cara de manter e deve ser justificada por uso real.
5. **Se o orçamento for zero:** desligar `ENABLE_REVERSE_API` e operar apenas com Atacadão e Treichel. A manutenção cai para ~2–3 h/mês, com perda de cobertura regional.

---

## 10. Referências de preço

- Cloudflare Workers — Pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Workers — Static Assets billing: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- Cloudflare Observability — Pricing: https://developers.cloudflare.com/observability/pricing/
- Cloudflare Workers Logs: https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- Cloudflare Workers Rate Limiting API: https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- Cloudflare Workers Static Assets — Headers: https://developers.cloudflare.com/workers/static-assets/headers/
- Cloudflare Workers — `run_worker_first`: https://developers.cloudflare.com/workers/static-assets/binding/

> Valores em dólar são preços públicos de lista, sem impostos e sujeitos a alteração. Valores em reais usam uma referência ilustrativa de câmbio e servem apenas para dimensionar ordem de grandeza.
