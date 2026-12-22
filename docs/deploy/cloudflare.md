# Deploy e hardening na Cloudflare

Checklist operacional para publicar o Radar de Preço CE sem depender de
configuração implícita de dashboard.

## 0. Versionamento

Antes do primeiro deploy, a migração JavaScript precisa estar commitada. O
workflow usa `npm ci`, portanto `package-lock.json` também precisa estar no Git.
`dist/`, `node_modules/`, `.wrangler/`, `coverage/` e `.dev.vars` não entram no
commit.

## 1. Pré-requisitos

- Node.js 22 (`.nvmrc`) e `npm ci`.
- Conta Cloudflare com Workers habilitado.
- `wrangler login` local ou `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`
  no GitHub Actions.
- Token de API com escopo mínimo de **Workers Scripts: Edit** e leitura da
  conta. Não use token global.

## 2. Segredos

```bash
npx wrangler secret put VIPCOMMERCE_LOJA_KEY
npx wrangler secret put MERCADAPP_CLIENT_ID
```

- `MERCADAPP_CLIENT_ID` é o `client_id` público do bundle do SPA
  Mercadapp/Merconnect; sem ele as 8 redes Mercadapp ficam indisponíveis no
  seletor com o motivo exibido.
- `MERCADAPP_ORIGIN` é opcional: por padrão o adapter deriva
  `Origin`/`Referer` do `baseUrl` de cada marca (validado ao vivo). Use a
  variável apenas se precisar forçar um origin único.
- `CONTACT_EMAIL` continua em `wrangler.jsonc` e deve ser trocado antes de
  publicar. Nunca versione `.dev.vars`, tokens ou cookies.

## 3. Ambientes

| Ambiente | Comando | Worker |
|---|---|---|
| Produção | `npm run deploy` | `radar-preco-ce` |
| Staging | `npm run deploy:staging` | `radar-preco-ce-staging` |

Os workflows usam os GitHub Environments `production` e `staging`; configure
required reviewers/proteção de branch neles para evitar deploy acidental.

Os ambientes usam namespaces de rate limit diferentes. Se criar outro Worker
na mesma conta, troque `namespace_id` em `wrangler.jsonc` para não compartilhar
contadores.

## 4. Rate limiting em duas camadas

1. **Worker** — binding `RATE_LIMITER`, 60 unidades/min por cliente e
   localização. `/api/search` consome 5, `/api/basket` consome 10 e as rotas
   baratas consomem 1.
2. **Edge/WAF** — crie regras de rate limiting no dashboard para as rotas que
   disparam catálogos:
   - `/api/search`: chave IP do cliente, limite 30 req/min, block por 60s;
     escopo `URI Path equals /api/search`.
   - `/api/basket`: chave IP do cliente, limite 10 req/min, block por 60s;
     escopo `URI Path equals /api/basket` (cada request dispara 12 buscas por
     rede; mesmo com cache de 5 min o limite protege o orçamento de
     subrequests).

A regra de WAF não substitui o binding: ela protege antes do Worker acordar e
reduz custo; o binding protege a lógica e os catálogos.

O binding `UPSTREAM_RATE_LIMITER` também limita a saída por rede/catálogo
(20 chamadas/10 s por localização), reduzindo a chance de abuso entre isolates.
Ele é aproximado por colo; para um limite estrito global seria necessário um
Durable Object por rede.

### 4.1 Orçamento de subrequests e timeout de `/api/basket`

- A cesta faz **12 buscas primárias por rede** (1 página por termo), mais
  token/login OAuth ou VipCommerce e até 2 termos alternativos por item que
  não casou. Com as **15 redes implementadas** e as duas chaves configuradas,
  uma invocação pode gerar **~180–250 subrequests**.
- Limites da Cloudflare por invocação: **Workers Free = 50 subrequests**;
  **Workers Paid = 1000 subrequests**. Uma chamada direta a `/api/basket` com
  todas as redes (ou sem `chains` com muitas redes disponíveis) não cabe no
  Free: use **Workers Paid** (US$ 5/mês) para chamadas diretas amplas, ou
  passe `chains` com até 3 redes por chamada (cada lote de 3 redes gera
  ~36–40 subrequests, sob o limite Free de 50).
- **A página `/cesta` já faz esse agrupamento automaticamente**
  (`web/client.ts`): busca as redes disponíveis (filtradas por cidade) em
  lotes de até 3 por invocação, em paralelo, e mescla no cliente `ranking`,
  `partial`, `best` e `savingsVsNext`/`savingsVsWorst` como uma resposta única.
  9 redes = 3 lotes = 30 unidades do rate limit; 15 redes = 5 lotes = 50
  unidades, dentro da cota de 60/min por cliente (cada request de
  `/api/basket` custa 10). Cada lote é cacheado separadamente por 5 min.
