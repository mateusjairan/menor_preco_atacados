# Plano: página de introdução e rolagem para o menor preço

**Status:** aplicado em 2026-12-11
**Escopo:** frontend (`web/`, `web/index.html`) e testes de renderização
**Fora do escopo:** API, adapters, ranking, cache e deploy
**Dependência visual:** tokens e componentes definidos em `docs/design/plano-melhoria-interface.md`

---

## 1. Resultado esperado

### Fluxo do usuário

```text
/  (introdução)
│
├── Explica o propósito do projeto
├── Tem uma caixa de pesquisa própria
├── Mostra sugestões e redes acompanhadas
│
└── Ao buscar:
    1. valida o termo e as redes
    2. navega para /comparar
    3. mostra o estado de carregamento
    4. quando os dados chegam, rola a página até "Menor preço"
       e move o foco para essa região

/comparar  (comparador)
│
├── Mantém a busca completa + seletor de redes
├── Resultados, tabela, fontes e rodapé
└── Nova busca também rola até "Menor preço"
```

### Decisões de UX

| Decisão | Escolha | Motivo |
|---------|---------|--------|
| Página inicial | Introdução em `/` | O projeto passa a se explicar antes de pedir uma busca |
| Página do comparador | `/comparar` | URL própria, recarregável e compartilhável |
| Busca na introdução | Consulta todas as redes disponíveis | A introdução não tem seletor; evita erro de "nenhuma rede" |
| Busca no comparador | Usa as redes marcadas | Mantém o controle fino de quem já está na ferramenta |
| Alvo da rolagem | Faixa de métricas com o menor preço | É a resposta literal da busca; o produto de referência vem logo abaixo |
| Rolagem | Suave, exceto com `prefers-reduced-motion` | Evita desorientação e respeita preferência do sistema |
| Navegação | History API (`pushState`/`popstate`) | Sem dependência nova; o Worker já faz fallback da SPA |

---

## 2. Rotas

### 2.1 Por que caminhos e não hash

O projeto já usa `not_found_handling: "single-page-application"` em `wrangler.jsonc`, e o fallback do Worker devolve `index.html` para rotas sem extensão. O Vite também faz fallback em desenvolvimento. Portanto:

- `/` → introdução
- `/comparar` → comparador

funcionam em dev e em produção **sem alterar o Worker**.

Alternativas descartadas:

- `/#/comparar`: funciona em qualquer host, mas a URL fica menos limpa.
- Duas páginas HTML separadas: duplicaria cabeçalho, CSS e estado.

### 2.2 Helper de rota

Criar `web/lib/route.ts` com funções puras e testáveis:

```ts
export type Route = "intro" | "compare";

export const ROUTE_PATH: Record<Route, string> = {
  intro: "/",
  compare: "/comparar",
};

export function routeFromPath(pathname: string): Route {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return normalized === ROUTE_PATH.compare ? "compare" : "intro";
}
```

Regras:

- `/comparar`, `/comparar/` → `compare`
- `/`, vazio, `/qualquer-coisa` → `intro`
- Caminhos desconhecidos podem ser normalizados para `/` com `history.replaceState` para evitar URLs duplicadas.

### 2.3 Estado no `App`

```ts
const [route, setRoute] = useState<Route>(() =>
  typeof window === "undefined"
    ? "intro"
    : routeFromPath(window.location.pathname),
);

useEffect(() => {
  const onPopState = () =>
    setRoute(routeFromPath(window.location.pathname));
  window.addEventListener("popstate", onPopState);
  return () => window.removeEventListener("popstate", onPopState);
}, []);

function navigate(next: Route, replace = false) {
  if (next === route) return;
  const method = replace ? "replaceState" : "pushState";
  window.history[method]({}, "", ROUTE_PATH[next]);
  setRoute(next);
}
```

Cuidados:

- Guardar `window` para os testes em Node (`renderToStaticMarkup`).
- Links reais (`<a href>`) com interceptação apenas para navegação normal:
  - ignorar `metaKey`, `ctrlKey`, `shiftKey`, `altKey` e botão diferente do esquerdo.
- `popstate` deve atualizar a rota, não recarregar a página.

### 2.4 Título do documento

Efeito simples por rota:

```ts
useEffect(() => {
  document.title =
    route === "intro"
      ? "Radar de Preço CE — Compare preços por unidade"
      : "Comparador — Radar de Preço CE";
}, [route]);
```

