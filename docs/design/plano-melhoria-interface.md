# Plano de melhoria de interface — Radar de Preço CE

**Status:** aplicado em 2026-12-11
**Escopo:** camada web (`web/`, `index.html`) e copy de interface
**Fora do escopo:** API, adapters, regras de ranking, dados e deploy
**Objetivo:** transformar a interface de uma landing page "SaaS genérica" em uma ferramenta de consulta sóbria, com paleta neutra e sem sinais de vibecoding.

---

## 1. Princípios que guiam a mudança

1. **Conteúdo acima de decoração.** A tela existe para buscar e comparar preço; nada deve competir com a tabela.
2. **Uma única cor de ação.** Grafite/carvão para botões, links e destaques. Cor saturada só quando tiver significado (sucesso, erro, aviso).
3. **Hierarquia por tipografia e espaço**, não por sombra, gradiente ou animação.
4. **Movimento discreto.** Nada "sobe" ao carregar; transições apenas em cor, borda e foco.
5. **Copy para quem compra**, não para quem desenvolveu. Detalhes de Worker, cache e variáveis de ambiente saem da primeira dobra.
6. **Consistência mecânica.** Escala de 4/8 px, raios fixos, uma família tipográfica, nenhum valor solto.

---

## 2. Diagnóstico: o que hoje parece vibecoding

| # | Sinal | Onde está | Por que parece gerado por IA | Ação |
|---|-------|-----------|------------------------------|------|
| 1 | H1 centralizado de 3,9 rem com "CE" em gradiente azul→ciano | `styles.css` L107–120, `App.tsx` L160–179 | Padrão de landing page gerada: título gigante + palavra colorida | H1 de 1,75 rem, alinhado à esquerda, sem gradiente |
| 2 | Fundo com dois `radial-gradient` + grade mascarada | `body`, `body::before` L38–60 | Efeito "aurora + grid" típico de template | Fundo liso `#FAFAF8`, remover `body::before` |
| 3 | Glassmorphism (`rgba(255,255,255,.86)` + `backdrop-filter: blur(16px)`) | `.card` L145–156 | Estética de dashboard fictício | Superfície branca opaca, borda 1 px, sem blur |
| 4 | Botão primário com gradiente azul e sombra colorida | `.btn--primary` L283–295 | Gradiente + glow é assinatura de UI gerada | Fundo grafite sólido, sem sombra colorida |
| 5 | Cards que sobem no hover (`translateY(-2px)`) e animação `rise` na entrada | `.kpi:hover`, `.card` L155–167 | Microinteração decorativa sem função | Remover `rise` e transform; manter só mudança de borda/fundo |
| 6 | Excesso de pílulas (`border-radius: 999px` em badge, pill, chip, sugestão, barra) | Vários pontos de `styles.css` | Cantos totalmente arredondados em tudo = cara de protótipo | Raios 4/6/10 px; `999px` só em status pontual, se necessário |
| 7 | Quatro famílias de cor (azul 50–900, ciano, verde, vermelho) | `:root` L1–28 e usos | Paleta "bonita" sem sistema semântico | Paleta neutra + 3 cores semânticas dessaturadas |
| 8 | Gradiente no preenchimento das barras | `.bar-row--best .bar-fill` L750–752 | Enfeite em gráfico que deveria ser preciso | Barras chapadas: cinza médio (demais) e grafite (melhor) |
| 9 | Emojis e glifos decorativos: `⚡`, `▸`, `▲▼↕` | `ResultsDashboard.tsx` L716, `.sources summary::before`, ícones de sort | Emoji como ícone é atalho típico de protótipo | Remover `⚡`; chevron via CSS/SVG; setas de sort discretas |
| 10 | Copy de infraestrutura na interface | "Cache de 5 min no Worker", "As fontes rodam em paralelo no Worker", "v2 fullstack JavaScript", `VIPCOMMERCE_LOJA_KEY` | O usuário final vê detalhes de implementação | Reescrever; detalhes técnicos só em "Fontes e qualidade dos dados" |
| 11 | Labels em caixa alta com `letter-spacing` em toda parte | `.kpi__label`, `.chain-group legend`, `.search-tools__title`, `th` | Recurso de template para "parecer design" | Caixa normal, 12–13 px, peso 600 |
| 12 | Sombras grandes e coloridas em cards | `--shadow`, `.card`, `.kpi` | Profundidade decorativa em vez de hierarquia | Borda 1 px + no máximo sombra de 1–2 px |
| 13 | Tema azul em favicon e `theme-color` | `web/index.html` L10–13 | Identidade improvisada | Grafite + off-white |
| 14 | Números e labels em azul | `.kpi__value`, `.price-cell`, `.reference__price strong` | Cor usada como decoração, não como informação | Tinta neutra; cor só em variação semântica |
| 15 | Rodapé com versão e stack | `App.tsx` L288 | Informação de desenvolvedor na vitrine | Remover versão/stack; manter apenas o aviso de dados |

