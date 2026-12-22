# Registro de APIs — Radar de Preço CE

Status de cada fonte. Atualize ao descobrir/validar um endpoint.
**Nunca** registre token, cookie ou chave neste arquivo.

> Runtime atual: Cloudflare Workers + `fetch` nativo. O escopo é o Ceará;
> veja `src/config.ts` para a lista de redes. A rota `/api/basket` lê apenas o
> snapshot publicado no D1 para comparar a cesta básica (12 itens na
> quantidade-alvo pelo preço por unidade-base, aceitando embalagens
> equivalentes); os adapters são usados somente pela captura agendada (e pela
> busca ao vivo quando `SEARCH_LIVE_FALLBACK=true`).

## Legenda

| Símbolo | Significado |
|---|---|
| ✅ | Validado, em produção |
| 🧪 | Experimental, atrás de feature flag |
| 🔬 | Fluxo identificado, não homologado |
| ⛔ | Bloqueado ou fora de escopo |

---

## Tier A — públicas

### VTEX (1 rede)

- **Redes:** Atacadão (rede nacional com lojas no CE)
- **Endpoint:**
  ```
  GET {base_url}/api/catalog_system/pub/products/search?ft={termo}&_from=0&_to=49
  ```
- **Auth:** nenhuma
- **Status:** ✅
- **Observações:**
  - `206 Partial Content` é resposta normal.
  - Preço em `items[].sellers[].commertialOffer.Price`.
  - `AvailableQuantity == 0` → ignorar SKU.
  - Preço é do canal padrão; pode variar por CEP/loja.
  - **Espaços no `ft` precisam ser `%20`, não `+`.** Com `+` a VTEX devolve
    `400 Bad Request! Scripts are not allowed!`. O `HttpClient` usa
    `encodeURIComponent` para garantir `%20`.

---

## Tier B — reversas

### Mercadapp/Merconnect (São Luiz, Super Lagoa, Carnaúba, Araripe, Moranguinho, Super MiniBox, Armazém Fortali e Super Cumbuco)

Detalhes do fluxo em [`mercadapp.md`](mercadapp.md) e [`saoluiz.md`](saoluiz.md).

- **Base:** `https://merconnect.mercadapp.com.br`
- **Fluxo:**
  ```
  POST /oauth/token                                      -> token anônimo (client_credentials)
  GET  /mapp/v2/markets?brand_id={id}                    -> lojas da marca
  GET  /mapp/v3/markets/{marketId}/items/search?page=1&query={termo}
  ```
- **Headers:** `Origin`/`Referer` derivados do `baseUrl` de cada marca
  (`MERCADAPP_ORIGIN` é override opcional), `Authorization: Bearer <token>`
- **Auth:** `client_id` público do bundle via `MERCADAPP_CLIENT_ID` (não
  versionado) e `MERCADAPP_ORIGIN` opcional; token OAuth só em memória
- **Redes/lojas:** São Luiz brand 221 (market 386 Miguel Dias), Super Lagoa 25
  (181 Parangaba), Carnaúba 27 (65 Aldeota), Araripe 35 (138 Bom Jardim),
  Moranguinho 39 (45 Horizonte), Super MiniBox 69 (53 Aracati), Armazém
  Fortali 8 (71 Messejana), Super Cumbuco 245 (391 Caucaia)
- **Status:** ✅ experimental, validado ao vivo nas 8 marcas (token, lojas e
  busca por `arroz`)
- **Campos usados:** `description`, `price`, `original_price`, `stock`,
  `bar_code`, `slug`, `image`, `has_next_page`

### Instabuy/IBEcom (sem rede ativa no momento)

Detalhes do fluxo em [`instabuy.md`](instabuy.md).

- **Status:** ⛔ nenhuma rede Instabuy ativa no pool atual; a rede anterior foi
  removida por usar proteção anti-bot/challenge Cloudflare difícil de contornar
  (fora do escopo de compliance). O adapter permanece no código como plataforma
  suportada, sem rede configurada.
- **API:** `https://api.ibecom.com.br/api_ecommerce/v5`
- **Fluxo:**
  ```
  GET /search?search={termo}&page=1&N=50    -> itens (header X-IB-Store-Id)
  ```
- **Auth:** nenhuma; apenas o header `X-IB-Store-Id` com o ObjectId da loja
- **Campos usados:** `name`, `slug`, `brand`, `price_config`, `min_price_valid`,
  `stock.has_available_stock`, `image`

### VipCommerce (Pinheiro e Diniz)

Detalhes do fluxo em [`vipcommerce.md`](vipcommerce.md).

- **Plataforma:** VipCommerce white-label ("Supermercados Online")
- **Base:** `https://services.vipcommerce.com.br/api-admin/v1`
- **Fluxo:**
  ```
  GET  /organizacoes/filiais/dominio/{host}  -> orgId, filialId, enderecoServidor
  POST /org/{orgId}/auth/loja/login          -> token anônimo da loja
  GET  /org/{orgId}/filial/1/centro_distribuicao/1/loja/buscas/produtos/termo/{termo}
  ```
