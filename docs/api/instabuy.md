# Instabuy/IBEcom — Tier B (plataforma suportada, sem rede ativa)

Plataforma: **Instabuy/IBEcom** (Web Store 4.42.3).

**Não há rede Instabuy ativa no pool atual.** O adapter permanece no código
como plataforma suportada para futuras redes homologadas. A rede que usava a
plataforma foi removida do projeto por depender de proteção anti-bot/challenge
Cloudflare difícil de contornar, fora do escopo de compliance.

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

- **Status:** ⛔ sem rede ativa no pool atual. A plataforma usa proteção
  anti-bot/challenge Cloudflare que pode responder `403`/challenge conforme o
  egress e não deve ser contornada (fora do escopo de compliance).
- **Tratamento no adapter:** se o Cloudflare responder challenge/403, o
  `HttpClient` converte em `Instabuy: acesso bloqueado (HTTP 403)` e a falha
  fica isolada na rede, sem derrubar as demais. Não há tentativa de resolver
  challenge, captcha ou impersonation TLS.
- Para reativar uma rede Instabuy, ela precisa ser homologada sem proteção
  anti-bot que exija bypass; caso contrário, mantenha fora do pool.
- Revisar ToS antes de qualquer uso público; uso anônimo e somente leitura.