---

## 3. Paleta neutra proposta

Base **warm neutral** (pedra/off-white + grafite). Evita o "azul SaaS" e dá ar editorial/de ferramenta. Alternativa fria: trocar os neutros por `zinc` mantendo os mesmos papéis.

### 3.1 Tokens de cor

| Token | Hex | Uso | Contraste mínimo |
|-------|-----|-----|------------------|
| `--color-bg` | `#FAFAF8` | Fundo da página | — |
| `--color-surface` | `#FFFFFF` | Cards, inputs, tabela | — |
| `--color-surface-muted` | `#F4F4F1` | Cabeçalho de tabela, faixas, referência | — |
| `--color-border` | `#E3E3DE` | Bordas padrão | — |
| `--color-border-strong` | `#C9C9C2` | Item selecionado, foco estrutural | — |
| `--color-ink` | `#1C1C19` | Texto principal, títulos, botão primário | 15,4:1 sobre branco |
| `--color-ink-soft` | `#46463F` | Texto secundário forte | 9,1:1 |
| `--color-muted` | `#6E6E66` | Apoio, metadados, labels | 5,1:1 |
| `--color-accent` | `#2A2A25` | Ação primária, destaque de "melhor" | 14,8:1 |
| `--color-accent-hover` | `#3D3D36` | Hover da ação primária | — |
| `--color-accent-soft` | `#EDEDE8` | Fundo de seleção e destaque suave | — |
| `--color-success` | `#3F6B4F` | Economia positiva, status OK | 5,9:1 sobre branco |
| `--color-success-soft` | `#EAF0EB` | Fundo de status positivo | — |
| `--color-danger` | `#963B33` | Erro, alerta | 6,4:1 sobre branco |
| `--color-danger-soft` | `#F7ECEA` | Fundo de erro | — |
| `--color-warning` | `#6F5A1F` | Aviso de configuração | 6,3:1 sobre branco |
| `--color-warning-soft` | `#F5F0E1` | Fundo de aviso | — |
| `--color-focus` | `#1C1C19` | Anel de foco (2 px + offset 2 px) | — |

### 3.2 Regras de uso

- **Proibido** usar azul, ciano, verde-esmeralda ou vermelho-vivo fora dos tokens semânticos.
- **Proibido** `linear-gradient`, `radial-gradient`, `backdrop-filter`, `text-shadow`, `filter: drop-shadow`.
- **Proibido** hex solto em componentes: todo valor sai de `var(--color-*)`.
- Cor nunca é o único indicador: "Menor" continua escrito, status continua com texto.
- Barras: `--color-border` no trilho, `#C9C9C2` nas demais, `--color-accent` na melhor.
- Fundos semânticos só em alertas, status e badges; nunca em cards inteiros.

---

## 4. Tipografia

**Stack recomendada:** `"Inter", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif`.
Hoje "Inter" é citada mas não é carregada; ou self-host da variável (um arquivo, `font-display: swap`) ou remover "Inter" da lista. Para o plano, **manter system stack** (zero requisição, sem FOUT).