---

## 3. Página de introdução

### 3.1 Estrutura visual

```text
┌──────────────────────────────────────────────────────────────┐
│ Radar de Preço CE                         [Abrir comparador] │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  Compare o preço que realmente importa.                      │
│                                                              │
│  O Radar de Preço CE reúne ofertas de atacados e regionais   │
│  do Ceará e calcula o preço por litro, quilo ou unidade —    │
│  inclusive multipacks — para comparar embalagens diferentes  │
│  de forma justa.                                             │
│                                                              │
│  [ O que você precisa comprar? Ex.: leite integral 1 L ]     │
│  [ Comparar preços ]                                         │
│                                                              │
│  Grátis, sem cadastro · 7 redes disponíveis                  │
│  [leite integral 1 L] [arroz 5 kg] [detergente] [café 500g]  │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│  O que você encontra                                         │
│  ─────────────────                                           │
│  Preço por unidade   Redes do Ceará   Comparação justa       │
│  R$/L, R$/kg ou      Atacadão, São    Multipacks e           │
│  R$/un, não só a     Luiz, Mateus...  embalagens diferentes  │
│  etiqueta.                            no mesmo cálculo.      │
├──────────────────────────────────────────────────────────────┤
│  Como funciona                                               │
│  01 Digite o produto                                         │
│  02 Confira as redes                                         │
│  03 Veja o menor preço por unidade                           │
├──────────────────────────────────────────────────────────────┤
│  Transparência                                               │
│  Preços de catálogo público no momento da consulta. Podem    │
│  variar por loja/CEP e não incluem clube ou fidelidade.      │
├──────────────────────────────────────────────────────────────┤
│ Radar de Preço CE                    Preço de catálogo...    │
└──────────────────────────────────────────────────────────────┘
```

### 3.2 Copy proposta

| Elemento | Texto |
|----------|-------|
| H1 | Compare o preço que realmente importa. |
| Lead | O Radar de Preço CE reúne ofertas de atacados e regionais do Ceará e calcula o preço por litro, quilo ou unidade — inclusive multipacks — para você comparar embalagens diferentes de forma justa. |
| Placeholder | O que você precisa comprar? Ex.: leite integral 1 L |
| Botão | Comparar preços |
| Apoio | Grátis, sem cadastro. A busca inicial consulta todas as redes disponíveis. |
| Seção 1 | O que você encontra |
| Coluna 1 | **Preço por unidade** — R$ por litro, quilo ou unidade, não apenas o valor da etiqueta. |
| Coluna 2 | **Redes do Ceará** — Atacados e regionais em um só lugar. |
| Coluna 3 | **Comparação justa** — Multipacks e embalagens diferentes entram no mesmo cálculo. |
| Seção 2 | Como funciona |
| Passo 1 | **Digite o produto** — use nome, marca ou tamanho. |
| Passo 2 | **Confira as redes** — a busca inicial usa todas as disponíveis. |
| Passo 3 | **Compare o menor preço** — o ranking é por litro, quilo ou unidade. |
| Seção 3 | Transparência |
| Nota | Preços de catálogo público no momento da consulta. Podem variar por loja/CEP e não incluem preço de clube ou fidelidade. O projeto não é afiliado às redes citadas. |

### 3.3 Componentes

Criar `web/components/IntroPage.tsx`:

- Recebe `term`, `onTermChange`, `onSubmit`, `onSuggestion`, `chains`, `chainsState`, `chainsError`, `availableCount`, `searching`, `searchError`.
- Reutiliza classes existentes: `search-row`, `search-field`, `btn btn--primary`, `suggestion`, `tag`, `hint`, `alert`.
- Novas classes: `intro`, `intro__hero`, `intro__title`, `intro__lead`, `intro__search`, `intro__hint`, `intro__section`, `intro__columns`, `intro__column`, `intro__steps`, `intro__step`, `intro__step-index`, `intro__chains`, `intro__note`.
- Não usa emojis, gradientes, ícones decorativos ou cards flutuantes.

### 3.4 Estados

| Estado | Comportamento |
|--------|---------------|
| Redes carregando | Botão desabilitado + `Carregando redes…` |
| Redes com erro | Botão desabilitado + mensagem neutra; o conteúdo da introdução continua visível |
| Termo vazio | Erro abaixo do campo; não navega |
| Buscando | Botão com spinner + texto `Buscando…`; campo desabilitado |
| Sem redes disponíveis | Erro abaixo do campo; não navega |
| Redes prontas | Contador e lista de redes acompanhadas são exibidos |

