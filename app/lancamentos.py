"""Camada de serviço: compõe `regras` + `db` para criar lançamentos.

O `db.py` guarda; o `regras.py` calcula; aqui os dois se encontram. Toda
criação de lançamento passa por este módulo, para que cartão e parcela sigam a
mesma regra venham de onde vierem (bot, CLI, API).
"""

import uuid
from datetime import date
from typing import Optional

from . import db, regras


def registrar(
    usuario_id: int,
    tipo: str,
    valor_centavos: int,
    categoria: str,
    descricao: str,
    ocorrido_em: date,
    conta_id: Optional[int] = None,
    parcelas: int = 1,
    mensagem_bruta: str = "",
    recorrencia_id: Optional[int] = None,
) -> list[int]:
    """Cria o lançamento (ou as parcelas dele) e devolve os ids criados.

    Em cartão de crédito, cada parcela cai na fatura do seu mês e a
    **competência** (`ocorrido_em`) anda junto. Sem isso, um parcelamento de
    R$ 300 em 3x apareceria inteiro no mês da compra e o relatório mentiria.
    """
    if parcelas < 1:
        raise ValueError("parcelas precisa ser pelo menos 1")

    conta = None
    if conta_id is not None:
        # Escopo do dono: id de conta vindo de fora nunca é confiável.
        conta = db.obter_conta(conta_id, usuario_id)
        if conta is None:
            raise ValueError(
                f"conta {conta_id} não existe ou não é deste usuário"
            )

    eh_cartao = conta is not None and conta["tipo"] == "cartao"
    valores = regras.dividir_parcelas(valor_centavos, parcelas)
    grupo = uuid.uuid4().hex if parcelas > 1 else None

    ids: list[int] = []
    for i, valor in enumerate(valores):
        competencia = regras.somar_meses_data(ocorrido_em, i)

        fatura = None
        if eh_cartao:
            fatura = regras.vencimento_da_fatura(
                competencia,
                conta["dia_fechamento"],
                conta["dia_vencimento"],
            ).isoformat()

        ids.append(
            db.inserir_lancamento(
                usuario_id,
                tipo,
                valor,
                categoria,
                descricao,
                competencia.isoformat(),
                mensagem_bruta,
                conta_id=conta_id,
                fatura_em=fatura,
                parcela_grupo=grupo,
                parcela_num=(i + 1) if parcelas > 1 else None,
                parcela_total=parcelas if parcelas > 1 else None,
                recorrencia_id=recorrencia_id,
            )
        )

    return ids


def transferir(
    usuario_id: int,
    valor_centavos: int,
    conta_origem_id: int,
    conta_destino_id: int,
    ocorrido_em: date,
    descricao: str = "transferência",
    fatura_em: Optional[str] = None,
    mensagem_bruta: str = "",
) -> int:
    """Move dinheiro entre duas contas do mesmo dono.

    Uma linha só, com origem e destino — e não duas linhas espelhadas: assim
    apagar ou corrigir funciona como unidade, sem risco de deixar meia
    transferência no banco.

    Transferência não é gasto nem receita. Os relatórios filtram por
    `tipo = 'gasto'`, então ela nunca polui o resumo por categoria.
    """
    # Aqui, e nao em `pagar_fatura`, para valer para todo chamador. Um float
    # gravado faz `fmt.brl` estourar em /fatura, /ultimos e na confirmacao ate
    # alguem consertar a linha na mao; o PWA ja recusa do mesmo jeito.
    if not isinstance(valor_centavos, int) or valor_centavos <= 0:
        raise ValueError("valor da transferência precisa ser maior que zero")

    if conta_origem_id == conta_destino_id:
        raise ValueError("origem e destino não podem ser a mesma conta")

    for conta_id in (conta_origem_id, conta_destino_id):
        if db.obter_conta(conta_id, usuario_id) is None:
            raise ValueError(
                f"conta {conta_id} não existe ou não é deste usuário"
            )

    return db.inserir_lancamento(
        usuario_id,
        "transferencia",
        valor_centavos,
        "transferencia",
        descricao,
        ocorrido_em.isoformat(),
        mensagem_bruta,
        conta_id=conta_origem_id,
        conta_destino_id=conta_destino_id,
        fatura_em=fatura_em,
    )