| Papel | Tamanho / linha | Peso | Uso |
|-------|-----------------|------|-----|
| Título da página (h1) | 1,75 rem / 1,2 | 600 | "Radar de Preço CE" |
| Seção (h2) | 1,125 rem / 1,3 | 600 | Cards e blocos |
| Subseção (h3) | 0,9375 rem / 1,4 | 600 | Produto de referência |
| Corpo | 0,9375 rem / 1,6 | 400 | Texto e tabela |
| Apoio | 0,8125 rem / 1,5 | 400 | Descrições, hints |
| Micro | 0,75 rem / 1,4 | 600 | Labels de KPI, th, contadores |
| Números | herda | 600 | `font-variant-numeric: tabular-nums` |

Regras:
- Remover `letter-spacing: -0.05em` de títulos e `text-transform: uppercase` de labels de conteúdo. `th` pode continuar caixa alta **ou** virar caixa normal; preferência: caixa normal + `--color-muted`.
- `text-wrap: balance` em h1/h2 e `pretty` em parágrafos (com fallback natural).
- Preços e métricas sempre `tabular-nums` para alinhamento.

---

## 5. Espaço, raio, elevação e movimento

| Token | Valor | Aplicação |
|-------|-------|-----------|
| `--space-1` | 4 px | Ajustes internos |
| `--space-2` | 8 px | Gaps pequenos |
| `--space-3` | 12 px | Gaps de formulário |
| `--space-4` | 16 px | Padding de bloco |
| `--space-5` | 24 px | Padding de card |
| `--space-6` | 32 px | Separação de seções |
| `--space-7` | 48 px | Respiro de página |
| `--radius-sm` | 4 px | Badges, tags, status |
| `--radius-md` | 6 px | Inputs, botões, chips |
| `--radius-lg` | 10 px | Cards, tabela, blocos |
| `--shadow-sm` | `0 1px 2px rgba(28,28,25,.05)` | Só onde precisar separar do fundo |

- Página: largura `1080px`, padding lateral 32 px (24 px no mobile) e 32–40 px no topo.
- Cards: borda 1 px, sem sombra e sem `backdrop-filter`.
- Botões/inputs: altura 44 px; botão primário 44 px (não 54 px).
- Movimento: `120ms ease-out` apenas para `color`, `background-color`, `border-color`, `box-shadow`; nada de `transform`.
- Remover `animation: rise`; manter spinner apenas durante busca.
- `prefers-reduced-motion` continua respeitado.

---

## 6. Plano por componente

### 6.1 Cabeçalho (substituir o "hero")

**Antes:** bloco centralizado, título 3,9 rem, "CE" em gradiente, lead longo, meta com "Cache de 5 min no Worker".
**Depois:**

- Container alinhado à esquerda, `padding-block: 32px 24px`, separado do conteúdo por borda inferior.
- Linha 1: wordmark `Radar de Preço CE` (1,75 rem, grafite) e, à direita, métricas curtas (`7 redes`, `7 disponíveis`) em 12–13 px.
- Linha 2: uma frase de 1 linha (máx. 68 ch): "Compare o preço por litro, quilo ou unidade entre atacados e regionais do Ceará."
- Remover: gradiente no "CE", "Cache de 5 min no Worker" (vai para o painel de fontes), contagem duplicada em destaque.
- Em telas pequenas, as métricas quebram para uma linha abaixo do título.

### 6.2 Busca

- Card plano, `--radius-lg`, padding 20–24 px.
- Input 44 px, borda `--color-border`, fundo branco, foco com anel neutro.
- Botão "Buscar" sólido grafite, 44 px, sem gradiente/glow.
- Título "Redes consultadas" em caixa normal, 12 px, peso 600, cor muted.
- Ações "Selecionar todas" e "Limpar" como links neutros; separador `·` pode ficar.
- Placeholder objetivo: "Ex.: leite integral 1 L, arroz 5 kg, detergente".
- Erros e avisos de configuração em texto auxiliar, não em vermelho berrante.

### 6.3 Seletor de redes (`ChainPicker`)

