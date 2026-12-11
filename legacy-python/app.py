"""UI Streamlit — apresentação e leitura de mercado. Nenhum HTTP aqui."""

from __future__ import annotations

import logging
from datetime import datetime

import altair as alt
import pandas as pd
import streamlit as st

from src import config
from src.aggregator import rank, search, sort_products
from src.insights import (
    MarketSummary,
    build_market_summary,
    chain_comparison,
    format_brl,
    format_pct,
    market_insights,
    reference_group,
)
from src.matching import best_in_group, group_products
from src.models import ChainResult, Product
from src.units import format_size

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

st.set_page_config(
    page_title="Radar de Preço NE",
    page_icon=":material/analytics:",
    layout="wide",
    initial_sidebar_state="collapsed",
)

PURPLE = "#6D28D9"
PURPLE_LIGHT = "#C4B5FD"
TEXT = "#241F35"
GRID = "#E4DCF5"

_CSS = """
<style>
.st-key-app {
  margin: 0 auto;
  max-width: 1180px;
}
.st-key-hero h1 {
  color: #2E1065;
  letter-spacing: -0.04em;
}
.st-key-hero p {
  max-width: 720px;
}
.st-key-busca_panel {
  background: #FFFFFF;
  border: 1px solid #E9E3F5;
  border-radius: 16px;
  box-shadow: 0 1px 2px rgba(32, 26, 46, .04);
  padding: 1.15rem 1.25rem 1.25rem;
}
.st-key-kpi_menor,
.st-key-kpi_economia,
.st-key-kpi_cobertura,
.st-key-kpi_comparaveis {
  background: #FFFFFF;
  border-color: #EDE7F8;
  border-radius: 14px;
}
</style>
"""


def _inject_styles() -> None:
    st.html(_CSS)


def _available_chains() -> tuple[config.ChainConfig, ...]:
    """Redes implementadas, na ordem exibida no formulário."""

    return tuple(config.TIER_A) + tuple(
        chain for chain in config.TIER_B if chain.implemented
    )


@st.cache_data(ttl=config.CACHE_TTL, max_entries=64, show_spinner=False)
def buscar(
    termo: str, redes: tuple[str, ...], incluir_reverse: bool
) -> list[ChainResult]:
    """Cache de 5 min. A chamada HTTP fica no aggregator, nunca na UI."""

    return search(termo, chain_slugs=redes, include_reverse=incluir_reverse)


def _render_header() -> None:
    with st.container(key="hero"):
        st.title("Radar de Preço NE", icon=":material/analytics:")
        st.caption(
            "Compare o preço por litro, quilo ou unidade entre redes de atacado "
            "e regionais do Nordeste."
        )


def _render_chain_picker(selected: list[str]) -> None:
    reverse_slugs = {chain.slug for chain in config.TIER_B}
    groups = (
        ("Atacado", tuple(config.TIER_A)),
        (
            "Regionais",
            tuple(chain for chain in config.TIER_B if chain.implemented),
        ),
    )

    for group_name, chains in groups:
        if not chains:
            continue
        st.markdown(f"**{group_name}**")
        columns = st.columns(len(chains))
        for column, chain in zip(columns, chains, strict=True):
            is_reverse = chain.slug in reverse_slugs
            reverse_disabled = is_reverse and not config.ENABLE_REVERSE_API
            missing_key = (
                is_reverse
                and chain.platform == "vipcommerce"
                and not config.VIPCOMMERCE_LOJA_KEY
            )
            help_text = None
            if reverse_disabled:
                help_text = "Ative ENABLE_REVERSE_API para usar esta fonte."
            elif missing_key:
                help_text = "Configure VIPCOMMERCE_LOJA_KEY para usar esta fonte."
            elif is_reverse:
                help_text = "Fonte regional experimental."
            with column:
                if st.checkbox(
                    chain.name,
                    value=not reverse_disabled and not missing_key,
                    key=f"rede_{chain.slug}",
                    disabled=reverse_disabled or missing_key,
                    help=help_text,
                ):
                    selected.append(chain.slug)


