# Segurança

Este projeto consulta apenas catálogos públicos e não armazena dados pessoais.

## Segredos

- `VIPCOMMERCE_LOJA_KEY` é uma chave pública de loja, mas não deve ser
  versionada. Localmente use `.dev.vars`; em produção use
  `wrangler secret put VIPCOMMERCE_LOJA_KEY`.
- Nunca commite `.dev.vars`, `.env`, tokens, cookies ou credenciais.
- O workflow de deploy espera `CLOUDFLARE_API_TOKEN` e
  `CLOUDFLARE_ACCOUNT_ID` como secrets do GitHub.

## Rate limit e headers

- A API usa o binding `RATE_LIMITER` da Cloudflare (60 unidades/min por
  cliente e localização). `/api/search` consome 5 unidades; rotas baratas
  consomem 1. Sem o binding, há fallback em memória por isolate.
- O binding `UPSTREAM_RATE_LIMITER` limita chamadas por rede entre isolates na
  mesma localização. Para limite estrito global, use Durable Object.
- Todas as respostas recebem CSP, HSTS, `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Request-Id` e
  headers cross-origin restritivos.
- URLs vindas de catálogos só chegam à UI/CSV se forem `http:` ou `https:`.
  Campos exportados em CSV neutralizam fórmulas (`=`, `+`, `-`, `@`).
- O deploy usa Actions fixadas por SHA e permissões mínimas no workflow.
- Logs estruturados não registram o termo bruto da busca, apenas o tamanho,
  para reduzir exposição de dados do usuário.

## Reportar uma vulnerabilidade

Não abra issue pública para falhas de segurança. Envie um relato privado ao
mantenedor do repositório com:

- descrição do problema;
- passos para reproduzir;
- impacto esperado;
- versão/commit afetado.

## Escopo

- Exposição de segredos, tokens ou cookies.
- Execução remota de código.
- Injeção em conteúdo renderizado pela UI.
- Falhas que permitam burlar rate limit ou acessar dados privados.
- Abuso da API pública para amplificar requests contra as redes.

Não são considerados vulnerabilidades:

- bloqueio temporário de uma rede pública;
- preço divergente entre catálogo e loja física;
- ausência de uma rede no catálogo.