- Trocar "cards com checkbox" por linhas compactas de checkbox:
  - grade `repeat(auto-fill, minmax(210px, 1fr))`, gap 8 px;
  - item: borda 1 px, raio 6 px, padding 10 px 12 px;
  - selecionado: `--color-accent-soft` + `--color-border-strong`;
  - indisponível: opacidade 0,55 e cursor `not-allowed`, sem fundo especial;
  - checkbox 16 px com `accent-color: var(--color-accent)`.
- Legendas "Atacado" e "Regionais": 12 px, caixa normal, peso 600, muted.
- Texto de regiões: 12 px, truncado com ellipsis, `title` para o nome completo.

### 6.4 KPIs

- Deixar de serem 4 cards flutuantes. Virar **uma faixa de métricas** com borda, fundo branco e divisórias verticais entre colunas no desktop:
  - grid de 4 colunas, divisórias `border-left`;
  - label 12 px muted, caixa normal;
  - valor 1,375 rem, grafite, `tabular-nums`;
  - detalhe 12 px muted, 1 linha com ellipsis.
- Remover hover, sombra, `kpi--accent` com gradiente e `kpi--positive` verde por padrão. A economia só recebe `--color-success` se o valor for positivo e mensurável; caso contrário, grafite.
- No mobile, 2 colunas e divisórias ajustadas; em 390 px, 1 coluna com `border-top`.

### 6.5 Produto de referência

- Bloco `--color-surface-muted`, raio 8 px, sem gradiente.
- EAN deixa de ser pílula: vira texto auxiliar `EAN 789...` em 12 px muted, alinhado à direita.
- Preço à direita em 1,5 rem; link "Abrir oferta" neutro e sublinhado no hover.
- Título do produto com `overflow-wrap: anywhere`, sem azul.

### 6.6 Barras de preço (`PriceBars`)

- Trilho de 8 px, `--color-border`, raio 4 px.
- Preenchimento chapado: `#C9C9C2` para todas, `--color-accent` para a melhor.
- Remover gradiente e arredondamento de pílula.
- Rótulo "Menor" como tag 10–11 px, borda 1 px, fundo branco, texto grafite. Não usar azul.
- Manter larguras por classes `bar-fill--5…100` (CSP estrita, sem `style` inline).
- Preço e preço unitário alinhados à direita com `tabular-nums`.

### 6.7 Leitura do mercado

- Lista com marcadores neutros (`::marker { color: var(--color-border-strong) }`), texto `--color-ink-soft`.
- Sem card extra se já estiver dentro de um card; manter apenas título + lista.
- Se a lista vier vazia, ocultar a seção.

### 6.8 Tabela

- Container com borda, raio 8 px, sem sombra.
- Cabeçalho `--color-surface-muted`; `th` 12 px, peso 600, caixa normal, muted.
- Linhas 44–48 px; hover `#FAFAF8`; sem zebra.
- Destaque de linha: `box-shadow: inset 3px 0 0 var(--color-accent)` em vez de fundo azul.
- Preço: peso 600, tinta normal (não azul).
- Badges com raio 4 px:
  - "Menor geral": fundo `--color-accent`, texto branco (ou soft + borda, se ficar pesado);
  - "Menor do grupo": `--color-success-soft` + `--color-success`;
  - "—" em muted.
- Ícones de ordenação: `↕`, `▲`, `▼` em 10 px, muted; ativo em grafite. Não usar azul.
- Filtros: inputs 32 px, raio 4 px, foco neutro; selects com mesma altura; botão "Limpar" como link.
- Contador "N de N linhas" 12 px muted, peso 500.
- Manter "Exportar CSV" como botão secundário (borda, fundo branco, texto grafite).

### 6.9 Fontes e qualidade dos dados

- `<details>` com chevron CSS (`border-right`/`border-bottom` rotacionados) ou SVG inline; remover o glifo `▸`.
- Summary em 14 px, peso 600, grafite; contador muted.
- Status: tags 4 px de raio, fundo soft e texto semântico; nunca pílula grande.
- Textos técnicos (cache, horário da coleta, Assaí fora do escopo) ficam **aqui**, não no hero.
- Se `vipKeyConfigured === false`, mensagem curta e útil: "Pinheiro, Diniz e Villefort estão indisponíveis neste ambiente." Detalhe de variável só em documentação.

