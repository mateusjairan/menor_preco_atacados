# São Luiz — Mercadapp/Merconnect (Tier B)

Rede: **São Luiz / Mercadinhos São Luiz** (Grupo São Luiz, Fortaleza/CE; maior
rede do Ceará, com 21 lojas no estado).
Site: `https://mercadinhossaoluiz.com.br`
Plataforma: **Mercadapp/Merconnect**
Brand ID público: `221`
Loja de referência: **Miguel Dias** (`marketId` 386, Fortaleza/CE)
Status: **experimental**, validado ao vivo (Tier B, `ENABLE_REVERSE_API`).

O slug `saoluiz` no projeto agora representa a rede cearense correta. A
configuração anterior apontava por engano para uma loja Instabuy de
Brasília/DF; ela foi removida e o São Luiz passou para o adapter Mercadapp,
junto com as demais redes cearenses da plataforma.

## Fluxo

O fluxo completo (OAuth `client_credentials`, lista de lojas e busca por item)
está documentado em [`mercadapp.md`](mercadapp.md):

```text
POST https://merconnect.mercadapp.com.br/oauth/token
GET  https://merconnect.mercadapp.com.br/mapp/v3/markets/386/items/search?page=1&query={termo}
```

- **Auth:** token anônimo `client_credentials`; `MERCADAPP_CLIENT_ID` é o
  `client_id` público do bundle, não versionado.
- **Headers:** `Origin`/`Referer` `https://mercadinhossaoluiz.com.br` e
  `Authorization: Bearer <token>`.
- **Loja:** Miguel Dias (386) como referência; outras lojas conhecidas incluem
  Virgílio Távora (383), Oliveira Paiva (355), Cocó (384), Eusébio (421),
  Sobral (1583) e Juazeiro (369).

## Campos e riscos

Ver [`mercadapp.md`](mercadapp.md). Em resumo: `description`, `price`,
`original_price`, `stock`, `bar_code`, `slug`, `image`; tamanho extraído do
nome por `src/units.ts`. Preço e sortimento variam por loja e o egress local
pode sofrer rate limit; a falha fica isolada na fonte. Uso somente leitura e
anônimo, sem token de usuário.