Não usar `autoFocus`: em mobile, abrir o teclado sozinho atrapalha a leitura da introdução.

### 3.5 Lista de redes

Renderizar as redes implementadas como texto simples:

```text
Atacadão · São Luiz · Super Lagoa · Carnaúba · R Center · Pinheiro · Diniz · Grupo Mateus · Villefort · Atacadão Treichel
```

- Fonte: `chains.filter((chain) => chain.implemented)`.
- Se estiver carregando, mostrar `Carregando redes…`.
- Se falhar, omitir a lista e manter a nota de erro.
- Não usar logos externos (CSP, peso e manutenção).

---

## 4. Caixa de pesquisa

### 4.1 Comportamento

| Origem | Redes usadas | Navegação |
|--------|--------------|-----------|
| Introdução | Todas as implementadas e disponíveis | `navigate("compare")` após validação |
| Comparador | Redes marcadas no seletor | Permanece em `/comparar` |

### 4.2 Busca da introdução

Pseudo-fluxo:

```ts
function handleIntroSearch(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();

  const query = term.trim();
  if (!query) {
    setSearchError("Digite um produto para buscar.");
    return;
  }

  const available = chains.filter(
    (chain) => chain.implemented && chain.available,
  );
  if (available.length === 0) {
    setSearchError("Nenhuma rede disponível no momento.");
    return;
  }

  setSearchError(null);
  setSelected(new Set(available.map((chain) => chain.slug)));
  navigate("compare");
  void runSearch(query, available);
}
```

Pontos importantes:

- Validar **antes** de navegar; erro de formulário fica na introdução.
- `runSearch` passa a aceitar uma lista opcional de redes (`chainOverride`) para não depender do estado `selected`, que é atualizado de forma assíncrona.
- A busca inicial sempre usa todas as redes disponíveis; o usuário refina depois no comparador.
- Se a busca falhar depois da navegação, o alerta existente aparece no topo de `/comparar`.

### 4.3 Sugestões

- Mover `SUGGESTIONS` de `web/components/EmptyState.tsx` para `web/lib/suggestions.ts`.
- Reutilizar na introdução e no estado vazio do comparador.
- Clique em sugestão: preenche o termo e dispara a busca imediatamente.
- Manter a lista atual: `leite integral 1l`, `arroz 5kg`, `detergente`, `café 500g`, `coca cola 2l`.

---

## 5. Rolagem e foco para o menor preço

### 5.1 Alvo

A faixa de métricas é o primeiro bloco dos resultados e já começa com **Menor preço**. Ela recebe:

```tsx
<section
  id="menor-preco"
  ref={anchorRef}
  tabIndex={-1}
  aria-label="Menor preço e indicadores da busca"
  className="metrics"
>
```

- `ResultsDashboard` ganha uma prop opcional `anchorRef`.
- `scroll-margin-top: 24px` em `.metrics` para não colar no topo.
- O foco programático usa o anel global de `:focus-visible`; não remover outline.
- O card “Produto de referência” continua logo abaixo, com a comparação por rede.

### 5.2 Gatilho

No `App`:

```ts
const resultsRef = useRef<HTMLElement | null>(null);
const scrollPending = useRef(false);

useEffect(() => {
  if (!data || !scrollPending.current) return;

  const node = resultsRef.current;
  if (!node) {
    scrollPending.current = false;
    return;
  }

  scrollPending.current = false;
  const reduce = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;

  node.focus({ preventScroll: true });
  node.scrollIntoView({
    behavior: reduce ? "auto" : "smooth",
    block: "start",
  });
}, [data]);
```

- `scrollPending` é marcado como `true` somente quando uma busca válida começa.
- É limpo em caso de erro, cancelamento ou ausência do alvo.
- O efeito roda depois que o React monta os resultados; opcionalmente, usar `requestAnimationFrame` para garantir o layout antes da rolagem.
- `data` é um objeto novo a cada resposta; buscas repetidas disparam nova rolagem.

### 5.3 Quando não rolar

- Erro de rede ou validação: manter a visão no formulário/alerta.
- Busca cancelada ou substituída por outra: apenas a resposta mais recente deve rolar.
- Rota de introdução: não há alvo; limpar o pendente.