### 6.10 Estado vazio

- Título "Como começar" e uma frase.
- Sugestões como botões/chips neutros, raio 4 px, borda, fundo branco; hover `--color-surface-muted`.
- Rodapé do bloco com uma frase simples: "Itens sem tamanho identificado ficam fora do ranking por unidade." Remover menção a Worker/cache.

### 6.11 Loading

- Spinner 14 px com `border-color: var(--color-border-strong)` e topo grafite.
- Texto: "Buscando ofertas nas redes selecionadas…" + "Isso pode levar alguns segundos."
- Remover explicação sobre paralelismo no Worker.

### 6.12 Alerta de erro

- Borda esquerda 3 px `--color-danger`, fundo `--color-danger-soft`, raio 6 px, padding 14–16 px.
- Título em 14 px peso 600, detalhe em 13 px; sem bloco vermelho inteiro.
- `role="alert"` mantido.

### 6.13 Rodapé

- Uma linha: "Radar de Preço CE" + "Preço de catálogo público; pode variar por loja/CEP. Projeto não afiliado às redes citadas."
- Remover "v2 fullstack JavaScript" e qualquer versão/stack.
- Borda superior 1 px, 12 px muted.

### 6.14 `index.html`

- `theme-color`: `#FAFAF8`.
- Favicon: quadrado grafite `#2A2A25` com três barras brancas, raio menor (8 px), sem azul.
- Manter descrição e `lang="pt-BR"`.

---

## 7. Copy: antes e depois

| Local | Antes | Depois |
|-------|-------|--------|
| Hero | "Cache de 5 min no Worker" | Remover do hero |
| Hero (lead) | "...O ranking é justo pelo conteúdo total da embalagem, inclusive multipacks." | "Compare o preço por litro, quilo ou unidade entre atacados e regionais do Ceará." |
| Busca (placeholder) | "Ex.: leite integral 1l, arroz 5kg, detergente" | "Ex.: leite integral 1 L, arroz 5 kg, detergente" |
| Loading | "Consultando as redes públicas…" | "Buscando ofertas nas redes selecionadas…" |
| Loading (apoio) | "As fontes rodam em paralelo no Worker; uma falha não derruba as demais." | "Isso pode levar alguns segundos." |
| Aviso VipCommerce | "...precisam de VIPCOMMERCE_LOJA_KEY. O Grupo Mateus continua disponível." | "Pinheiro, Diniz e Villefort estão indisponíveis neste ambiente." |
| Tabela (descrição) | "...Use os filtros de coluna para refinar a tabela como no Excel." | "Ordenado pelo menor preço por unidade. Filtre por coluna para refinar." |
| Cache | "⚡ Resposta do cache de 5 minutos..." | "Resposta do cache de 5 minutos. Os tempos em “Fontes” são da coleta original." (manter a expressão testada "Resposta do cache") |
| Vazio (rodapé) | "7 redes implementadas. Cache de cinco minutos no Worker. Itens sem tamanho..." | "Itens sem tamanho identificado ficam fora do ranking por unidade." |
| Rodapé da página | "Radar de Preço CE · v2 fullstack JavaScript" | Remover a versão/stack |
| Fontes (fecho) | "O Assaí permanece fora do escopo por não expor catálogo público de produtos." | "O Assaí não entra na comparação por não expor catálogo público de produtos." |

**Strings preservadas para não quebrar `tests/app-render.test.ts`:** "Radar de Preço CE", "Buscar", "Redes consultadas", "Filtrar produto", "Exportar CSV", "1 de 1 linhas", "Menor geral", "Resposta do cache".

---

## 8. Acessibilidade e qualidade

