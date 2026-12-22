# Instabuy/IBEcom — Tier B (experimental)

Plataforma: **Instabuy/IBEcom** (Web Store 4.42.3).
Rede implementada no escopo CE: **R Center Supermercados** (Fortaleza/Eusébio).

## Fluxo

```text
GET https://api.ibecom.com.br/api_ecommerce/v5/search?search={termo}&page=1&N=50
    header: X-IB-Store-Id: <ObjectId de 24 caracteres da loja>
```

- **Auth:** nenhuma. O header `X-IB-Store-Id` identifica a loja e exige o
  ObjectId de 24 caracteres, configurado em `ChainConfig.storeId`. O adapter
  também envia `Origin`/`Referer` derivados do `baseUrl` da vitrine, como o
  front-end público.
- **Fallback:** sem `storeId`, o adapter tenta `/api_ecommerce/v5/stores` por
  `subdomain` e depois por `custom_domain`.
- **Paginação:** `page` começa em 1; `N` é o tamanho da página; o loop para por
  `meta.last_page`, total ou página incompleta.

## R Center Supermercados

Loja de referência: **Messejana** (Fortaleza/CE)
`baseUrl`: `https://messejana.rcentersupermercado.com.br`

| Loja | Cidade | Store ID (ObjectId) |
|---|---|---|
| Messejana | Fortaleza/CE | `6997527b384557fd9a27d83a` |
| Santa Rosa | Fortaleza/CE | `6997422974a8c60e13fe2f7a` |
| Eusébio | Eusébio/CE | `6ad762cea321412f6528fe56` |

A loja Messejana é usada como referência do ranking por rede.

## Campos usados no listing

| Campo | Uso |
|---|---|
| `name` | nome do produto |
| `slug` | URL `${baseUrl}/p/${slug}` |
| `brand` | marca |
| `price_config.price` | preço de etiqueta |
| `price_config.price_discount.promo_price` | preço promocional |
| `price_config.promo_crm_massive.price` | promoção CRM |
| `min_price_valid` | menor preço válido exibido |
| `stock.has_available_stock` | disponibilidade (`false` ignora o item) |
| `image` | chave da imagem em `assets.ibecom.com.br` |
| `unit_type` | apoio; o tamanho é extraído do nome |

O listing não traz EAN; o tamanho vem do parser de nomes.

## Status e riscos

- **StoreIds validados** no reconhecimento para as três lojas do R Center.
- **Investigação do HTTP 403 (22/12/2026):** testado ao vivo com o storeId da
  Messejana (`6997527b384557fd9a27d83a`) e variações de `User-Agent`,
  `Origin`/`Referer`, `Accept` e header em minúsculas. A resposta é HTML do
  Cloudflare, não JSON da API: ora challenge (`cf-mitigated: challenge`,
  “Just a moment…”), ora bloqueio (`403`, “Sorry, you have been blocked”),
  também no domínio da vitrine `messejana.rcentersupermercado.com.br`. Em uma
  chamada intermediária o mesmo request retornou `200`, confirmando que o
  bloqueio é **intermitente por egress/IP** e não falta de storeId ou base
  errada; `curl` também recebeu `403` e o teste de busca do reconhecimento
  funcionou em outro momento.
- **Tratamento:** o adapter passou a enviar `Origin`/`Referer` da vitrine; se
  o Cloudflare responder challenge/403, o `HttpClient` converte em
  `Instabuy: acesso bloqueado (HTTP 403)` e a falha fica isolada na rede, sem
  derrubar as demais. Não há tentativa de resolver challenge, captcha ou
  impersonation TLS.
- Se a plataforma bloquear de forma consistente, mantenha a fonte isolada ou
  desligada (`ENABLE_REVERSE_API=false`) em vez de contornar a proteção.
- Revisar ToS antes de uso público; uso anônimo e somente leitura.