### 5.4 Navegação e histórico

- Ir para a introdução: rolar para o topo (`window.scrollTo(0, 0)`).
- Voltar/avançar no navegador:
  - `/` → topo.
  - `/comparar` com resultados já em memória → rolar ao menor preço com `behavior: "auto"`.
  - `/comparar` sem resultados → topo.
- A rolagem automática de uma nova busca usa `smooth`; a restauração de histórico usa `auto` para não parecer uma animação inesperada.

### 5.5 Acessibilidade

- Mover o foco para `#menor-preco` faz o leitor de tela anunciar a região e o menor preço.
- Remover `aria-live="polite"` do container inteiro do dashboard (`ResultsDashboard`), que hoje pode anunciar uma página enorme. O estado de carregamento continua com `aria-live`.
- Manter `role="status"`/`aria-live` no card de loading.
- Ordem de foco: busca → loading → métricas. Ao rolar, o foco não deve ficar no botão que desmontou.
- Respeitar `prefers-reduced-motion`: rolagem instantânea.
- Não usar apenas cor para indicar o menor preço; o rótulo “Menor preço” e o texto da rede continuam visíveis.

---

## 6. Cabeçalho compartilhado

Criar `web/components/SiteHeader.tsx` para evitar duplicação entre as páginas:

- Wordmark “Radar de Preço CE” como link para `/`.
- Na introdução: ação “Abrir comparador” à direita.
- No comparador: contador de redes + link discreto “Sobre o projeto” para `/`.
- Um único `h1` por rota:
  - Introdução: o `h1` fica no hero da `IntroPage`.
  - Comparador: o wordmark pode ser o `h1`; a introdução usa o wordmark como link.
- Reutilizar as classes `masthead`, `masthead__row`, `masthead__brand`, `masthead__meta`, `masthead__lead`, `masthead__action`.

Se a extração aumentar muito o diff, a alternativa é manter o cabeçalho no `App` com um branch por rota; a `IntroPage` fica responsável apenas pelo hero e seções.

---

## 7. Arquivos afetados

| Arquivo | Mudança |
|---------|---------|
| `web/App.tsx` | Rota, navegação, handlers da introdução, rolagem/foco, branch de renderização |
| `web/components/IntroPage.tsx` | **Novo** — hero, busca, seções e transparência |
| `web/components/SiteHeader.tsx` | **Novo** — cabeçalho compartilhado (se extraído) |
| `web/components/ResultsDashboard.tsx` | `id="menor-preco"`, `tabIndex`, `anchorRef`, remoção do `aria-live` do dashboard |
| `web/lib/route.ts` | **Novo** — `Route`, `routeFromPath`, `ROUTE_PATH` |
| `web/lib/suggestions.ts` | **Novo** — lista de sugestões compartilhada |
| `web/components/EmptyState.tsx` | Importar sugestões do novo módulo |
| `web/styles.css` | Estilos da introdução, cabeçalho, `scroll-margin-top`, responsivo |
| `web/index.html` | Meta description/título inicial alinhados à introdução (opcional) |
| `tests/app-render.test.ts` | Testes da introdução, do comparador e do `id="menor-preco"` |
| `tests/route.test.ts` | **Novo** — testes de `routeFromPath` |
| `CHANGELOG.md` | Entrada em “Não lançado” |

Nenhum arquivo de API, adapter ou configuração de deploy precisa mudar.

---

## 8. Estilo

- Reutilizar a paleta neutra existente; **nenhuma cor nova**.
- Nada de gradientes, emojis, sombras coloridas ou animações de entrada.
- Introdução com aparência editorial: seções separadas por bordas, colunas com `border-top`, passos numerados em texto (01/02/03), sem cards empilhados.
- Títulos:
  - H1 da introdução: `clamp(2rem, 4vw, 2.5rem)`, largura máxima de ~20ch.
  - H2 das seções: 1.125rem.
  - Corpo: 0.9375rem; apoio: 0.8125rem.
- Busca da introdução com largura máxima de 720px.
- Nota de transparência em `--color-surface-muted` com borda esquerda `--color-border-strong`.
- Responsivo:
  - 900px: colunas da introdução em 1 ou 2 colunas.
  - 620px: hero menor, busca em 1 coluna, botão full width, passos empilhados.
