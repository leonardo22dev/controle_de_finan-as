"""Regras de negócio: transforma intenções em ações no banco e redige a resposta.

Toda resposta enviada ao usuário nasce aqui, a partir de dados lidos do banco —
o modelo nunca gera números.
"""

from datetime import date, timedelta
from zoneinfo import ZoneInfo

from . import db, lancamentos, orcamento
from .ai import interpretar
from .config import TIMEZONE
from .fmt import barra, brl, data_extenso, reais_para_centavos

AJUDA = """Oi! Sou seu controle de gastos. É só falar naturalmente:

*Registrar*
· gastei 45 no mercado
· almoço 32
· paguei 120 de luz ontem
· recebi 3000 de salário

*Cartão e parcelas*
· comprei geladeira 1200 em 12x no cartão
· tênis 300 no crédito
· almoço 32 em dinheiro

*Consultar*
· quanto gastei esse mês?
· quanto foi de transporte?
· qual meu saldo?
· como está minha fatura?
· como está meu orçamento?

*Corrigir*
· apaga o último
· meus últimos gastos

Pode mandar vários de uma vez: _"gastei 30 no almoço e 15 no uber"_."""


def hoje_local() -> date:
    from datetime import datetime

    return datetime.now(ZoneInfo(TIMEZONE)).date()


# --------------------------------------------------------------------------
# Períodos
# --------------------------------------------------------------------------

def resolver_periodo(periodo: str, hoje: date) -> tuple[str, str, str]:
    """Devolve (data_inicio, data_fim, rótulo legível)."""
    if periodo == "hoje":
        return hoje.isoformat(), hoje.isoformat(), "hoje"

    if periodo == "ontem":
        d = hoje - timedelta(days=1)
        return d.isoformat(), d.isoformat(), "ontem"

    if periodo == "semana":
        inicio = hoje - timedelta(days=hoje.weekday())  # segunda-feira
        return inicio.isoformat(), hoje.isoformat(), "esta semana"

    if periodo == "mes":
        inicio = hoje.replace(day=1)
        return inicio.isoformat(), hoje.isoformat(), "este mês"

    if periodo == "mes_passado":
        fim = hoje.replace(day=1) - timedelta(days=1)
        inicio = fim.replace(day=1)
        return inicio.isoformat(), fim.isoformat(), "o mês passado"

    if periodo == "ano":
        return hoje.replace(month=1, day=1).isoformat(), hoje.isoformat(), "este ano"

    return "1900-01-01", hoje.isoformat(), "todo o período"


# --------------------------------------------------------------------------
# Handlers por intenção
# --------------------------------------------------------------------------

def _resolver_conta(usuario_id: int, dica) -> int | None:
    """Traduz a dica do interpretador ('cartao', 'dinheiro', 'Nubank') num id.

    Com mais de um cartão cadastrado, pega o primeiro — resolver ambiguidade
    exigiria perguntar de volta, e numa conversa isso custa mais do que
    acertar quase sempre. Quem tem dois cartões escreve o nome.
    """
    if not dica or dica == "nenhuma":
        return None

    contas = db.listar_contas(usuario_id)
    if not contas:
        return None

    for c in contas:                       # por tipo: "no cartão"
        if c["tipo"] == dica:
            return c["id"]

    alvo = str(dica).strip().lower()       # por nome: "no Nubank"
    for c in contas:
        if alvo in c["nome"].lower():
            return c["id"]

    return None


def _alerta_orcamento(usuario_id: int, categoria: str, hoje: date) -> str:
    """Linha de aviso quando a categoria está perto do limite ou passou dele."""
    inicio = hoje.replace(day=1).isoformat()
    for s in orcamento.situacao(usuario_id, inicio, hoje.isoformat()):
        if s["categoria"] != categoria:
            continue
        if s["estourou"]:
            return (
                f"\n⚠️ *Orçamento de {s['rotulo']} estourou*: "
                f"{brl(s['gasto'])} de {brl(s['limite'])} "
                f"({brl(-s['restante'])} acima)"
            )
        if s["alerta"]:
            return (
                f"\n⚠️ *Orçamento de {s['rotulo']}*: {brl(s['gasto'])} de "
                f"{brl(s['limite'])} — restam {brl(s['restante'])}"
            )
    return ""