def pagar_fatura(
    usuario_id: int,
    cartao_id: int,
    conta_origem_id: int,
    fatura_em: str,
    ocorrido_em: date,
    valor_centavos: int | None = None,
) -> int:
    """Quita uma fatura: transferência da conta de origem para o cartão.

    Sem `valor_centavos`, paga o que falta.

    Pagar a fatura **não é uma despesa nova** — as compras já foram lançadas
    nas suas categorias. Se o pagamento virasse um gasto, todo mês seria
    contado em dobro. Por isso é transferência.
    """
    cartao = db.obter_conta(cartao_id, usuario_id)
    if cartao is None:
        raise ValueError(f"cartão {cartao_id} não existe ou não é deste usuário")
    if cartao["tipo"] != "cartao":
        raise ValueError(f"a conta {cartao['nome']!r} não é um cartão de crédito")

    # Sem nada faltando, outro pagamento tiraria dinheiro sem quitar nada.
    if db.fatura_paga(usuario_id, cartao_id, fatura_em):
        raise ValueError(f"a fatura de {fatura_em} já foi paga")

    if db.total_fatura(usuario_id, cartao_id, fatura_em) <= 0:
        raise ValueError(f"não há fatura com vencimento em {fatura_em} para pagar")

    # `is None` e não `or`: zero informado tem de ser recusado, não virar o
    # restante.
    if valor_centavos is None:
        valor_centavos = db.restante_da_fatura(usuario_id, cartao_id, fatura_em)

    return transferir(
        usuario_id,
        valor_centavos,
        conta_origem_id,
        cartao_id,
        ocorrido_em,
        descricao=f"pagamento da fatura de {fatura_em}",
        fatura_em=fatura_em,
    )


def materializar_recorrencias(usuario_id: int, ate: date) -> list[int]:
    """Cria os lançamentos das contas fixas que já venceram até `ate`.

    **Idempotente por construção, inclusive depois de uma falha.** Cada
    recorrência guarda a última *competência* (AAAA-MM) materializada, e a
    próxima execução começa no mês seguinte — mas o marcador sozinho não basta,
    porque ele e o lançamento são dois writes separados. Antes de criar
    qualquer mês, perguntamos ao banco se aquele mês já está lá. Então nem um
    marcador atrasado nem uma execução interrompida lançam o aluguel em dobro.

    Chamar isto é barato e seguro: pode rodar a cada mensagem do bot, a cada
    abertura do app, ou num agendador.
    """
    criados: list[int] = []

    for r in db.listar_recorrencias(usuario_id, apenas_ativas=True):
        inicio = date.fromisoformat(r["inicio_em"])
        fim = date.fromisoformat(r["fim_em"]) if r["fim_em"] else None

        if r["ultima_competencia"]:
            ano, mes = (int(x) for x in r["ultima_competencia"].split("-"))
            ano, mes = regras.somar_meses(ano, mes, 1)
        else:
            ano, mes = inicio.year, inicio.month

        while (ano, mes) <= (ate.year, ate.month):
            dia = regras.dia_valido(ano, mes, r["dia_do_mes"])
            vence = date(ano, mes, dia)

            # Ainda não chegou o dia: não lança adiantado.
            if vence > ate:
                break
            # Passou da data de término: a recorrência acabou.
            if fim is not None and vence > fim:
                break

            # A idempotência NÃO pode depender só do marcador. `registrar()`
            # grava e commita cada mês na hora; o marcador anda num segundo
            # write. Uma exceção entre os dois deixava o mês gravado e
            # "pendente" ao mesmo tempo, e a execução seguinte lançava o
            # aluguel de novo — com o bot chamando isto a cada mensagem.
            # Perguntar ao banco o que já está lá é o que torna a promessa do
            # docstring verdadeira sob falha, e não só no caminho feliz.
            if vence >= inicio and not db.existe_lancamento_de_recorrencia(
                r["id"], usuario_id, vence.isoformat()
            ):
                criados.extend(
                    registrar(
                        usuario_id,
                        r["tipo"],
                        r["valor_centavos"],
                        r["categoria"],
                        r["descricao"],
                        vence,
                        conta_id=r["conta_id"],
                        recorrencia_id=r["id"],
                        mensagem_bruta="(conta fixa)",
                    )
                )

            # O marcador anda junto com o mês, não depois do laço inteiro:
            # assim ele nunca descreve um estado que não existe no banco.
            db.marcar_competencia(r["id"], usuario_id, f"{ano:04d}-{mes:02d}")
            ano, mes = regras.somar_meses(ano, mes, 1)

    return criados


