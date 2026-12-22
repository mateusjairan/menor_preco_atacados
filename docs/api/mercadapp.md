# Mercadapp / Merconnect — Tier B (experimental)

Plataforma usada por **São Luiz**, **Super Lagoa**, **Carnaúba**, **Araripe**,
**Moranguinho**, **Super MiniBox**, **Armazém Fortali** e **Super Cumbuco**.
Um único adapter (`src/adapters/mercadapp.ts`) atende todas as redes,
parametrizado por `brandId` e `marketId` em `src/config.ts`.

Status: **experimental**, atrás de `ENABLE_REVERSE_API`. Endpoints validados ao
vivo (somente leitura) em 22/12/2026.

## Fluxo

```text
POST https://merconnect.mercadapp.com.br/oauth/token
     headers: Origin/Referer https://mercadinhossaoluiz.com.br
     body: {"client_id":"<client_id público>","grant_type":"client_credentials"}
     -> {"access_token":"...","token_type":"Bearer","expires_in":3600,...}

GET https://merconnect.mercadapp.com.br/mapp/v2/markets?brand_id=<brandId>
     headers: Authorization: Bearer <token>

GET https://merconnect.mercadapp.com.br/mapp/v3/markets/<marketId>/items/search?page=1&query=<termo>
     headers: Authorization: Bearer <token>
     -> {"mixes":[{"id":...,"items":[{...}]}],"has_next_page":true}
```

- **Auth:** OAuth `client_credentials` anônimo. O `client_id` é público no
  bundle do SPA da plataforma, mas **não é versionado**: configure
  `MERCADAPP_CLIENT_ID` em `.dev.vars` / secret do Worker. Sem a variável, as
  redes Mercadapp aparecem indisponíveis no seletor com motivo explícito.
- **Origem:** por padrão `Origin`/`Referer` são derivados do `baseUrl` de cada
  rede (ex.: `https://comprasonline.superlagoa.com.br`,
  `https://carnaubasupermercados.com.br`), como o front-end de cada marca.
  `MERCADAPP_ORIGIN` é apenas um override opcional; se vazio, usa a origem da
  rede (e `https://mercadinhossaoluiz.com.br` como fallback se não houver
  `baseUrl` válido). Validado ao vivo: token e busca responderam 200 com o
  origin de cada uma das 8 marcas.
- **Token:** cacheado apenas em memória por isolate/client_id
  (`expires_in - 60s`), sem persistência. O `POST /oauth/token` tem
  single-flight por `client_id`: as 8 marcas em paralelo no cold start fazem
  um único POST e cada adapter aplica o token no próprio cliente com seu
  `Origin`/`Referer`. `clearMercadappTokens()` existe para testes.
- **Paginação:** `page` começa em 1; o loop segue enquanto `has_next_page` for
  `true`, respeitando `MAX_PAGES` / `maxPages` (o endpoint da cesta fixa 1
  página por termo para limitar subrequests).
- **Lojas:** o catálogo `mapp/v2/markets?brand_id=<id>` lista as lojas da
  marca. A loja de referência de cada rede fica fixa em `src/config.ts` para
  evitar uma chamada extra por busca.

## Redes e lojas de referência

| Rede | Slug | brandId | Loja de referência (marketId) | Cidade |
|---|---|---:|---|---|
| São Luiz | `saoluiz` | 221 | Miguel Dias (386) | Fortaleza/CE |
| Super Lagoa | `superlagoa` | 25 | Parangaba (181) | Fortaleza/CE |
| Carnaúba | `carnauba` | 27 | Aldeota (65) | Fortaleza/CE |
| Araripe | `araripe` | 35 | Bom Jardim (138) | Fortaleza/CE |
| Moranguinho | `moranguinho` | 39 | Horizonte (45) | Horizonte/CE |
| Super MiniBox | `minibox` | 69 | Aracati Centro (53) | Aracati/CE |
| Armazém Fortali | `fortali` | 8 | Messejana (71) | Fortaleza/CE |
| Super Cumbuco | `cumbuco` | 245 | Caucaia (391) | Caucaia/CE |