def _render_search() -> None:
    with st.container(key="busca_panel"), st.form(key="busca_form", border=False):
        query_col, button_col = st.columns([5, 1], vertical_alignment="bottom")
        with query_col:
            termo = st.text_input(
                "Produto",
                placeholder="Ex.: leite integral 1l, arroz 5kg, detergente",
                key="termo",
                label_visibility="collapsed",
            )
        with button_col:
            submitted = st.form_submit_button(
                "Buscar",
                type="primary",
                width="stretch",
                key="buscar",
            )

        st.markdown("**Redes consultadas**")
        reverse_slugs = {chain.slug for chain in config.TIER_B}
        selected: list[str] = []
        _render_chain_picker(selected)

        if not config.ENABLE_REVERSE_API:
            st.caption("Fontes regionais desativadas por ENABLE_REVERSE_API=false.")
        elif not config.VIPCOMMERCE_LOJA_KEY:
            st.caption(
                "Fontes VipCommerce (Pinheiro, Nordestão e Villefort) precisam "
                "de VIPCOMMERCE_LOJA_KEY."
            )
        incluir_reverse = any(slug in reverse_slugs for slug in selected)

    if submitted:
        if not termo.strip():
            st.warning("Digite um produto para buscar.")
        elif not selected:
            st.warning("Selecione pelo menos uma rede.")
        else:
            st.session_state["query"] = {
                "termo": termo.strip(),
                "redes": tuple(selected),
                "reverse": bool(incluir_reverse),
            }


def _render_initial() -> None:
    chains = _available_chains()
    with st.container(border=True):
        st.markdown("**Como começar**")
        st.markdown(
            "`leite integral 1l` · `arroz 5kg` · `detergente` · "
            "`café 500g` · `coca cola 2l`"
        )
        st.caption(
            f"A busca consulta {len(chains)} redes do Nordeste: atacado e "
            "regionais. Cache de cinco minutos. Itens sem tamanho identificado "
            "ficam fora do ranking por unidade."
        )


def _metric(label: str, value: str, detail: str, key: str) -> None:
    with st.container(border=True, height="stretch", key=key):
        st.metric(label, value)
        st.caption(detail)