def editar(
    usuario_id: int,
    lancamento_id: int,
    valor_centavos: Optional[int] = None,
    categoria: Optional[str] = None,
    descricao: Optional[str] = None,
    ocorrido_em: Optional[date] = None,
    conta_id: Optional[int] = None,
) -> bool:
    """Corrige um lançamento já gravado. `None` significa "não mexe neste campo".

    Mudar a data ou a conta **recalcula a fatura**: uma compra corrigida de 5
    para 15 de março muda de fatura, e mover um gasto do cartão para a conta
    corrente deixa de ter fatura nenhuma. Sem esse recálculo, o lançamento
    ficaria preso numa fatura à qual não pertence mais.

    **Transferência é exceção**, porque ali `fatura_em` significa outra coisa:
    qual fatura aquele pagamento quita. Esse vínculo é escolhido por quem pagou,
    não deduzido da data, então corrigir a data ou a origem do pagamento não o
    desfaz.
    """
    atual = db.obter_lancamento(lancamento_id, usuario_id)
    if atual is None:
        raise ValueError(
            f"lançamento {lancamento_id} não existe ou não é deste usuário"
        )

    if valor_centavos is not None and valor_centavos <= 0:
        raise ValueError("o valor precisa ser maior que zero")

    campos: dict = {}
    if valor_centavos is not None:
        campos["valor_centavos"] = valor_centavos
    if categoria is not None:
        campos["categoria"] = categoria
    if descricao is not None:
        campos["descricao"] = descricao
    if ocorrido_em is not None:
        campos["ocorrido_em"] = ocorrido_em.isoformat()
    if conta_id is not None:
        if db.obter_conta(conta_id, usuario_id) is None:
            raise ValueError(
                f"conta {conta_id} não existe ou não é deste usuário"
            )
        campos["conta_id"] = conta_id

    # Recalcula a fatura se a data ou a conta mudaram — mas só onde
    # `fatura_em` quer dizer "em que fatura esta compra caiu", que é derivado da
    # data. Numa transferência ele quer dizer "qual fatura este pagamento
    # quita": é escolhido, não derivado, e o `conta_id` da linha é a conta de
    # ORIGEM, que não é cartão. O recálculo zerava esse vínculo — a fatura
    # voltava a constar em aberto com o dinheiro já fora da conta, e
    # `pagar_fatura` deixava pagar de novo, tirando o valor duas vezes.
    if atual["tipo"] != "transferencia" and (
        ocorrido_em is not None or conta_id is not None
    ):
        conta_final_id = conta_id if conta_id is not None else atual["conta_id"]
        data_final = ocorrido_em or date.fromisoformat(atual["ocorrido_em"])

        campos["fatura_em"] = None
        if conta_final_id is not None:
            conta = db.obter_conta(conta_final_id, usuario_id)
            if conta is not None and conta["tipo"] == "cartao":
                campos["fatura_em"] = regras.vencimento_da_fatura(
                    data_final,
                    conta["dia_fechamento"],
                    conta["dia_vencimento"],
                ).isoformat()

    # Encolher o devido abaixo do que já foi pago, não: a sobra não é modelada
    # e o dinheiro sumiria dos registros. O teste não é "está coberta" porque
    # uma compra nova reabre a fatura sem devolver o pagamento. Só conta o que
    # diminui o devido: pagar a mais é permitido, e a sobra que já existe não
    # pode travar a descrição. A conta é comparada à parte porque dois cartões
    # podem vencer no mesmo dia, e aí a `fatura_em` não muda.
    if atual["tipo"] == "gasto" and atual["fatura_em"]:
        sai = any(
            chave in campos and campos[chave] != atual[chave]
            for chave in ("fatura_em", "conta_id")
        )
        fica = 0 if sai else campos.get("valor_centavos", atual["valor_centavos"])
        fatura = (usuario_id, atual["conta_id"], atual["fatura_em"])
        devido = db.total_fatura(*fatura) - atual["valor_centavos"] + fica
        if fica < atual["valor_centavos"] and db.pago_da_fatura(*fatura) > devido:
            raise ValueError(
                "essa fatura já tem pagamento: apague o pagamento antes de tirar "
                "dinheiro dela"
            )

    return db.atualizar_lancamento(lancamento_id, usuario_id, campos)


def apagar_parcelamento(usuario_id: int, parcela_grupo: str) -> int:
    """Apaga o parcelamento inteiro. Devolve quantas parcelas saíram.

    Apagar uma parcela de doze deixaria onze órfãs e um total errado nos meses
    seguintes — por isso o grupo some junto.
    """
    return db.apagar_grupo_parcelas(usuario_id, parcela_grupo)