- **Headers de tenant:** `DomainKey`, `OrganizationId`, `sessao-id`
- **Auth:** token anônimo obtido pelo front-end; chave pública via
  `VIPCOMMERCE_LOJA_KEY`
- **Status:** ✅ experimental para Pinheiro e Diniz
- **Bloqueios:**
  - Revisar ToS antes de ligar.
  - Confirmar que a chamada é anônima (sem login de cliente).
  - Não versionar token ou chave.
  - Feature flag `ENABLE_REVERSE_API`.
  - O login usa `organizacao.enderecoServidor`, não o domínio da vitrine.

### Grupo Mateus (Mateus Mais)

Detalhes de request/response em [`mateus.md`](mateus.md).

- **Arquitetura:** SPA Angular + API anônima em `app.mateusmais.com.br`
- **Busca:** `POST /api/products/internal/v1/service/priority` com serviço
  `meilisearch` e filtro por `market_id`
- **Loja:** resolvida por `GET /api/products/market-category-group/`; padrão
  Fortaleza/CE, configurável por ambiente
- **Auth:** nenhuma
- **Campos de preço:** `hits[].sale_price`, `hits[].price`, `hits[].low_price`
- **Status:** ✅ experimental (Tier B, `ENABLE_REVERSE_API`)
- **Riscos:** endpoint não documentado, preço por loja, mudanças no SPA

---

## Tier C — bloqueadas/fora do escopo

| Rede | Slug | Motivo | Status |
|---|---|---|---|
| Assaí | `assai` | Sem catálogo público de produtos; `/busca` é busca de conteúdo e compra online via app/Rappi/Uber. Ver [`assai.md`](assai.md) | ⛔ |
| Carrefour | `carrefour` | API de catálogo responde 403/503; sem fonte pública estável | ⛔ |
| GPA / Pão de Açúcar | `gpa` | API privada Next.js, preço por CEP e catálogo por loja | ⛔ |
| Sam's Club | `samsclub` | Catálogo online exige login de sócio/CEP e API privada | ⛔ |
| Cometa | `cometa` | Delivery em Flutter/Firebase com backend custom sem API pública | ⛔ |
| Frangolândia | `frangolandia` | Só divulga encartes/ofertas, sem catálogo de preços consultável | ⛔ |
| Centerbox | `centerbox` | App Instabuy sem storeId público resolvido e egress local bloqueia `instabuy.app.br` | ⛔ |

Essas redes aparecem em `/api/chains` e no seletor da UI como fora do pool
(`implemented: false`, `access: "unsupported"`), com o motivo documentado.

**Fora do escopo (não operam no Ceará):** Atacadão Treichel (Pelotas/RS),
Villefort (MG/GO), Mercantil Atacado e Hiperideal (BA), Nordestão (RN/PB) e
Extra (Casas Bahia, Next.js). **GBarbosa** fechou as lojas do CE em
outubro/2026 e não é incluído no projeto. **R Center Supermercados** foi
removido por usar proteção anti-bot/challenge Cloudflare difícil de contornar
(fora do escopo de compliance).

## Snapshot D1

As coletas são agendadas (cron de madrugada em Fortaleza) e persistidas no D1
(`capture_runs`, `capture_run_chains`, `products`, `price_history`,
`capture_terms`, `capture_term_products`). `/api/basket` e `/api/search`
(termos monitorados) leem o snapshot publicado sem chamar catálogos externos:
`/api/basket` faz 2 consultas D1 no cache miss e 0 no HIT do cache curto de
30s. `/api/search` fora dos termos monitorados só usa busca ao vivo com
`SEARCH_LIVE_FALLBACK=true` (padrão `false`). Detalhes em `README.md` e
`docs/deploy/cloudflare.md`.

### Nota sobre o runtime da Cloudflare

A versão JavaScript usa `fetch` nativo do Cloudflare Workers, com timeout por
request, retry em 429/5xx, rate limit de 2 req/s por rede e cache de 5 minutos.
Não há impersonation TLS. O egress é compartilhado pela Cloudflare, então uma
rede pode bloquear a chamada; o erro fica isolado naquela fonte e as demais
continuam respondendo.

As chaves `VIPCOMMERCE_LOJA_KEY` e `MERCADAPP_CLIENT_ID` são públicas no bundle
das respectivas plataformas, mas não são versionadas: use `.dev.vars`
localmente e `wrangler secret put` em produção.

---

## Template para nova fonte

```md
### {Rede}

- **Base:**
- **Endpoint:**
- **Método:**
- **Headers:**
- **Paginação:**
- **Campos de preço:**
- **Auth:**
- **Status:** 🔬
- **Riscos:**
```
