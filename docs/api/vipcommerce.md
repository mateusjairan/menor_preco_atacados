# VipCommerce — Tier B (experimental)

Redes alvo no escopo do Ceará: **Villefort**, **Pinheiro (Bom Vizinho)** e
**Diniz**, todas implementadas.

## Arquitetura

White-label "Supermercados Online". O front-end expõe:

```text
GET  /organizacoes/filiais/dominio/{host}  -> organização/filial
POST /org/{orgId}/auth/loja/login          -> token anônimo da loja
GET  /org/{orgId}/filial/1/centro_distribuicao/1/loja/buscas/produtos/termo/{termo}
```

Base: `https://services.vipcommerce.com.br/api-admin/v1`.

## Fluxo implementado

1. **Domínio:** o host da vitrine resolve para organização/filial.
   - Villefort: `villefortentrega.com.br` → organização `120`
   - Pinheiro: `lojaonline.pinheirosupermercado.com.br` → organização `180`
   - Diniz: `dinizsupermercados.com.br` → organização `94`
2. **Login anônimo:** usuário `loja` + chave pública de cliente do bundle.
   O campo `domain` deve ser o `organizacao.enderecoServidor` retornado pela
   resolução; em algumas lojas ele difere do domínio da vitrine.
3. **Busca:** `GET /org/{orgId}/filial/1/centro_distribuicao/1/loja/buscas/produtos/termo/leite?page=1`.
4. Headers de tenant:
   - `OrganizationId`
   - `DomainKey` (o mesmo `enderecoServidor`)
   - `Authorization: Bearer ...`
   - `sessao-id`

### Configuração

A chave é pública no bundle, mas **não é versionada**:

```env
ENABLE_REVERSE_API=true
VIPCOMMERCE_LOJA_KEY=<chave-publica-de-loja>
```

Sem a chave, o adapter falha com mensagem clara.

No bundle público da loja, o objeto de ambiente expõe `lojaUser` (`"loja"`) e
`lojaAuthJWT` (o valor usado como `VIPCOMMERCE_LOJA_KEY`). A mesma chave atende
Villefort, Pinheiro e Diniz. Como o bundle pode ser atualizado pela plataforma,
a chave pode rotacionar: se o login passar a falhar, reextraia o valor atual.

Em desenvolvimento, coloque a chave em `.dev.vars`. Em produção, use:

```bash
npx wrangler secret put VIPCOMMERCE_LOJA_KEY
```

### Campos usados

| Campo | Uso |
|---|---|
| `descricao` | nome |
| `preco` | preço efetivo |
| `preco_original` | preço de lista, se maior |
| `codigo_barras` | EAN |
| `produto_id` + `link` | URL do produto |
| `imagem` | imagem (CDN VipCommerce) |
| `disponivel` | estoque/disponibilidade |
| `unidade_sigla` | apoio; o tamanho vem do nome |
| `paginator.total_pages` | paginação |

## Status

- **Villefort:** ✅ experimental, validado ao vivo com busca por `leite`.
- **Pinheiro:** ✅ experimental, validado ao vivo com `leite`, `arroz` e `coca cola`.
- **Diniz:** ✅ experimental, validado ao vivo com `leite` no domínio
  `dinizsupermercados.com.br` (organização `94`).

## Riscos

- Plataforma não documentada; endpoints podem mudar.
- A chave é pública, mas deve ficar fora do repositório.
- Preço e sortimento variam por filial/centro de distribuição.
- Revisar ToS antes de uso público.
- Não usar login de cliente, token de usuário ou contornar challenge.