- Sem `backdrop-filter`, sem `background-attachment: fixed`.

---

## 9. Testes e QA

### Automatizados

- `tests/route.test.ts`:
  - `/` → `intro`
  - `/comparar` e `/comparar/` → `compare`
  - `/qualquer` → `intro`
- `tests/app-render.test.ts`:
  - `App` na rota padrão renderiza a introdução:
    - “Compare o preço que realmente importa.”
    - “Comparar preços”
    - placeholder da busca
    - seção de transparência
  - `App initialRoute="compare"` (prop opcional para teste) renderiza:
    - “Redes consultadas”
    - “Buscar”
  - `ResultsDashboard` contém `id="menor-preco"` e `tabindex="-1"`.
  - Testes existentes de tabela, CSV e cache continuam passando.
- O `App` ganha uma prop opcional `initialRoute` apenas para testes determinísticos; o valor padrão continua vindo de `window.location.pathname`.

### Manual

- [ ] `/` abre a introdução; `/comparar` abre o comparador direto.
- [ ] Recarregar `/comparar` funciona (fallback da SPA).
- [ ] Busca pela introdução → loading → resultados → rolagem até “Menor preço”.
- [ ] Busca pelo comparador → rolagem até “Menor preço”.
- [ ] Busca com erro não rola.
- [ ] Termo vazio na introdução não navega.
- [ ] Botão voltar leva à introdução; avançar volta ao comparador.
- [ ] Foco de teclado vai para a região do menor preço após a busca.
- [ ] Com “reduzir movimento” ativo, a rolagem é instantânea.
- [ ] 390px: introdução, busca, seções e resultados sem overflow horizontal.
- [ ] Nenhuma menção a Worker/VIPCOMMERCE/stack na introdução.
- [ ] `npm run lint`, `typecheck`, `test`, `build` e `test:smoke` verdes.

---

## 10. Fases de implementação

| Fase | Entrega | Esforço |
|------|---------|---------|
| 0 | Helper de rota + testes de rota | 30 min |
| 1 | Estado de rota, navegação, `SiteHeader` e branch no `App` | 1–1,5 h |
| 2 | `IntroPage` com copy, sugestões, redes e estados | 1,5–2 h |
| 3 | Integração da busca da introdução + rolagem/foco | 1–1,5 h |
| 4 | CSS da introdução e responsivo | 1 h |
| 5 | Testes, QA visual e ajustes | 1 h |

**Total estimado:** 5,5–7,5 h.

---

## 11. Critérios de aceite

- [ ] `/` mostra uma página de introdução com propósito, busca e transparência.
- [ ] `/comparar` continua sendo o comparador completo.
- [ ] Busca iniciada na introdução navega para `/comparar` e usa todas as redes disponíveis.
- [ ] Ao concluir uma busca, a página rola até `#menor-preco` e move o foco para essa região.
- [ ] Erros e validações não disparam rolagem.
- [ ] `prefers-reduced-motion` desativa a rolagem suave.
- [ ] Voltar/avançar do navegador funcionam sem recarregar.
- [ ] Deep link `/comparar` funciona em dev e no Worker.
- [ ] Um único `h1` por rota e foco visível.
- [ ] Nenhuma dependência nova e CSP mantida sem `unsafe-inline`.
- [ ] Lint, typecheck, testes, build e smoke verdes.

---

## 12. Riscos e não objetivos

### Riscos

- **Rolagem automática desorienta:** mitigada por ocorrer só após busca bem-sucedida, com foco e respeito a movimento reduzido.
- **Introdução virar landing page genérica:** limitar a três blocos objetivos e usar a paleta neutra, sem provas sociais ou promessas de economia.
- **Rota `/comparar` depender de fallback:** já configurado no Worker; se o projeto for hospedado em outro lugar, será preciso configurar rewrite para `index.html`.
- **Cabeçalho duplicado:** extrair `SiteHeader` ou centralizar o branch no `App`.
- **Testes em Node sem `window`:** guardar o acesso no inicializador de rota e usar `initialRoute` nos testes.

### Não objetivos

- Persistir o termo na URL ou restaurar resultados após recarregar.
- SEO avançado/pré-renderização da introdução.
- Autenticação, favoritos ou histórico de buscas.
- Nova paleta ou novos componentes de design system.
- Alterações em API, ranking ou fontes de dados.