def _truncate(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _render_kpis(ranking, summary: MarketSummary) -> None:
    best = ranking.best_overall
    columns = st.columns(4)
    with columns[0]:
        if best is None:
            _metric(
                "Menor preço",
                "—",
                "Sem item com tamanho identificado",
                "kpi_menor",
            )
        else:
            _metric(
                "Menor preço",
                format_brl(best.price),
                f"{_truncate(best.chain, 28)} · "
                f"{format_size(best.package_size, best.package_unit)}",
                "kpi_menor",
            )
    with columns[1]:
        _metric(
            "Economia",
            format_pct(ranking.comparable_savings_pct),
            (
                "mesmo produto/tamanho"
                if ranking.comparable_savings_pct is not None
                else "sem par comparável"
            ),
            "kpi_economia",
        )
    with columns[2]:
        detail = "redes com resultado"
        if summary.errors:
            failure = "falha" if summary.errors == 1 else "falhas"
            detail += f" · {summary.errors} {failure}"
        _metric(
            "Cobertura",
            f"{summary.chains_with_results}/{summary.chains_total}",
            detail,
            "kpi_cobertura",
        )
    with columns[3]:
        _metric(
            "Comparáveis",
            str(summary.comparable_products),
            f"{summary.total_products} coletados · "
            f"{summary.missing_size} sem tamanho",
            "kpi_comparaveis",
        )


def _render_chart(comparison) -> None:
    labels = []
    for index, offer in enumerate(comparison):
        labels.append(
            {
                "Rede": offer.chain,
                "Preço": offer.product.price,
                "Texto": format_brl(offer.product.price).removeprefix("R$ "),
                "Destaque": "Menor" if index == 0 else "Demais",
            }
        )
    data = pd.DataFrame(labels)
    order = [offer.chain for offer in comparison]
    max_value = max(offer.product.price for offer in comparison)

    base = alt.Chart(data).encode(
        y=alt.Y(
            "Rede:N",
            sort=order,
            title=None,
            axis=alt.Axis(
                labelFontSize=12,
                labelLimit=180,
                ticks=False,
                domain=False,
                labelPadding=8,
            ),
        ),
        x=alt.X(
            "Preço:Q",
            title="Preço (R$)",
            scale=alt.Scale(domain=[0, max_value * 1.22]),
            axis=alt.Axis(
                format=".2f",
                grid=True,
                gridColor=GRID,
                domain=False,
                tickCount=4,
                labelFontSize=11,
            ),
        ),
    )
    bars = base.mark_bar(size=18).encode(
        color=alt.Color(
            "Destaque:N",
            scale=alt.Scale(
                domain=["Menor", "Demais"],
                range=[PURPLE, PURPLE_LIGHT],
            ),
            legend=None,
        ),
        tooltip=[
            alt.Tooltip("Rede:N", title="Rede"),
            alt.Tooltip("Preço:Q", format=".2f", title="Preço"),
        ],
    )
    text = base.mark_text(
        align="left",
        dx=6,
        fontSize=11,
        color=TEXT,
    ).encode(text=alt.Text("Texto:N"))

    chart = (
        (bars + text)
        .properties(height=max(140, 38 * len(data)))
        .configure_view(stroke=None)
    )
    st.altair_chart(
        chart,
        width="stretch",
        alt="Comparação de preços do produto de referência por rede.",
    )


def _render_reference(
    best: Product | None,
    groups,
) -> None:
    with st.container(border=True):
        st.subheader("Produto de referência")
        if best is None:
            st.write("Nenhum item com tamanho identificado para comparar por unidade.")
            return

        title_col, price_col = st.columns([3, 1], vertical_alignment="bottom")
        with title_col:
            st.markdown(f"**{best.name}**")
            ean = best.ean or "EAN não informado"
            st.caption(
                f"{best.chain} · {format_size(best.package_size, best.package_unit)}"
                f" · {ean}"
            )
        with price_col:
            st.metric("Preço", format_brl(best.price))

        group = reference_group(groups, best)
        comparison = chain_comparison(group)
        if len(comparison) >= 2:
            _render_chart(comparison)
        else:
            st.caption(
                "O mesmo produto/tamanho não aparece em outra rede nesta busca; "
                "não há comparação direta."
            )


def _render_market_read(
    ranking,
    summary: MarketSummary,
    comparison,
) -> None:
    with st.container(border=True):
        st.subheader("Leitura do mercado")
        for insight in market_insights(ranking, summary, comparison):
            st.markdown(f"- {insight}")


def _product_key(product: Product) -> tuple[str, str, float, str]:
    return (product.chain_slug, product.url, product.price, product.name)


def _build_table(
    products: list[Product],
    best_overall: Product | None,
    group_bests: set[tuple[str, str, float, str]],
) -> pd.DataFrame:
    overall_key = _product_key(best_overall) if best_overall else None
    rows: list[dict[str, object]] = []

    for product in sort_products(products):
        key = _product_key(product)
        if key == overall_key:
            highlight = "Menor geral"
        elif key in group_bests:
            highlight = "Menor do grupo"
        else:
            highlight = ""

        discount = ""
        if product.list_price and product.list_price > product.price:
            discount = f"{(1 - product.price / product.list_price) * 100:.0f}%"

        rows.append(
            {
                "Produto": product.name,
                "Rede": product.chain,
                "Preço": product.price,
                "Tamanho": format_size(product.package_size, product.package_unit),
                "Desconto": discount,
                "Link": product.url,
                "Destaque": highlight,
            }
        )

    return pd.DataFrame(rows)


def _render_table(
    products: list[Product],
    best_overall: Product | None,
    results: list[ChainResult],
    termo: str,
) -> None:
    groups = group_products(products)
    group_bests: set[tuple[str, str, float, str]] = set()
    for group in groups:
        if len({product.chain for product in group.products}) < 2:
            continue
        best = best_in_group(group)
        if best is not None and best.unit_price is not None:
            group_bests.add(_product_key(best))

    table = _build_table(products, best_overall, group_bests)

    title_col, action_col = st.columns([4, 1], vertical_alignment="bottom")
    with title_col:
        st.subheader("Resultados")
    with action_col:
        _render_download(table, termo)

    st.caption(
        "Ordenado pelo melhor preço por conteúdo da embalagem. "
        "Itens sem tamanho identificado aparecem no fim."
    )
    st.dataframe(
        table,
        hide_index=True,
        width="stretch",
        height=460,
        column_config={
            "Produto": st.column_config.TextColumn("Produto", width="large"),
            "Rede": st.column_config.TextColumn("Rede", width="medium"),
            "Preço": st.column_config.NumberColumn("Preço", format="R$ %.2f"),
            "Tamanho": st.column_config.TextColumn("Tamanho"),
            "Desconto": st.column_config.TextColumn("Desconto", width="small"),
            "Link": st.column_config.LinkColumn("Link", display_text="Abrir"),
            "Destaque": st.column_config.TextColumn("Destaque", width="medium"),
        },
        alt="Tabela de preços por rede, ordenada pelo preço por unidade.",
    )

    similar = sum(1 for group in groups if group.similar and len(group.products) > 1)
    if similar:
        st.caption(
            f"{similar} grupo(s) usam correspondência aproximada de nome. "
            "Confira o produto antes de comprar."
        )


def _render_download(table: pd.DataFrame, termo: str) -> None:
    csv = table.to_csv(sep=";", index=False, decimal=",", na_rep="")
    safe_term = "".join(
        char if char.isalnum() else "-" for char in termo.lower()
    ).strip("-")
    filename = f"radar-preco-{safe_term or 'busca'}-{datetime.now():%Y%m%d}.csv"
    st.download_button(
        "Exportar CSV",
        data=csv.encode("utf-8-sig"),
        file_name=filename,
        mime="text/csv",
        width="stretch",
    )


def _render_errors(results: list[ChainResult]) -> None:
    errors = [result for result in results if result.error]
    if not errors:
        return
    with st.expander(f"Falhas em {len(errors)} rede(s)"):
        for result in errors:
            st.write(f"**{result.chain}:** {result.error}")


def _render_sources(results: list[ChainResult], summary: MarketSummary) -> None:
    with st.expander("Fontes e qualidade dos dados"):
        rows = [
            {
                "Rede": result.chain,
                "Itens": len(result.products),
                "Tempo (ms)": result.elapsed_ms,
                "Status": result.error or "OK",
            }
            for result in results
        ]
        st.dataframe(
            pd.DataFrame(rows),
            hide_index=True,
            width="stretch",
            column_config={
                "Rede": st.column_config.TextColumn("Rede"),
                "Itens": st.column_config.NumberColumn("Itens", format="%d"),
                "Tempo (ms)": st.column_config.NumberColumn("Tempo (ms)", format="%d"),
                "Status": st.column_config.TextColumn("Status"),
            },
            alt="Tabela de status da coleta por rede.",
        )
        notes = [
            (
                "Fontes regionais desligadas"
                if not config.ENABLE_REVERSE_API
                else "Fontes regionais habilitadas"
            ),
            f"{summary.comparable_products} itens comparáveis",
        ]
        if summary.missing_size:
            notes.append(f"{summary.missing_size} sem tamanho")
        if summary.similar_groups:
            notes.append(f"{summary.similar_groups} grupos aproximados")
        st.caption(" · ".join(notes))


def _render_footer(summary: MarketSummary | None) -> None:
    collected = "—"
    if summary is not None and summary.collected_at is not None:
        collected = summary.collected_at.astimezone().strftime("%d/%m/%Y %H:%M")
    st.caption(
        "Preço de catálogo público; pode variar por loja/CEP. Não inclui preço de "
        f"clube ou fidelidade. Coletado em {collected}. Projeto não afiliado às redes."
    )


def _render_empty(results: list[ChainResult]) -> None:
    with st.container(border=True):
        st.subheader("Nenhum resultado")
        st.write("Tente um termo mais genérico ou marque mais redes.")
        st.markdown("`leite` · `arroz` · `detergente` · `café`")
    _render_errors(results)
    _render_footer(None)


def _render_results(results: list[ChainResult], termo: str) -> None:
    products = [product for result in results for product in result.products]
    if not products:
        _render_empty(results)
        return

    groups = group_products(products)
    summary = build_market_summary(results, products, groups)
    ranking = rank(results)

    _render_kpis(ranking, summary)

    best_group = reference_group(groups, ranking.best_overall)
    comparison = chain_comparison(best_group)
    _render_reference(ranking.best_overall, groups)
    _render_market_read(ranking, summary, comparison)
    _render_table(products, ranking.best_overall, results, termo)
    _render_sources(results, summary)
    _render_footer(summary)


def main() -> None:
    _inject_styles()
    with st.container(key="app"):
        _render_header()
        _render_search()

        query = st.session_state.get("query")
        if not query:
            _render_initial()
            return

        with st.spinner("Consultando redes públicas..."):
            results = buscar(query["termo"], query["redes"], query["reverse"])

        _render_results(results, query["termo"])


if __name__ == "__main__":
    main()
