# Radar de Preço CE

Comparador de preços de supermercado focado no **Ceará**, fullstack JavaScript e
pronto para a **Cloudflare**. Digite um produto e veja onde está mais barato,
com comparação justa pelo **conteúdo total da embalagem** — inclusive quando ela
é um multipack.

![Página inicial do Radar de Preço CE](docs/screenshot.png)

## Stack

- **Backend:** Hono no Cloudflare Workers (API + orquestração das fontes).
- **Frontend:** React + Vite, servido por Cloudflare Workers Static Assets.
- **Runtime:** `fetch` nativo da Cloudflare, cache de 5 min e rate limit por rede.
- **Testes:** Vitest, 100% offline.

A versão Python/Streamlit foi preservada em [`legacy-python/`](legacy-python/)
apenas como referência histórica. A aplicação ativa é a JavaScript.

## Escopo: Ceará

O projeto mantém redes **com operação no Ceará** (15 implementadas):

- **Atacado:** Atacadão e Atacadão Treichel (VTEX).
- **Mercadapp/Merconnect:** São Luiz (Fortaleza), Super Lagoa (Fortaleza),
  Carnaúba (Fortaleza), Araripe (Fortaleza), Moranguinho (Horizonte),
  Super MiniBox (Aracati), Armazém Fortali (Fortaleza) e Super Cumbuco
  (Caucaia).
- **Instabuy:** R Center Supermercados (loja de referência Messejana,
  Fortaleza).
- **VipCommerce:** Pinheiro (Bom Vizinho), Diniz e Villefort.
- **Mateus Mais:** Grupo Mateus.

Ficaram fora do pool (Tier C, `implemented: false`, `access: "unsupported"`):

- **Assaí:** sem catálogo público de produtos; compra online via app/parceiros.
- **Carrefour:** API de catálogo responde 403/503.
- **GPA / Pão de Açúcar:** API privada (Next.js) com preço por CEP.
- **Sam's Club:** catálogo online exige login de sócio/CEP e API privada.
- **Cometa:** delivery em Flutter/Firebase com backend custom sem API pública.
- **Frangolândia:** só divulga encartes/ofertas.
- **Centerbox:** app Instabuy sem storeId público resolvido e egress local
  bloqueia `instabuy.app.br`.

**Fora do escopo:** **GBarbosa** fechou as lojas do CE em outubro/2026 e não é
incluído; **Mercantil Atacado** e **Hiperideal** operam na Bahia; **Nordestão**
opera no Rio Grande do Norte e Paraíba; **Extra** é Next.js/Casas Bahia.

## O que o painel entrega

- Busca em duas redes de atacado e treze fontes regionais com operação no CE.
- **Cesta básica** em `/cesta` (API `GET /api/basket`): 12 itens na
  quantidade-alvo pelo preço por unidade-base, aceitando embalagens
  equivalentes (ex.: 5 × 1 kg para arroz 5 kg; 0,6 × 20 un para 12 ovos; pão
  vendido por kg), com a embalagem escolhida explícita no payload/UI, ranking
  somente de redes com 100% dos itens, cobertura parcial fora do ranking com
  aviso explícito, melhor rede e economia em R$/%. Em 22/12/2026 a validação ao
  vivo colocou 10 redes no ranking (8 Mercadapp + Mateus + Treichel).
- Ranking justo pelo conteúdo da embalagem, não pelo preço de etiqueta.
- Normalização de multipacks: `6x350ml`, `pack c/ 6`, `leve 12 pague 11`,
  `2x2L` e kits do tipo `2L + 2L`.
- Matching cross-chain por EAN exato e fallback fuzzy, sem cruzar tamanhos.
- Backfill de tamanho por EAN quando uma rede omite a quantidade.
- Leitura de mercado determinística: cobertura, economia do mesmo produto,
  itens comparáveis e qualidade dos dados.
- Filtros por coluna e ordenação na tabela, no estilo Excel.
- Exportação CSV compatível com Excel BR, respeitando os filtros ativos.

## Status das fontes

