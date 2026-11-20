# VipCommerce — Tier B (experimental)

Redes alvo: **Villefort**, **Pinheiro (Bom Vizinho)** e **Nordestão**
(implementados), **Diniz** (em pesquisa).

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
   - Nordestão: `lojaonline.nordestao.com.br` → organização `52`
2. **Login anônimo:** usuário `loja` + chave pública de cliente do bundle.
   O campo `domain` deve ser o `organizacao.enderecoServidor` retornado pela
   resolução. No Nordestão ele é `nordestaomaisvoce.com.br`, diferente da
   vitrine.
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
- **Nordestão:** ✅ experimental, validado ao vivo com `leite`, `arroz` e `coca cola`.
- **Diniz:** 🔬 fluxo conhecido; domínio/organização ainda não confirmados.
  É necessário revisar ToS e criar fixture antes de ligar.

## Riscos

- Plataforma não documentada; endpoints podem mudar.
- A chave é pública, mas deve ficar fora do repositório.
- Preço e sortimento variam por filial/centro de distribuição.
- Revisar ToS antes de uso público.
- Não usar login de cliente, token de usuário ou contornar challenge.
