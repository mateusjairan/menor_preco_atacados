# Registro de APIs — Radar de Preço CE

Status de cada fonte. Atualize ao descobrir/validar um endpoint.
**Nunca** registre token, cookie ou chave neste arquivo.

> Runtime atual: Cloudflare Workers + `fetch` nativo. O escopo é o Ceará;
> veja `src/config.ts` para a lista de redes.

## Legenda

| Símbolo | Significado |
|---|---|
| ✅ | Validado, em produção |
| 🧪 | Experimental, atrás de feature flag |
| 🔬 | Fluxo identificado, não homologado |
| ⛔ | Bloqueado ou fora de escopo |

---

## Tier A — públicas

### VTEX (2 redes)

- **Redes:** Atacadão, Atacadão Treichel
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

### Instabuy/IBEcom (São Luiz Supermercado)

Detalhes do fluxo em [`saoluiz.md`](saoluiz.md).

- **Loja:** `https://supermercadosaoluiz.instabuy.com.br`
- **Store ID (ObjectId):** `62e14cdf304c2fd7d2f8e005`
- **API:** `https://api.ibecom.com.br/api_ecommerce/v5`
- **Fluxo:**
  ```
  GET /search?search={termo}&page=1&N=50    -> itens (header X-IB-Store-Id)
  ```
- **Auth:** nenhuma; apenas o header `X-IB-Store-Id` com o ObjectId da loja
- **Status:** ✅ experimental, validado ao vivo com `leite condensado` (18 itens)
- **Campos usados:** `name`, `slug`, `brand`, `price_config`, `min_price_valid`,
  `stock.has_available_stock`, `image`

### VipCommerce (Pinheiro, Diniz e Villefort)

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
- **Status:** ✅ experimental para Pinheiro, Diniz e Villefort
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

| Rede | Motivo | Status |
|---|---|---|
| Assaí | Sem catálogo público de produtos; `/busca` é busca de conteúdo e compra online via app/Rappi/Uber. Ver [`assai.md`](assai.md) | ⛔ |
| Extra | Stack Next.js/Casas Bahia, fora do escopo | ⛔ |
| Carrefour | API de catálogo 403/503 | ⛔ |
| GPA (Pão de Açúcar/Bompreço) | API privada Next.js, preço por CEP; Bompreço indisponível | ⛔ |
| Novo Atacarejo | app-first | ⛔ |
| Recibom | app-first | ⛔ |

### Nota sobre o runtime da Cloudflare

A versão JavaScript usa `fetch` nativo do Cloudflare Workers, com timeout por
request, retry em 429/5xx, rate limit de 2 req/s por rede e cache de 5 minutos.
Não há impersonation TLS. O egress é compartilhado pela Cloudflare, então uma
rede pode bloquear a chamada; o erro fica isolado naquela fonte e as demais
continuam respondendo.

A chave `VIPCOMMERCE_LOJA_KEY` é pública no bundle da plataforma, mas não é
versionada: use `.dev.vars` localmente e `wrangler secret put` em produção.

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