| Tier | Redes | Situação |
|---|---|---|
| A — API pública VTEX | Atacadão, Atacadão Treichel | Homologado |
| B — API reversa | Mercadapp/Merconnect (São Luiz, Super Lagoa, Carnaúba, Araripe, Moranguinho, Super MiniBox, Armazém Fortali, Super Cumbuco); R Center (Instabuy); Pinheiro, Diniz e Villefort (VipCommerce); Grupo Mateus (Mateus Mais) | Experimental, habilitado por padrão |
| C — fora do escopo | Assaí, Carrefour, GPA/Pão de Açúcar, Sam's Club, Cometa, Frangolândia e Centerbox | Sem catálogo público viável; motivo em `/api/chains` e no seletor |

As fontes Tier B podem ser desligadas com `ENABLE_REVERSE_API=false`. As fontes
Mercadapp exigem `MERCADAPP_CLIENT_ID` e as VipCommerce exigem
`VIPCOMMERCE_LOJA_KEY` (valores públicos obtidos no bundle das plataformas, não
versionados); sem a chave, aparecem desabilitadas no seletor com motivo.

## Como rodar

Pré-requisitos: Node.js 20.19+ e npm.

```bash
npm install
npm run dev
```

O comando sobe dois processos:

- API Hono no Worker local: `http://127.0.0.1:8787`
- SPA com Vite: `http://localhost:5173` (proxy de `/api` para o Worker)

Para rodar separadamente:

```bash
npm run dev:api
npm run dev:web
```

## Configuração local

Copie `.dev.vars.example` para `.dev.vars` e ajuste o que precisar:

```bash
cp .dev.vars.example .dev.vars
```

`VIPCOMMERCE_LOJA_KEY` é uma chave pública de loja obtida no bundle do site da
plataforma (`lojaAuthJWT` no objeto de ambiente), mas **não é versionada**. A
mesma chave atende Pinheiro, Diniz e Villefort e pode rotacionar quando a
plataforma atualiza o bundle.

`MERCADAPP_CLIENT_ID` é o `client_id` público do bundle do SPA da plataforma
Mercadapp/Merconnect (veja [`docs/api/mercadapp.md`](docs/api/mercadapp.md)).
Também **não é versionado** e pode rotacionar. Por padrão o adapter deriva
`Origin`/`Referer` do `baseUrl` de cada rede (validado ao vivo nas 8 marcas);
`MERCADAPP_ORIGIN` é apenas um override opcional. O token OAuth obtido é
anônimo, fica só em memória e tem single-flight: no cold start as 8 marcas
compartilham um único `POST /oauth/token`.

Para as fontes funcionarem em produção, cadastre as chaves como secrets:

```bash
npx wrangler secret put VIPCOMMERCE_LOJA_KEY
npx wrangler secret put MERCADAPP_CLIENT_ID
```

> **Requisito operacional de `/api/basket`:** cada rede dispara 12 buscas na
> cesta. Com as 15 redes implementadas e as duas chaves configuradas, uma
> invocação única com todas as redes gera **~180–250 subrequests** (12 por
> rede + token/login + termos alternativos limitados). O plano **Cloudflare
> Workers Free limita a 50 subrequests por invocação**; o **Paid permite 1000**.
> Por isso a página `/cesta` consulta em **lotes de até 3 redes por invocação**
> (~36–40 subrequests por lote, dentro do Free) e mescla as respostas no
> cliente; 9 redes = 3 lotes (30 unidades de rate limit) e 15 redes = 5 lotes
> (50 unidades, dentro da cota de 60/min). Chamadas diretas a `/api/basket` com
> muitas redes (ou sem `chains` e várias redes disponíveis) exigem Workers Paid;
> no Free, passe `chains` com até 3 redes por chamada.

| Variável | Padrão | Função |
|---|---|---|
| `ENABLE_REVERSE_API` | `true` | Liga os adapters Tier B (Mercadapp, Instabuy, Mateus e VipCommerce) |
| `RATE_LIMIT_ENABLED` | `true` | Liga o rate limit de entrada por cliente |
| `HTTP_TIMEOUT` | `10` | Timeout por request, em segundos |
| `BASKET_TIMEOUT` | `25` | Deadline por rede na cesta, em segundos (maior que o global de 20s) |
| `MAX_PAGES` | `2` | Páginas por rede (50 itens VTEX, 20 no VipCommerce) |
| `CACHE_TTL` | `300` | TTL do cache de busca, em segundos |
| `CONTACT_EMAIL` | `contato@seudominio.com.br` | Contato no `User-Agent` |
| `MATEUS_CITY_CODE` | `2304400` | Cidade usada para resolver a loja Mateus (Fortaleza/CE) |
| `MATEUS_LATITUDE` | `-3.7319` | Latitude da praça Mateus |
| `MATEUS_LONGITUDE` | `-38.5267` | Longitude da praça Mateus |
| `MATEUS_MARKET_ID` | vazio | Força uma loja específica do Mateus |
| `VIPCOMMERCE_LOJA_KEY` | vazio | Chave pública de loja do VipCommerce |
| `MERCADAPP_CLIENT_ID` | vazio | `client_id` público do Mercadapp/Merconnect |
| `MERCADAPP_ORIGIN` | vazio | Override opcional de `Origin`/`Referer`; padrão derivado do `baseUrl` da rede |

