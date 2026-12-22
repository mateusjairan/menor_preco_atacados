# Changelog

## Não lançado

- **Separa a busca ao vivo da cesta no snapshot:** `/api/search` volta a
  consultar os catálogos das redes selecionadas para **qualquer termo**
  (`buildSearchResponse`/agregador/adapters), com cache de busca, single-flight,
  rate limit e erro isolado por fonte, sem consultar nem bloquear por termos do
  snapshot (`source: "live"`, `capturedAt: null`, `snapshotRunId: null`).
  `/api/basket` e `/cesta` continuam **100% snapshot do D1** (sem catálogos
  externos por request). Remove `SEARCH_LIVE_FALLBACK` de config/wrangler/
  `.dev.vars.example` e a mensagem "Termo não está na captura diária" da API/UI.
- Remove o **R Center Supermercados** do pool ativo por decisão do dono, pois
  a rede usa proteção anti-bot/challenge Cloudflare difícil de contornar (fora
  do escopo de compliance). O pool ativo fica com **12 redes implementadas**
  (Atacadão, 8 Mercadapp, Pinheiro, Diniz e Grupo Mateus) + 7 Tier C, e
  `/api/chains` deixa de listar `rcenter`. `filterSnapshotChains` passa a
  considerar apenas redes existentes e `implemented` na configuração atual,
  então snapshots antigos no D1 com `rcenter` deixam de expor a rede sem
  limpeza do banco. O adapter Instabuy/IBEcom permanece como plataforma
  suportada, sem rede ativa.
- Migra a cesta e a busca para **snapshot agendado em Cloudflare D1**:
  `migrations/0001_snapshot_pipeline.sql` (execuções, snapshot por rede,
  produtos, histórico de preços e termos), Cron `*/10 6-8 * * *` (madrugada em
  Fortaleza), pipeline `src/capture.ts` com lote de 1 rede/tick (máx 2),
  12 itens da cesta + 5 termos monitorados, orçamento de subrequests, retries
  exponenciais com jitter, upsert incremental/histórico, retenção 45 dias e
  publicação só ao completar. `/api/basket` lê somente o snapshot (sem
  adapters/upstream) com `source`, `capturedAt` e `snapshotRunId`, retornando
  `503 snapshot_unavailable` sem snapshot/DB; novo `GET /api/snapshot`; `/cesta`
  volta a fazer uma única chamada rápida (sem lotes no cliente) e exibe a data
  da captura. (A busca `/api/search` foi mantida ao vivo, ver item acima.)
- Adiciona `npm run seed:snapshot` (`scripts/seed-snapshot.mjs`): pipeline
  inicial local que cria um snapshot publicado de demonstração para as 12 redes
  no D1 local (`.wrangler/state`), com produtos, termos, histórico e snapshot
  JSON, sem chamadas externas e sem tocar em bancos remotos.
- Correções de QA do pipeline/snapshot: orçamento **real** de 42 subrequests
  por tick (HTTP com retries/auth/token/login/loja + D1, reserva 10 para D1;
  margem de 8 sob os 50 do Worker Free; Paid documentado em 10.000, não 1000),
  limite de 6 produtos por termo, recuperação de redes `running` stale
  (`CAPTURE_STALE_MINUTES=30`), erro isolado por termo/item com retry apenas do
  que falhou (inclusive termos extras; erro extra não invalida cesta completa),
  gravação em batch único atômico, produto inalterado atualiza
  `collected_at`/`last_seen_at` sem histórico, `markChainError` preserva
  snapshot parcial/erro, execução toda em erro vira `failed` sem sobrescrever o
  snapshot anterior, re-seed de execução sem linhas, cache de busca devolve
  `term` atual, cache curto de `/api/basket`
  (até 30s; 2 consultas D1 no miss, 0 no HIT), timeout de `/cesta` reduzido para
  15s, staging em D1 separado (`radar-preco-ce-staging-db`) com cron desligado,
  docs corrigidas (incluindo CPU Free de 10 ms e recomendação de Workers Paid
  para captura completa).
- Corrige o escopo cearense: remove **Atacadão Treichel** (Pelotas/RS) e
  **Villefort** (MG/GO) do pool, dos testes, docs e da captura/snapshot; ficam
  documentados como fora do CE junto com GBarbosa/Mercantil/Hiperideal/
  Nordestão. Pool ativo: 12 redes (Atacadão, 8 Mercadapp, Pinheiro, Diniz e
  Grupo Mateus) + 7 Tier C.
- Hardening da cesta após QA: deadline próprio `BASKET_TIMEOUT=25s` por rede,
  páginas fixas em 1, fallback limitado a 2 termos extras, documentação do
  custo de ~180–250 subrequests por invocação (Free 50 vs Paid 10.000), cidade
  validada/normalizada (máx. 80 caracteres; cache key com `normalizeName`),
  rejeição de slugs desconhecidos/fora do escopo em `chains`, single-flight do
  OAuth Mercadapp entre as 8 marcas, Origin/Referer derivado do `baseUrl` por
  rede (com `MERCADAPP_ORIGIN` apenas como override), parser de ovos com
  múltiplos de dúzia/dz e `Ovos 12`, hints de chaves ausentes em `/cesta` e
  docs operacionais/deploy atualizados.