- **Contraste:** todos os pares texto/fundo acima de 4,5:1 (texto pequeno) e 3:1 (texto grande e bordas de foco).
- **Foco:** anel de 2 px `--color-focus` com `outline-offset: 2px`; nunca remover sem substituto.
- **Alvos de toque:** mínimo 44×44 px em botões, checkboxes e links de ação.
- **Sem cor isolada:** "Menor geral", "Menor do grupo", OK/erro sempre com texto.
- **Semântica:** manter `h1` único, `h2` por seção, `caption`/`scope` na tabela, `aria-live` no loading e `role="alert"` no erro.
- **Movimento:** remover animações de entrada; manter `prefers-reduced-motion`.
- **Teclado:** ordem natural, `<details>` nativo, nenhum `div` clicável.
- **CSP:** continuar sem `style` inline (barras por classe) e sem `unsafe-inline`.
- **Performance:** remover `backdrop-filter` e `background-attachment: fixed`; sem fonte externa nova; CSS alvo ≤ 20 KB.

---

## 9. Execução sugerida

| Fase | Entrega | Arquivos | Esforço |
|------|---------|----------|---------|
| 0 | Baseline visual (1440/1024/390) e inventário de strings | — | 20 min |
| 1 | Tokens neutros, reset de base, cabeçalho, busca e botões | `web/styles.css`, `web/App.tsx`, `web/index.html` | 1,5–2 h |
| 2 | KPIs, referência, barras, leitura de mercado e tabela | `web/styles.css`, `web/components/ResultsDashboard.tsx`, `web/components/PriceBars.tsx` | 1,5–2 h |
| 3 | Seletor de redes, estado vazio, loading, alertas, fontes e rodapé | `web/components/ChainPicker.tsx`, `web/components/EmptyState.tsx`, `web/App.tsx`, `web/components/ResultsDashboard.tsx` | 1–1,5 h |
| 4 | Copy, acessibilidade, revisão de contraste e testes | Todos acima, `tests/app-render.test.ts` se necessário | 45 min |
| 5 | QA visual e fechamento | — | 30 min |

**Ordem de implementação recomendada:** tokens → base → cabeçalho/busca → tabela → demais blocos → copy. Assim a maior parte da estética muda com poucas linhas de CSS e o restante vira ajuste fino.

---

## 10. Critérios de aceite

- [ ] Nenhum `linear-gradient`, `radial-gradient`, `backdrop-filter` ou `text-shadow` na UI.
- [ ] Nenhum azul/ciano fora dos tokens; nenhuma cor hardcoded em componente.
- [ ] H1 ≤ 2 rem, alinhado à esquerda, sem palavra em gradiente.
- [ ] Um único estilo de card: fundo branco, borda 1 px, raio 10 px, sem sombra.
- [ ] Botões e inputs com 44 px de altura, raio 6 px; nenhuma pílula fora de tag/status.
- [ ] Nenhum `translateY` ou animação de entrada; `prefers-reduced-motion` respeitado.
- [ ] Nenhum emoji/glifo decorativo (`⚡`, `▸`) na interface.
- [ ] Nenhuma menção a Worker, stack ou variável de ambiente na primeira dobra.
- [ ] Tabela legível em 390 px (scroll horizontal), sem quebra de layout.
- [ ] Contraste AA em todos os textos e estados.
- [ ] `npm run check` verde (lint, typecheck, testes, build, smoke).
- [ ] Comparação visual antes/depois aprovada em 1440, 1024 e 390 px.

---

## 11. Riscos e não objetivos

- **Ficar "sem graça":** a neutralidade será compensada por hierarquia tipográfica, alinhamento e espaço — não por novos enfeites.
- **Perder a distinção do melhor preço:** resolvida com peso, rótulo textual e grafite sólido, não com cor saturada.
- **Identidade regional:** o plano assume uma identidade sóbria; se houver marca, ela pode entrar como um único acento dessaturado, sem quebrar a paleta.
- **Não objetivos:** dark mode, redesign do fluxo de busca, novos componentes, mudanças na API, i18n e troca de biblioteca de UI.
- **Testes dependentes de copy:** as strings críticas foram mapeadas; qualquer alteração adicional exige ajuste consciente em `tests/app-render.test.ts`.