## Deploy na Cloudflare

1. Autentique o Wrangler:

   ```bash
   npx wrangler login
   ```

2. Cadastre os secrets das fontes que for usar:

   ```bash
   npx wrangler secret put VIPCOMMERCE_LOJA_KEY
   npx wrangler secret put MERCADAPP_CLIENT_ID
   ```

   Para expor `/api/basket` com a cesta completa em produção, use o plano
   **Workers Paid** (limite de 1000 subrequests/invocação) ou restrinja as
   redes consultadas via `chains`. Veja
   [`docs/deploy/cloudflare.md`](docs/deploy/cloudflare.md).

3. Faça o build e publique:

   ```bash
   npm run deploy
   ```

O `wrangler.jsonc` já configura:

- Worker `radar-preco-ce` em `src/index.ts`;
- assets estáticos em `dist/`;
- fallback de SPA para rotas do cliente;
- binding `RATE_LIMITER` (60 unidades por minuto por cliente/localização);
- variáveis públicas em `vars`.

O rate limit usa o binding nativo da Cloudflare. Se ele não existir (dev,
testes ou preview sem configuração), o Worker cai para uma janela fixa em
memória por isolate, suficiente para desenvolvimento mas não compartilhada
entre isolates.

O deploy também pode ser automatizado pelo workflow
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). Configure os
secrets `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` no GitHub.

Para staging, use `npm run deploy:staging` ou o workflow
[`.github/workflows/deploy-staging.yml`](.github/workflows/deploy-staging.yml).
O checklist completo de WAF, TLS, alertas, smoke test e rollback está em
[`docs/deploy/cloudflare.md`](docs/deploy/cloudflare.md).

### Observação sobre a rede da Cloudflare

A versão Python usava `curl_cffi` com `impersonate` para compatibilidade TLS. No
Workers usamos `fetch` nativo, sem impersonation. Alguns catálogos podem
bloquear o egress compartilhado da Cloudflare; nesse caso, a rede aparece com
erro no painel e as demais continuam funcionando. Não há contorno de captcha,
challenge JS ou login.

## API

| Rota | Descrição |
|---|---|
| `GET /api/health` | Status do Worker |
| `GET /api/chains` | Redes, disponibilidade e flags de configuração |
| `GET /api/search?q=leite&chains=atacadao,saoluiz,mateus&reverse=1&pages=2` | Busca agregada |
| `GET /api/basket?chains=atacadao,treichel&city=Fortaleza` | Cesta básica de 12 itens por rede |

`GET /api/search` devolve o payload já normalizado: resultados por rede,
produtos, ranking, resumo de mercado, insights, linhas da tabela e fontes.
Quando a cota de entrada é excedida, a API responde `429` com o erro
`rate_limited` e o header `Retry-After`. As respostas de busca incluem `ETag` e
aceitam `If-None-Match` (retorno `304` sem corpo quando o payload não mudou).