- O timeout por rede da cesta é `BASKET_TIMEOUT` (padrão **25s**, acima do
  timeout global de busca de 20s), para não cortar redes boas durante
  fallback. O front aguarda até 90s. As páginas da cesta são fixas em 1.
- Cache de resposta por 5 minutos (respostas com rede parcial/erro por até
  60s) e single-flight evitam repetir a coleta em acessos concorrentes.
- OAuth Mercadapp usa single-flight por `client_id`: as 8 marcas em paralelo
  no cold start fazem um único `POST /oauth/token`.
- A flag `mercappKeyConfigured` (alias de `mercappClientIdConfigured`) é
  exposta em `/api/chains` para a UI exibir o hint quando
  `MERCADAPP_CLIENT_ID` não estiver configurado.

## 5. TLS, HSTS e cache

- Ative **Always Use HTTPS** e **Automatic HTTPS Rewrites**.
- TLS mínimo 1.2; 1.3 quando possível.
- O Worker envia HSTS, CSP, COOP/CORP, `X-Content-Type-Options` e
  `Permissions-Policy` para a API.
- `run_worker_first` cobre apenas `/api` e `/api/*`: HTML/CSS/JS e o fallback da
  SPA são servidos diretamente pelos assets e não invocam o Worker.
- `web/public/_headers` define os mesmos headers de segurança para os assets e
  aplica `Cache-Control: public, max-age=31536000, immutable` em `/assets/*`.
  Mantenha esse arquivo em sincronia com `src/app.ts`.
- `_headers` não se aplica a respostas geradas pelo Worker; por isso a API
  continua aplicando os headers no código.
- Assets com hash do Vite podem ficar com cache longo; `/api/*` deve respeitar o
  `Cache-Control` emitido pelo Worker. Não cacheie `429` nem erros 5xx no edge.
- Se usar domínio próprio, valide que o HSTS `includeSubDomains` não afeta
  subdomínios legados que ainda usam HTTP.

## 6. Observabilidade e alertas

- Workers Logs/observability já estão habilitados no `wrangler.jsonc`.
- Alertas recomendados:
  - taxa de 5xx acima de 1% em 5 min;
  - picos de 429;
  - falhas por fonte (`chain_search`/`basket_chain_search` com `status != ok`);
  - latência p95 da busca acima de 20 s e da cesta acima de 25 s;
  - erros de subrequest (`Too many subrequests`) no Worker Paid/Free.
- Os logs são JSON (`src/logger.ts`) e incluem `X-Request-Id`/`cf-ray`.

## 7. Smoke test após deploy

```bash
curl -i https://SEU_DOMINIO/api/health
curl -i https://SEU_DOMINIO/api/chains
curl -i "https://SEU_DOMINIO/api/search?q=leite&chains=atacadao,saoluiz&reverse=1"
curl -i "https://SEU_DOMINIO/api/basket?chains=atacadao,treichel&city=Fortaleza"
curl -I https://SEU_DOMINIO/
curl -I https://SEU_DOMINIO/comparar
curl -I https://SEU_DOMINIO/cesta
```

Verifique:

- status `200` e JSON válido nas rotas de API;
- headers CSP/HSTS/`X-Request-Id` na API;
- CSP/HSTS também no HTML e nos assets, via `_headers`;
- `/assets/*` com `Cache-Control` longo e `immutable`;
- `/api` sem rota retorna `404` JSON, não o HTML da SPA;
- `X-Radar-Cache: HIT` na segunda busca;
- `ETag` e `304` com `If-None-Match`;
- `429` + `Retry-After` após exceder a cota;
- `/api/basket` com `200` e `X-Radar-Cache: HIT` na repetição; conferir nos
  logs se não há erro de limite de subrequests. No Free, a página `/cesta`
  deve carregar normalmente por fazer lotes de até 3 redes; chamadas diretas
  com `chains` maior exigem Workers Paid. Teste também com
  `?chains=saoluiz,mateus,treichel&city=Fortaleza` e verifique o merge no
  navegador (ranking/economia globais).

## 8. Rollback

```bash
npx wrangler deployments list
npx wrangler rollback
```

Como o Worker também serve os assets, o rollback volta o bundle e a SPA juntos.
Mantenha os secrets `VIPCOMMERCE_LOJA_KEY` e `MERCADAPP_CLIENT_ID` configurados;
eles não são versionados. Se uma fonte Tier B quebrar, desligue-a globalmente
com `ENABLE_REVERSE_API=false` ou remova as redes problemáticas do campo
`chains` da cesta.
