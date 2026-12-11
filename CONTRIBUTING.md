# Contribuindo

## Setup

Pré-requisitos: Node.js 20.19+ e npm.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

A SPA sobe em `http://localhost:5173` e a API Hono em
`http://127.0.0.1:8787`.

## Antes de abrir um PR

```bash
npm run check
```

O comando roda typecheck, testes e build. Para validar o bundle do Worker:

```bash
npx wrangler deploy --dry-run --outdir .wrangler/dry-run
```

## Regras do projeto

- A SPA (`web/`) não faz HTTP de catálogo; toda coleta fica no Worker (`src/`).
- Um adapter por plataforma, não por rede.
- Não versionar `.dev.vars`, tokens, cookies ou chaves. Use
  `wrangler secret put` em produção.
- Testes são offline: use fakes e fixtures inline, nunca rede real no CI.
- Mudança de comportamento exige atualização de `docs/api/` e testes.
- Respeite os termos de uso das redes. Se uma fonte bloquear de forma
  consistente, remova ou desligue a fonte em vez de contornar a proteção.
- A versão Python fica em `legacy-python/` e não é o alvo de novas features.

## Escopo de issues

Bom para issue:

- bug reproduzível com termo e rede;
- melhoria de parsing de tamanho/unidade;
- nova fonte pública homologada;
- melhoria de acessibilidade ou performance.

Fora do escopo:

- burlar captcha, login ou challenge JS;
- rotacionar proxies para ignorar bloqueio;
- coletar dados pessoais.