`GET /api/basket` aceita `chains` (opcional; padrão todas as redes implementadas
e disponíveis; qualquer slug desconhecido ou fora do escopo retorna `400
no_chains`) e `city` (opcional, máximo 80 caracteres, normalizada para a grafia
canônica das cidades atendidas — Fortaleza, Caucaia, Horizonte e Aracati;
cidade inválida retorna `400 invalid_city`). A cesta mantém **1 página por
termo** (12 buscas primárias/rede) e no máximo 2 termos alternativos por item
quando o principal não casa. Devolve `quantityRule`, `composition`, `ranking`
(somente redes com 12/12 itens, do menor para o maior total), `partial`
(cobertura parcial ou erro, com `total: null` e itens faltantes), `best`,
`savingsVsNext`, `savingsVsWorst`, `partialOnly` e `message`. Cada item
encontrado traz `price` (custo na quantidade-alvo), `packagePrice`,
`packageSize`/`packageUnit`, `packageLabel`, `quantity`, `packagesLabel` (ex.:
`5 × 1 kg` ou `0,4 × 500 g`), `unitPrice` e `equivalent`. Usa o mesmo
cache/single-flight/ETag da busca (chave de cache normalizada com
`normalizeName`), deadline próprio `BASKET_TIMEOUT=25s` por rede e consome 10
unidades do rate limit de entrada. **A rota continua compatível para chamadas
diretas com `chains` reduzido**; a SPA (`/cesta`, `web/client.ts`) é quem
divide as redes disponíveis em lotes de até 3 por chamada e mescla `ranking`,
`partial`, `best` e `savingsVsNext`/`savingsVsWorst` como se fosse uma resposta
única — agrupamento necessário para caber no limite de 50 subrequests do
Worker Free. Cada lote consome 10 unidades do rate limit; até 15 redes = 5
lotes = 50 unidades, abaixo de 60/min por cliente.

## Como funciona

```mermaid
flowchart LR
    U[Usuário] --> SPA[React + Vite]
    SPA --> API[Hono no Worker]
    API --> A[Aggregator]
    A --> AT[Atacadão]
    A --> T[Treichel]
    A -.-> M[Mercadapp: São Luiz e regionais]
    A -.-> RC[R Center Instabuy]
    A -.-> P[Pinheiro]
    A -.-> D[Diniz]
    A -.-> GM[Grupo Mateus]
    A -.-> V[Villefort]
    A --> R[Matching + Ranking]
    API --> B[Cesta básica]
    B --> R
    R --> API
```

1. **Coleta** — um adapter por plataforma, escolhido por
   `ChainConfig.platform` (VTEX, Mateus Mais, Instabuy, Mercadapp e
   VipCommerce), em paralelo com `Promise.all`. Uma falha vira
   `ChainResult.error` e não derruba a busca.
2. **Normalização** — `src/units.ts` extrai o conteúdo total do nome e calcula
   `preço / conteúdo` na unidade base. Pack sem quantidade explícita fica sem
   preço unitário em vez de chutar.
3. **Matching** — EAN exato primeiro; depois nome sem tamanho + mesmo
   tamanho/unidade com `fuzzball` (≥85 agrupa; 60–84 agrupa com aviso).
   Tamanhos diferentes nunca são agrupados.
4. **Backfill** — se uma rede não informou o tamanho, o mesmo EAN de outra rede
   preenche o dado.
5. **Ranking** — ordena por preço unitário; sem unidade vai para o fim. O painel
   destaca o menor geral, o menor por grupo e a economia do mesmo produto.
6. **UI** — a SPA só apresenta. Nenhum HTTP de catálogo é feito no navegador.
7. **Cesta básica** — `shared/basket.ts` define os 12 itens (arroz 5 kg, feijão
   1 kg, óleo de soja 900 ml, açúcar 5 kg, café 500 g, leite integral 1 L,
   macarrão 500 g, farinha 1 kg, ovos 12 un, pão 500 g, sal 1 kg e manteiga
   200 g). `src/basket.ts` busca cada termo por rede (sequencialmente no mesmo
   adapter para reaproveitar throttle/sessão), filtra por tokens de
   nome/exclusão e aceita qualquer embalagem do mesmo tipo/unidade, calculando
   o custo da quantidade-alvo pelo preço por unidade-base (`unitPrice ×
   targetSize`). Em empate, prefere a embalagem exata. O parser trata
   `dúzia`/`dz` como 12 un e produtos vendidos por `KG` como 1 kg; ovos com
   contagem `COM 20`/`C10` são reconhecidos no matching. Se o termo principal
   não casa, termos alternativos do item são consultados. A embalagem escolhida
   fica explícita em `packagesLabel`/`quantity`/`equivalent`. Só entra no
   ranking quem tem 12/12 itens; item ausente nunca vale zero e a rede vai para
   `partial`. Na UI, `/cesta` busca em lotes de até 3 redes por invocação e
   mescla ranking, parciais e economia no cliente (o endpoint direto continua
   aceitando `chains`; lotes são para caber no Worker Free).

## Estrutura