- Amplia a cesta básica para embalagens equivalentes pelo preço por
  unidade-base (ex.: 5 × 1 kg para arroz 5 kg, 2 × 250 g para café 500 g,
  0,4 × 500 g para manteiga 200 g), com `packagesLabel`, `packagePrice`,
  `quantity`, `unitPrice`, `equivalent` e `quantityRule` no payload/UI; trata
  ovos `dúzia`/`dz` e contagens `COM 20`/`C10`, pão vendido por `KG`, termos
  alternativos quando o termo principal não casa e refina exclusões de
  produtos não-alvo (cápsulas, margarina, sabonete, sopa etc.). Na validação ao
  vivo, as redes cearenses do catálogo completaram 12/12 (8 Mercadapp e Mateus).
- Adiciona `Origin`/`Referer` da vitrine no adapter Instabuy e documenta que o
  403 do R Center é challenge/bloqueio intermitente do Cloudflare por egress,
  não erro de storeId.
- Corrige o São Luiz: o slug `saoluiz` passa a representar a rede cearense
  (Mercadinhos São Luiz, Mercadapp/Merconnect brand 221, loja Miguel Dias 386),
  removendo a configuração anterior que apontava para uma loja de Brasília/DF.
- Adiciona o adapter Mercadapp/Merconnect e inclui Super Lagoa, Carnaúba,
  Araripe, Moranguinho, Super MiniBox, Armazém Fortali e Super Cumbuco, além do
  R Center Supermercados no adapter Instabuy existente.
- Inclui Carrefour, GPA/Pão de Açúcar, Sam's Club, Cometa, Frangolândia e
  Centerbox como Tier C com motivo documentado (junto com Assaí).
- Adiciona a feature de cesta básica: `shared/basket.ts`, `src/basket.ts`,
  `GET /api/basket` e página `/cesta`, com ranking só de cestas completas,
  cobertura parcial fora do ranking e economia em R$/%.

- Limita `run_worker_first` a `/api` e `/api/*` e adiciona `web/public/_headers`
  com CSP, HSTS, COOP/CORP, Permissions Policy e cache imutável para assets;
  HTML/CSS/JS deixam de consumir requests e logs do Worker.
- Adiciona página de introdução em `/`, move o comparador para `/comparar` e
  rola automaticamente até o menor preço depois de cada busca, com foco na
  região de resultados e respeito a `prefers-reduced-motion`.
- Redesenha a interface com paleta neutra: remove gradientes, glassmorphism,
  sombras coloridas e animações decorativas; reorganiza cabeçalho, métricas e
  tabela, troca emojis por rótulos e reescreve a copy técnica exibida ao usuário.
- Adiciona rate limit de entrada com binding nativo `RATE_LIMITER` e fallback
  em memória; `/api/search` consome 5 unidades e as demais rotas 1.
- Adiciona `UPSTREAM_RATE_LIMITER` para limitar chamadas por rede entre
  isolates na mesma localização.
- Coalesce buscas idênticas concorrentes com single-flight e aborta requests
  upstream quando o timeout global vence.
- Endurece headers de segurança com CSP sem `unsafe-inline`, HSTS, COOP/CORP e
  Permissions Policy.
- Valida URLs de catálogo (`http`/`https`) e neutraliza injeção de fórmula no
  CSV exportado.
- Adiciona ETag/`If-None-Match`, `X-Request-Id` e logs JSON estruturados.
- Limita variáveis numéricas de ambiente a faixas seguras.
- Adiciona Biome, thresholds de cobertura e smoke test real do Worker.
- Adiciona ambiente staging, workflow dedicado e Actions fixadas por SHA.
- Faz o workflow de deploy rodar lint, typecheck, testes, build e smoke antes
  de publicar e aplica permissões mínimas nos workflows.

## v2.4.0 — 2026-12-05

- Troca a paleta roxa por **tons de azul** no CSS, favicon e `theme-color`.
- Remove o selo “Cloudflare Workers · Hono + React + Vite” do cabeçalho.
- Atualiza a captura de tela do README para o novo tema.
- Cacheia a sessão do VipCommerce e a loja do Mateus entre buscas para reduzir
  o tempo a partir da segunda consulta.
- Erros de fonte ficam no cache por no máximo 60 segundos; respostas do cache
  são sinalizadas no painel com os tempos da coleta original.
- Mantém 177 testes offline, typecheck e build verdes.

## v2.3.0 — 2026-12-05

- Troca o **Cometa** pelo **São Luiz**, rede mais popular de Fortaleza/Ceará e
  líder de faturamento no estado (a integração inicial foi corrigida no bloco
  “Não lançado” para a loja cearense no Mercadapp/Merconnect).
- Atualiza testes, README e documentação (`docs/api/saoluiz.md`).

