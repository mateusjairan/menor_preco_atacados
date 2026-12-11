# São Luiz Supermercado — Instabuy/IBEcom (Tier B)

Rede: **São Luiz Supermercado** (Grupo MSLZ, Fortaleza/CE; maior rede do Ceará
em faturamento e uma das mais lembradas em Fortaleza).
Loja: `https://supermercadosaoluiz.instabuy.com.br`
API: `https://api.ibecom.com.br`
Store ID público (ObjectId): `62e14cdf304c2fd7d2f8e005`
Status: **experimental**, validado ao vivo (Tier B, `ENABLE_REVERSE_API`).

O São Luiz substituiu o Cometa na lista de fontes. A loja usa a plataforma
Instabuy/IBEcom, a mesma do app "Supermercado São Luiz".

## Fluxo

```text
GET /api_ecommerce/v5/search?search={termo}&page=1&N=50
    headers: X-IB-Store-Id: 62e14cdf304c2fd7d2f8e005
```

- **Auth:** nenhuma. O header `X-IB-Store-Id` identifica a loja e exige o
  **ObjectId** de 24 caracteres, não o `store_id` numérico da página.
- **Paginação:** `page` começa em 1; `N` é o tamanho da página.
- **Resolução:** o storefront expõe o ObjectId no payload `storeData.store.id`;
  ele fica configurado em `src/config.ts` para evitar uma chamada extra.
- **Fallback:** se o `storeId` não estiver configurado, o adapter tenta
  `/api_ecommerce/v5/stores` por `subdomain` e depois por `custom_domain`.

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
| `stock.has_available_stock` | disponibilidade |
| `image` | chave da imagem em `assets.ibecom.com.br` |
| `unit_type` | apoio (`UNI`, `KG`, `L`, `BOX`, ...) |

O listing não traz EAN nem o `package` completo; o tamanho é extraído do nome
com o mesmo parser das outras redes. Produtos sem tamanho identificado ficam
fora do ranking por unidade.

## Status e riscos

- **Validado ao vivo:** busca por `leite condensado` retornou 18 itens na API,
  com preço, embalagem e URL do produto.
- **Storefront validado:** `supermercadosaoluiz.instabuy.com.br` respondeu 200 e
  expôs o ObjectId da loja no payload `storeData`.
- **Egress:** o host local recebeu `429 / error code 1015` da Cloudflare em
  testes com `curl`, mas o Worker conseguiu acessar a API. O comportamento pode
  variar por egress; a falha fica isolada na fonte.
- Se a plataforma bloquear de forma consistente, mantenha a fonte desligada
  (`ENABLE_REVERSE_API=false`) em vez de contornar a proteção.
- Revisar ToS antes de uso público.