def _registrar(usuario_id: int, tipo: str, args: dict, bruto: str, hoje: date) -> str:
    try:
        valor = float(args["valor"])
    except (TypeError, ValueError, KeyError):
        return "Não consegui identificar o valor. Tenta assim: _gastei 45 no mercado_"

    if valor <= 0:
        return "O valor precisa ser maior que zero."

    centavos = reais_para_centavos(valor)
    categoria = args.get("categoria", "outros")
    descricao = (args.get("descricao") or "").strip() or "sem descrição"
    ocorrido = args.get("data") or hoje.isoformat()

    try:
        data_lanc = date.fromisoformat(ocorrido)
    except ValueError:
        data_lanc = hoje

    try:
        parcelas = max(1, int(args.get("parcelas") or 1))
    except (TypeError, ValueError):
        parcelas = 1

    conta_id = _resolver_conta(usuario_id, args.get("conta"))

    try:
        ids = lancamentos.registrar(
            usuario_id, tipo, centavos, categoria, descricao, data_lanc,
            conta_id=conta_id, parcelas=parcelas, mensagem_bruta=bruto,
        )
    except ValueError as e:
        return f"Não consegui registrar: {e}"

    rotulo = db.ROTULOS.get(categoria, categoria.title())
    icone = "💸" if tipo == "gasto" else "💰"
    quando = "hoje" if data_lanc == hoje else data_extenso(data_lanc)

    primeiro = db.obter_lancamento(ids[0], usuario_id)
    onde = ""
    if conta_id is not None:
        conta = db.obter_conta(conta_id, usuario_id)
        if conta is not None:
            onde = f" · {conta['nome']}"

    if parcelas > 1:
        linha = (
            f"{icone} {brl(centavos)} em {parcelas}x de "
            f"{brl(primeiro['valor_centavos'])} · {rotulo} — {descricao}{onde}"
        )
        if primeiro["fatura_em"]:
            vence = date.fromisoformat(primeiro["fatura_em"])
            ultima = db.obter_lancamento(ids[-1], usuario_id)
            fim = date.fromisoformat(ultima["fatura_em"])
            linha += (
                f"\n_Da fatura que vence {data_extenso(vence, hoje)} "
                f"até {data_extenso(fim, hoje)}_"
            )
    else:
        linha = f"{icone} {brl(centavos)} · {rotulo} — {descricao} ({quando}){onde}"
        if primeiro["fatura_em"]:
            vence = date.fromisoformat(primeiro["fatura_em"])
            linha += f"\n_Entra na fatura que vence {data_extenso(vence, hoje)}_"

    if tipo == "gasto":
        linha += _alerta_orcamento(usuario_id, categoria, hoje)

    return linha


def _consultar(usuario_id: int, args: dict, hoje: date) -> str:
    periodo = args.get("periodo", "mes")
    categoria = args.get("categoria", "todas")
    inicio, fim, rotulo_periodo = resolver_periodo(periodo, hoje)

    if categoria != "todas":
        total = db.total_periodo(usuario_id, "gasto", inicio, fim, categoria)
        nome = db.ROTULOS.get(categoria, categoria.title())
        if total == 0:
            return f"Nenhum gasto com *{nome}* {rotulo_periodo}."
        return f"*{nome}* {rotulo_periodo}: {brl(total)}"

    linhas = db.total_por_categoria(usuario_id, "gasto", inicio, fim)
    if not linhas:
        return f"Nenhum gasto registrado {rotulo_periodo}."

    total = sum(l["total"] for l in linhas)
    partes = [f"*Gastos {rotulo_periodo}: {brl(total)}*", ""]

    for l in linhas:
        nome = db.ROTULOS.get(l["categoria"], l["categoria"].title())
        fracao = l["total"] / total if total else 0
        partes.append(
            f"{barra(fracao)} {brl(l['total'])}\n"
            f"    {nome} · {l['qtd']}x · {fracao * 100:.0f}%"
        )

    receitas = db.total_periodo(usuario_id, "receita", inicio, fim)
    if receitas:
        saldo = receitas - total
        sinal = "🟢" if saldo >= 0 else "🔴"
        partes.append("")
        partes.append(f"Entradas: {brl(receitas)}")
        partes.append(f"{sinal} Saldo: {brl(saldo)}")

    return "\n".join(partes)