## v2.2.0 — 2026-12-05

- Substitui o **GBarbosa** (que saiu do Ceará) pelo **Cometa Supermercados**,
  via adapter Instabuy/IBEcom (`supermercadocometa.instabuy.com.br`).
- Documenta o fluxo Instabuy em `docs/api/cometa.md`; a API pode responder
  403/429 em determinados egressos e fica isolada por fonte.
- Atualiza o design para um visual mais moderno, centraliza o cabeçalho e
  remove o card/pílula que envolvia a assinatura da stack.
- Adiciona filtros por coluna e ordenação na tabela de resultados, no estilo
  Excel, com contador de linhas e exportação CSV apenas das linhas filtradas.
- Atualiza testes e documentação para o novo escopo de redes.

## v2.1.0 — 2026-12-05

- Foca o projeto no **Ceará**: mantém redes com operação no estado e remove
  Mercantil Atacado, Hiperideal e Nordestão do pool de busca.
- Habilita a **Diniz** via VipCommerce (`dinizsupermercados.com.br`,
  organização `94`), validada ao vivo com a mesma chave pública da plataforma.
- Renomeia aplicação, Worker, UI e documentação para **Radar de Preço CE**.
- Muda a praça padrão do Grupo Mateus para Fortaleza/CE (`2304400`).
- Atualiza testes, README, registro de APIs e workflow de deploy.
- O painel passa a listar as redes implementadas da época: GBarbosa, Atacadão,
  Pinheiro, Diniz e Grupo Mateus.

## v2.0.0 — 2026-12-05

- Migra a aplicação de Python/Streamlit para **fullstack JavaScript**:
  Hono no Cloudflare Workers, React + Vite e Static Assets no mesmo deploy.
- Preserva **todas as redes existentes** — incluindo Atacadão e Assaí — conforme
  decisão de produto. Nenhuma fonte foi removida.
- Porta para TypeScript o parsing de unidades, matching por EAN + fuzzy,
  backfill, ranking, insights e exportação CSV.
- Troca `curl_cffi`/impersonation por `fetch` nativo com timeout, retry, rate
  limit e cache de 5 minutos (Cache API + memória por isolate).
- Adiciona API (`/api/health`, `/api/chains`, `/api/search`) e SPA responsiva
  com KPIs, produto de referência, leitura de mercado, tabela e fontes.
- Adiciona `wrangler.jsonc`, `.dev.vars.example`, workflows de CI e deploy na
  Cloudflare e 157 testes offline com Vitest.
- Preserva a base Python em `legacy-python/` como referência histórica.

## v1.4.0 — 2026-11-20

- Adiciona Pinheiro (Bom Vizinho/CE) e Nordestão (RN/PB) como fontes regionais
  VipCommerce, elevando a busca a nove redes.
- Corrige o login VipCommerce para usar `organizacao.enderecoServidor`; o
  Nordestão autentica em `nordestaomaisvoce.com.br`, não no domínio da vitrine.
- Agrupa o seletor de redes em "Atacado" e "Regionais".
- Atualiza a interface para tema roxo moderno, com CSS mínimo e escopado apenas
  no cabeçalho, formulário e cartões de indicadores.
- Atualiza testes, README e documentação das APIs.

## v1.3.0 — 2026-11-09

- Exibe todas as redes implementadas no formulário: redes de atacado, Grupo
  Mateus e VipCommerce.
- Remove o toggle único de APIs reversas; cada fonte experimental tem seu
  próprio checkbox.
- Tier B passa a ser habilitado por padrão, com opção de desligar via
  `ENABLE_REVERSE_API=false`.

## v1.2.0 — 2026-11-09

- Implementa VipCommerce anônimo (Tier B experimental).
- Adiciona resolução de organização por domínio, login anônimo de loja, busca,
  paginação e parsing de preço/disponibilidade.
- Adiciona `VIPCOMMERCE_LOJA_KEY` via ambiente; nenhuma chave é versionada.
- Adiciona fixtures e testes offline do VipCommerce.

## v1.1.0 — 2026-11-09

- Adiciona Grupo Mateus (Mateus Mais) como fonte Tier B experimental, com
  resolução de loja por praça e busca anônima via Meilisearch.
- Adiciona `platform` ao `ChainConfig` e factory de adapters por plataforma.
- Documenta a limitação do Assaí: não há catálogo público de produtos; compra
  online somente via app/Rappi/Uber.
- Adiciona testes do adapter Mateus, fixtures e documentação de API.

## v1.0.0 — 2026-11-09

- Busca comparativa em cinco redes de atacado.
- Preço unitário por kg, litro e unidade, com suporte a multipacks e kits.
- Matching cross-chain por EAN e fallback fuzzy, sem cruzar tamanhos.
- Backfill de tamanho por EAN entre redes.
- Painel de leitura de mercado com cobertura, economia e qualidade dos dados.
- Exportação CSV compatível com Excel BR.
- Tier B desligado por padrão.
- 133 testes offline, lint e formatação no CI.