```text
src/index.ts                 entrada do Worker
src/app.ts                   rotas Hono e fallback da SPA
src/service.ts               payload de busca para a UI
src/config.ts                redes, flags, timeouts e disponibilidade
src/http.ts                  fetch + timeout + retry + rate limit upstream
src/rate-limit.ts            rate limit de entrada (binding + memória)
src/single-flight.ts         coalescência de buscas concorrentes
src/logger.ts                logs JSON para observabilidade
src/units.ts                 parse de tamanho e preço unitário
src/matching.ts              EAN + fuzzy + agrupamento
src/insights.ts              cobertura, comparação e insights
src/aggregator.ts            orquestração paralela + ranking
src/basket.ts                serviço da cesta básica + matching/ranking
src/cache.ts                 Cache API + memória por isolate
src/adapters/vtex.ts         Tier A
src/adapters/instabuy.ts     Tier B (R Center Supermercados)
src/adapters/mercadapp.ts    Tier B (São Luiz e regionais Mercadapp)
src/adapters/mateus.ts       Tier B (Mateus Mais)
src/adapters/vipcommerce.ts  Tier B (Pinheiro, Diniz e Villefort)
shared/types.ts              tipos compartilhados entre Worker e SPA
shared/basket.ts             composição da cesta básica (12 itens)
web/                         React + Vite
tests/                       testes offline (Vitest)
docs/api/                    registro de APIs descobertas
legacy-python/               versão Python/Streamlit preservada
```

## Desempenho

- As redes rodam em paralelo no Worker; o tempo total é o da rede mais lenta,
  não a soma de todas.
- Cada rede respeita **2 req/s** (intervalo de 500 ms) entre páginas e chamadas
  de autenticação. É uma escolha de compliance, não um gargalo acidental.
- O binding `UPSTREAM_RATE_LIMITER` reforça esse limite entre isolates na mesma
  localização (20 chamadas/10 s por rede). O throttle local continua cobrindo
  dev/testes sem binding.
- A API tem rate limit de entrada de **60 unidades por minuto por cliente**;
  `/api/search` consome 5 unidades, `/api/basket` consome 10 e as rotas baratas
  consomem 1. Acima do limite a resposta é `429` com `Retry-After`.
- VipCommerce faz domínio + login + busca. A sessão fica em cache por isolate
  por até 10 minutos, então buscas seguintes com outros termos são mais rápidas.
- Mercadapp faz um único token OAuth por isolate/client_id (válido por ~1h,
  single-flight no cold start entre as 8 marcas) e busca por loja; o token é
  anônimo e só fica em memória.
- Grupo Mateus faz lookup de loja + busca; a loja resolvida fica em cache.
- A mesma busca fica 5 minutos no cache. Respostas com erro ficam no máximo
  60 segundos, para não segurar um 403/422 antigo.
- A cesta dispara **12 buscas primárias por rede** (uma por item), sempre com
  **1 página por termo** (12 requests/rede) e cache/single-flight próprios no
  endpoint. Termos alternativos só entram quando o item não casa no termo
  principal (máximo 2 extras por item; ex.: `ovo` para ovos no VTEX do
  Atacadão). As redes rodam em paralelo, mas os itens de cada rede rodam em
  sequência no mesmo adapter para respeitar o throttle de 2 req/s. O deadline
  da cesta é **25s por rede** (`BASKET_TIMEOUT`), maior que o global de 20s,
  para não cortar redes que precisem de fallback.
- **Orçamento de subrequests da cesta:** cada rede consome ~12 subrequests
  (+ token/login e fallbacks limitados). Com as 15 redes implementadas e as
  duas chaves configuradas, uma invocação única com todas as redes pode gerar
  **~180–250 subrequests**; o limite do Workers **Free é 50
  subrequests/invocação** e o **Paid é 1000**. A página `/cesta` resolve isso
  carregando em paralelo **lotes de até 3 redes por invocação** (~36–40
  subrequests/lote) e mesclando as respostas no navegador; 3 lotes = 30
  unidades e 5 lotes = 50 unidades do rate limit de 60/min por cliente.
  Chamadas diretas a `/api/basket` com muitas redes continuam exigindo Workers
  Paid; no Free, use `chains` com até 3 redes por chamada. O cache de 5 min e
  o rate limit de entrada (10 unidades por request) ajudam a conter chamadas
  repetidas.