Outras lojas conhecidas por marca (não são a referência do ranking):

- **São Luiz:** 383 Virgílio Távora, 355 Oliveira Paiva, 384 Cocó, 421 Eusébio,
  1583 Sobral, 369 Juazeiro, entre outras (21 lojas no CE).
- **Super Lagoa:** 89 Rodolfo Teófilo, 109 Lago Jacarey, 262 Santos Dumont,
  157 Sobral, 122 Juazeiro do Norte.
- **Carnaúba:** 70 Messejana, 79 Maestro, 99 Luciano Cavalcante, 78 Itaitinga,
  786 Porto das Dunas.
- **Araripe:** 46 Eusébio.
- **Moranguinho:** 27 Pacajus, 28 Cascavel, 1345 Beberibe.
- **Super MiniBox:** 714 Beberibe, 1371 Canoa Quebrada, 1373 Jaguaruana,
  1311 Fortim, 1617 Icapuí.

## Campos usados no item

| Campo | Uso |
|---|---|
| `description` / `short_description` | nome do produto |
| `price` | preço efetivo |
| `original_price` / `list_price` | preço de lista, se maior |
| `stock` | estoque; `<= 0` é ignorado |
| `bar_code` / `ean` | EAN quando numérico |
| `image` / `images[]` | imagem |
| `slug` + `market_id` + `section_id` | URL `${baseUrl}/loja/{marketId}/categoria/{sectionId}/produto/{slug}` |
| `brand` / `brand_name` | marca |
| `has_next_page` | paginação |

O tamanho da embalagem é extraído do nome com `src/units.ts` (mesmo parser das
outras redes). Produtos sem tamanho identificado ficam sem preço unitário.

## Validação ao vivo

- Token OAuth, `markets` e `items/search` responderam 200 para as 8 brands.
- Busca por `arroz` retornou 17 a 25 itens por loja na primeira página; lojas
  como Fortali retornaram opções de 5 kg.
- **Cesta básica (22/12/2026, após regra de embalagem equivalente):** as 8
  redes Mercadapp completaram 12/12 itens na validação ao vivo, com 1 página
  por termo principal. Os catálogos de algumas marcas não têm arroz/açúcar 5 kg
  nem todos os tamanhos, então a cesta usa o preço por kg/L/un (ex.: 5 × 1 kg
  de arroz, 2 × 250 g de café, 0,4 × 500 g de manteiga, 0,6 × 20 un de ovos) e
  explicita a embalagem escolhida em `packagesLabel`. Termos alternativos só
  são consultados quando o termo principal não casa.
- **Paginação e matching:** `pages=1` foi suficiente para as 8 redes
  Mercadapp; a busca padrão retorna ~24 mixes por página. O ganho de cobertura
  veio da regra de quantidade por preço unitário, do parse de ovos
  (`dúzia`/`dz`/`COM 20`/`C10`) e de pão vendido por `KG`, não de mais páginas.

## Status e riscos

- **Validado ao vivo:** token + lista de lojas + busca em todas as marcas.
- **Egress:** o `client_id` pode rotacionar quando a plataforma atualiza o
  bundle; se o login falhar, reextraia o valor público atual e atualize o
  segredo `MERCADAPP_CLIENT_ID`.
- **Sortimento:** o catálogo online varia por loja/marca e pode não ter a
  embalagem exata da cesta (ex.: açúcar 5 kg); a regra aceita equivalentes pelo
  preço por unidade-base e expõe a embalagem escolhida. Itens ausentes não
  entram como zero.
- **Compliance:** uso anônimo, somente leitura, sem login de cliente, cookie ou
  token de usuário. Token OAuth fica só em memória. Revisar ToS antes de uso
  público; se houver bloqueio consistente, desligar a fonte em vez de contornar.
