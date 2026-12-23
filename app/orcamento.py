"""Situação dos orçamentos por categoria."""

from . import db

# A partir de quanto a pessoa precisa ser avisada. 80% é cedo o bastante para
# dar tempo de mudar de comportamento no mês, e tarde o bastante para não virar
# ruído todo começo de mês.
LIMIAR_ALERTA = 0.8


def situacao(usuario_id: int, inicio: str, fim: str) -> list[dict]:
    """Como está cada orçamento no período.

    Só aparecem categorias que têm orçamento definido — o resto não tem limite
    para comparar. Transferência nunca entra: `total_periodo` filtra por
    `tipo = 'gasto'`, então mover dinheiro entre contas não consome orçamento.
    """
    linhas = []
    for o in db.listar_orcamentos(usuario_id):
        limite = o["limite_centavos"]
        gasto = db.total_periodo(
            usuario_id, "gasto", inicio, fim, o["categoria"]
        )
        fracao = gasto / limite if limite else 0.0

        linhas.append({
            "categoria": o["categoria"],
            "rotulo": db.ROTULOS.get(o["categoria"], o["categoria"].title()),
            "limite": limite,
            "gasto": gasto,
            "restante": limite - gasto,
            "fracao": fracao,
            "alerta": fracao >= LIMIAR_ALERTA,
            "estourou": gasto > limite,
        })

    linhas.sort(key=lambda x: x["fracao"], reverse=True)
    return linhas