- `MAX_PAGES=1` acelera a coleta, mas reduz a profundidade por rede (a cesta
  já usa sempre 1 página por termo).

## Testes e qualidade

```bash
npm run lint          # Biome
npm test              # Vitest (offline)
npm run test:coverage # Vitest + thresholds de cobertura
npm run typecheck
npm run build
npm run test:smoke    # sobe wrangler dev e valida runtime/assets/headers
npm run check         # lint + typecheck + coverage + build + smoke
```

Os testes são 100% offline: usam fakes de cliente HTTP e fixtures inline. O CI
roda Node 22, Biome, typecheck, testes com cobertura, build e smoke test do
Worker. Os thresholds atuais são 75% statements, 65% branches, 70% functions e
80% lines.

## Limitações conhecidas

- Preço de catálogo público pode variar por loja/CEP.
- Não inclui preço de clube, assinatura ou fidelidade.
- A cobertura depende do catálogo público de cada rede.
- Itens sem tamanho identificado aparecem na tabela, mas ficam fora do ranking
  por unidade.
- Correspondências fuzzy são sinalizadas; confira o produto antes de comprar.
- Tier B é experimental e vem habilitado por padrão; pode ser desligado com
  `ENABLE_REVERSE_API=false`.
- Pinheiro, Diniz e Villefort dependem da chave pública de loja do VipCommerce,
  configurada por `VIPCOMMERCE_LOJA_KEY` e não versionada. Essa chave pode
  rotacionar quando a plataforma atualiza o bundle.
- As redes Mercadapp/Merconnect (São Luiz e regionais) dependem do
  `client_id` público configurado em `MERCADAPP_CLIENT_ID`, também não
  versionado e sujeito a rotação. O token OAuth é anônimo e fica em memória.
  Sortimento e preço variam por loja/marca; algumas lojas não têm todos os
  tamanhos da cesta no catálogo online.
- R Center usa Instabuy/IBEcom com o ObjectId público da loja no header
  `X-IB-Store-Id` e `Origin`/`Referer` da vitrine. O host
  `api.ibecom.com.br` está atrás do Cloudflare e pode devolver challenge/403
  (`cf-mitigated: challenge` ou página “Sorry, you have been blocked”) de forma
  intermitente conforme o egress; não é erro de storeId e a falha fica isolada.
- O egress da Cloudflare ou local pode ser bloqueado por alguma rede; a falha é
  isolada por fonte, inclusive na cesta.
- A cesta só ranqueia redes com 12/12 itens. Embalagens equivalentes do mesmo
  tipo/unidade são aceitas pelo preço por unidade-base (inclusive fracionárias,
  como 0,4 × 500 g para 200 g); tamanhos de unidade diferente (ex.: pó vs.
  líquido) não entram. Se nenhuma rede completar, a resposta marca `partialOnly`
  e lista as parciais por cobertura, sem total fechado.
- Tier C (Assaí, Carrefour, GPA/Pão de Açúcar, Sam's Club, Cometa,
  Frangolândia e Centerbox) não tem catálogo público viável de preços; ficam
  visíveis como fora do pool com o motivo documentado.

## Compliance

- Apenas endpoints públicos e uso anônimo.
- Cache de 5 minutos e rate limit de 2 req/s por rede.
- Rate limit de entrada por cliente para evitar que a API pública amplifique
  requests contra os catálogos.
- Nenhum token, cookie ou segredo no repositório.
- Nenhum dado pessoal é armazenado.
- Se uma rede bloquear de forma consistente, ela deve ser removida ou desligada
  em vez de contornada.
- São Luiz e regionais Mercadapp, R Center, Pinheiro, Diniz, Villefort e Grupo
  Mateus usam endpoints anônimos do próprio front-end, atrás de feature flag;
  não há login de cliente, token de usuário ou contorno de proteção.

## Roadmap

- [ ] Histórico de preços em D1/KV e alertas.
- [x] Comparação de cesta básica (`/cesta` e `GET /api/basket`).
- [ ] Páginas públicas por produto, com SEO.
- [ ] Expansão opcional para outras praças do Nordeste.
- [ ] Adapter do Assaí somente com API de parceiro/feed oficial.

## Licença

Código sob licença MIT. Consulte `LICENSE`.

Este projeto não é afiliado às redes citadas. Os preços e marcas pertencem aos
respectivos titulares; o catálogo público é usado apenas para comparação.