def _listar(usuario_id: int, args: dict) -> str:
    try:
        qtd = int(args.get("quantidade", 10))
    except (TypeError, ValueError):
        qtd = 10
    qtd = max(1, min(30, qtd))

    linhas = db.listar_recentes(usuario_id, qtd)
    if not linhas:
        return "Você ainda não tem nenhum lançamento."

    partes = [f"*Últimos {len(linhas)} lançamentos*", ""]
    for l in linhas:
        icone = "💸" if l["tipo"] == "gasto" else "💰"
        nome = db.ROTULOS.get(l["categoria"], l["categoria"].title())
        try:
            quando = data_extenso(date.fromisoformat(l["ocorrido_em"]))
        except ValueError:
            quando = l["ocorrido_em"]
        partes.append(f"{icone} {brl(l['valor_centavos'])} · {nome}")
        partes.append(f"    {l['descricao']} — {quando}")

    return "\n".join(partes)


def _apagar(usuario_id: int) -> str:
    linha = db.apagar_ultimo(usuario_id)
    if linha is None:
        return "Não há nada para apagar."
    nome = db.ROTULOS.get(linha["categoria"], linha["categoria"].title())
    return f"🗑️ Apagado: {brl(linha['valor_centavos'])} · {nome} — {linha['descricao']}"


def _ajuda(args: dict) -> str:
    motivo = args.get("motivo", "pedido_de_ajuda")
    if motivo == "saudacao":
        return "Oi! 👋\n\n" + AJUDA
    if motivo == "nao_entendi":
        return "Não entendi essa. 🤔\n\n" + AJUDA
    return AJUDA


def _saldo(usuario_id: int) -> str:
    contas = db.listar_contas(usuario_id)
    if not contas:
        return (
            "Você ainda não cadastrou nenhuma conta.\n"
            "No CLI: `/conta nova Nubank corrente 1000`"
        )

    partes = ["*Saldo das contas*", ""]
    total_liquido = 0

    for c in contas:
        saldo = db.saldo_conta(c["id"], usuario_id)
        if c["tipo"] == "cartao":
            # Em cartão o saldo é negativo: é dívida, não dinheiro disponível.
            divida = -saldo
            if divida > 0:
                partes.append(f"💳 {c['nome']} · devendo {brl(divida)}")
            else:
                partes.append(f"💳 {c['nome']} · sem dívida")
        else:
            icone = "💵" if c["tipo"] == "dinheiro" else "🏦"
            partes.append(f"{icone} {c['nome']} · {brl(saldo)}")
            total_liquido += saldo

    partes.append("")
    partes.append(f"_Disponível (fora o cartão): {brl(total_liquido)}_")
    return "\n".join(partes)


def _faturas(usuario_id: int, hoje: date | None = None) -> str:
    hoje = hoje or hoje_local()
    cartoes = [c for c in db.listar_contas(usuario_id) if c["tipo"] == "cartao"]
    if not cartoes:
        return (
            "Você ainda não cadastrou nenhum cartão.\n"
            "No CLI: `/conta nova Nubank cartao 0 10 17` "
            "(fecha dia 10, vence dia 17)"
        )

    partes = ["*Faturas em aberto*", ""]
    achou = False

    for c in cartoes:
        abertas = db.faturas_em_aberto(usuario_id, c["id"])
        if not abertas:
            partes.append(f"💳 {c['nome']} · nada em aberto")
            continue
        achou = True
        partes.append(f"💳 *{c['nome']}*")
        for f in abertas:
            vence = date.fromisoformat(f["fatura_em"])
            linha = (
                f"    vence {data_extenso(vence, hoje)}: {brl(f['total'])}"
                f" · {f['qtd']} compra(s)"
            )
            # Só com pagamento parcial: "faltam 500 de 500" é ruído.
            if f["restante"] < f["total"]:
                linha += f" · faltam {brl(f['restante'])}"
            partes.append(linha)
        partes.append("")

    if achou:
        partes.append("_Para quitar, no CLI: `/pagar <cartão> <vencimento>`_")
    return "\n".join(partes).rstrip()


def _orcamento(usuario_id: int, hoje: date) -> str:
    inicio = hoje.replace(day=1).isoformat()
    situacao = orcamento.situacao(usuario_id, inicio, hoje.isoformat())

    if not situacao:
        return (
            "Você ainda não definiu nenhum *orçamento*.\n"
            "No CLI: `/orcamento mercado 1000` — aí eu te aviso "
            "quando chegar perto do limite."
        )

    partes = ["*Orçamento do mês*", ""]
    for s in situacao:
        if s["estourou"]:
            marca = "🔴"
        elif s["alerta"]:
            marca = "🟡"
        else:
            marca = "🟢"
        partes.append(
            f"{marca} {barra(min(s['fracao'], 1.0))} {s['fracao'] * 100:.0f}%"
        )
        partes.append(
            f"    {s['rotulo']} · {brl(s['gasto'])} de {brl(s['limite'])}"
        )
        if s["estourou"]:
            partes.append(f"    estourou em {brl(-s['restante'])}")
        else:
            partes.append(f"    restam {brl(s['restante'])}")

    return "\n".join(partes)


# --------------------------------------------------------------------------
# Ponto de entrada
# --------------------------------------------------------------------------

def processar(usuario_id: int, mensagem: str, hoje: date | None = None) -> str:
    """Interpreta a mensagem, aplica os efeitos e devolve o texto de resposta."""
    hoje = hoje or hoje_local()

    # Antes de responder qualquer coisa, põe em dia as contas fixas que já
    # venceram. É idempotente, então roda a cada mensagem sem duplicar — e
    # garante que o total do mês já inclui o aluguel mesmo que a pessoa nunca
    # tenha aberto o app desde o dia 5.
    lancamentos.materializar_recorrencias(usuario_id, hoje)

    # Comando de configuração (`/conta`, `/pagar`, ...) nunca passa pelo
    # interpretador: "/conta nova Nubank corrente 1000" viraria um gasto de
    # R$ 1.000. Import local porque `comandos` também importa este módulo.
    from . import comandos

    resposta_comando = comandos.executar(usuario_id, mensagem, hoje)
    if resposta_comando is not None:
        return resposta_comando

    chamadas = interpretar(mensagem, hoje)

    respostas: list[str] = []
    houve_registro = False

    for nome, args in chamadas:
        if nome == "registrar_gasto":
            respostas.append(_registrar(usuario_id, "gasto", args, mensagem, hoje))
            houve_registro = True
        elif nome == "registrar_receita":
            respostas.append(_registrar(usuario_id, "receita", args, mensagem, hoje))
            houve_registro = True
        elif nome == "consultar":
            respostas.append(_consultar(usuario_id, args, hoje))
        elif nome == "listar_ultimos":
            respostas.append(_listar(usuario_id, args))
        elif nome == "apagar_ultimo":
            respostas.append(_apagar(usuario_id))
        elif nome == "ver_saldo":
            respostas.append(_saldo(usuario_id))
        elif nome == "ver_faturas":
            respostas.append(_faturas(usuario_id, hoje))
        elif nome == "ver_orcamento":
            respostas.append(_orcamento(usuario_id, hoje))
        else:
            respostas.append(_ajuda(args))

    # Depois de registrar, mostra o acumulado do mês — o dado que a pessoa
    # realmente quer saber depois de anotar um gasto.
    if houve_registro:
        inicio = hoje.replace(day=1).isoformat()
        total_mes = db.total_periodo(usuario_id, "gasto", inicio, hoje.isoformat())
        respostas.append(f"\n_Total do mês: {brl(total_mes)}_")

    return "\n".join(respostas)
