"""Comandos de configuração — o que não cabe numa conversa.

Criar conta, cadastrar cartão, definir orçamento e quitar fatura são tarefas de
*ajuste*, não de registro diário. Tentar adivinhar isso de linguagem natural
custa erro caro (uma conta criada errada atrapalha todo o histórico), então
aqui é explícito: começa com `/`.

Fica separado do CLI de propósito: o WhatsApp pode chamar `executar()` igual,
sem duplicar nada.
"""

from datetime import date
from typing import Optional

from . import brain, db, lancamentos, parser_local
from .fmt import brl

AJUDA_COMANDOS = """*Comandos de configuração*

*Contas*
· `/contas` — saldo de cada conta
· `/conta nova <nome> <tipo> [saldo]` — tipos: corrente, dinheiro, poupanca
· `/conta nova <nome> cartao <saldo> <fechamento> <vencimento>`
   ex.: `/conta nova Nubank cartao 0 10 17` (fecha dia 10, vence dia 17)
· `/conta arquivar <nome>`

*Cartão*
· `/faturas` — faturas em aberto
· `/pagar <cartão> <vencimento> <conta de origem>`
   ex.: `/pagar Nubank 2026-04-17 Itau`

*Orçamento*
· `/orcamento` — como está cada limite
· `/orcamento <categoria> <limite>` — ex.: `/orcamento mercado 1000`
· `/orcamento remover <categoria>`

*Contas fixas*
· `/fixas` — o que se repete todo mês
· `/fixa nova <descrição> <valor> <categoria> <dia> [conta]`
   ex.: `/fixa nova aluguel 1500 moradia 5 Nubank`
· `/fixa pausar <descrição>`

*Correções*
· `/corrigir <id> valor=54,90 categoria=lazer`
· `/apagar <id>`
· `/ultimos` — ver os ids"""


def _centavos(texto: str) -> Optional[int]:
    """'1000' -> 100000 · '50,75' -> 5075 · '1.000,50' -> 100050"""
    valores = parser_local.extrair_valores(texto)
    if not valores:
        return None
    return int(round(valores[0] * 100))


def _conta_por_nome(usuario_id: int, nome: str) -> Optional[db.sqlite3.Row]:
    alvo = nome.strip().lower()
    for c in db.listar_contas(usuario_id, incluir_arquivadas=True):
        if c["nome"].lower() == alvo:
            return c
    for c in db.listar_contas(usuario_id, incluir_arquivadas=True):
        if alvo in c["nome"].lower():
            return c
    return None


# --------------------------------------------------------------------------
# Contas
# --------------------------------------------------------------------------

def _cmd_contas(usuario_id: int) -> str:
    if not db.listar_contas(usuario_id):
        return (
            "Você ainda não tem nenhuma conta cadastrada.\n"
            "Comece por `/conta nova Nubank corrente 1000`."
        )
    return brain._saldo(usuario_id)


def _cmd_conta(usuario_id: int, args: list[str]) -> str:
    if not args:
        return "Use `/conta nova <nome> <tipo> [saldo]` ou `/conta arquivar <nome>`."

    acao = args[0].lower()

    if acao == "arquivar":
        if len(args) < 2:
            return "Use `/conta arquivar <nome>`."
        conta = _conta_por_nome(usuario_id, " ".join(args[1:]))
        if conta is None:
            return f"Não achei a conta {' '.join(args[1:])!r}."
        db.arquivar_conta(conta["id"], usuario_id)
        return f"📦 Conta *{conta['nome']}* arquivada (o histórico fica)."

    if acao != "nova":
        return "Use `/conta nova <nome> <tipo> [saldo]` ou `/conta arquivar <nome>`."

    if len(args) < 3:
        return (
            "Faltou o tipo. Use `/conta nova <nome> <tipo> [saldo]`.\n"
            f"Tipos: {', '.join(db.TIPOS_CONTA)}."
        )

    nome, tipo = args[1], args[2].lower()

    if tipo not in db.TIPOS_CONTA:
        return (
            f"Não conheço o tipo de conta {tipo!r}.\n"
            f"Use um destes: {', '.join(db.TIPOS_CONTA)}."
        )

    saldo = _centavos(args[3]) if len(args) > 3 else 0
    saldo = 0 if saldo is None else saldo

    fechamento = vencimento = None
    if tipo == "cartao":
        if len(args) < 6:
            return (
                "Cartão precisa do dia de *fechamento* e do dia de *vencimento*.\n"
                "Ex.: `/conta nova Nubank cartao 0 10 17` — fecha dia 10, "
                "vence dia 17."
            )
        try:
            fechamento, vencimento = int(args[4]), int(args[5])
        except ValueError:
            return "Fechamento e vencimento precisam ser números de 1 a 31."

    try:
        db.criar_conta(
            usuario_id, nome, tipo,
            saldo_inicial_centavos=saldo,
            dia_fechamento=fechamento,
            dia_vencimento=vencimento,
        )
    except ValueError as e:
        return f"Não consegui criar: {e}"
    except db.sqlite3.IntegrityError:
        return f"Você já tem uma conta chamada {nome!r}."

    if tipo == "cartao":
        return (
            f"💳 Cartão *{nome}* criado — fecha dia {fechamento}, "
            f"vence dia {vencimento}."
        )
    return f"🏦 Conta *{nome}* criada com {brl(saldo)}."


# --------------------------------------------------------------------------
# Orçamento
# --------------------------------------------------------------------------

def _cmd_orcamento(usuario_id: int, args: list[str], hoje: date) -> str:
    if not args:
        return brain._orcamento(usuario_id, hoje)

    if args[0].lower() == "remover":
        if len(args) < 2:
            return "Use `/orcamento remover <categoria>`."
        categoria = args[1].lower()
        if db.remover_orcamento(usuario_id, categoria):
            rotulo = db.ROTULOS.get(categoria, categoria.title())
            return f"🗑️ Orçamento de *{rotulo}* removido."
        return f"Não havia orçamento para {categoria!r}."

    if len(args) < 2:
        return "Use `/orcamento <categoria> <limite>` — ex.: `/orcamento mercado 1000`."

    categoria = args[0].lower()
    if categoria not in db.CATEGORIAS_GASTO:
        return (
            f"Não conheço a categoria {categoria!r}.\n"
            f"Use uma destas: {', '.join(db.CATEGORIAS_GASTO)}."
        )

    limite = _centavos(args[1])
    if not limite or limite <= 0:
        return "O limite precisa ser um valor maior que zero."

    db.definir_orcamento(usuario_id, categoria, limite)
    rotulo = db.ROTULOS.get(categoria, categoria.title())
    return f"🎯 Orçamento de *{rotulo}*: {brl(limite)} por mês."


# --------------------------------------------------------------------------
# Contas fixas
# --------------------------------------------------------------------------

def _cmd_fixas(usuario_id: int) -> str:
    fixas = db.listar_recorrencias(usuario_id, apenas_ativas=False)
    if not fixas:
        return (
            "Nenhuma conta fixa cadastrada.\n"
            "Ex.: `/fixa nova aluguel 1500 moradia 5 Nubank`."
        )

    partes = ["*Contas fixas*", ""]
    for f in fixas:
        rotulo = db.ROTULOS.get(f["categoria"], f["categoria"].title())
        marca = "" if f["ativa"] else " _(pausada)_"
        conta = ""
        if f["conta_id"]:
            c = db.obter_conta(f["conta_id"], usuario_id)
            if c:
                conta = f" · {c['nome']}"
        partes.append(
            f"📅 dia {f['dia_do_mes']} · {brl(f['valor_centavos'])} · "
            f"{rotulo} — {f['descricao']}{conta}{marca}"
        )
    return "\n".join(partes)


def _cmd_fixa(usuario_id: int, args: list[str]) -> str:
    if not args:
        return "Use `/fixa nova <descrição> <valor> <categoria> <dia> [conta]`."

    acao = args[0].lower()

    if acao == "pausar":
        if len(args) < 2:
            return "Use `/fixa pausar <descrição>`."
        alvo = " ".join(args[1:]).lower()
        for f in db.listar_recorrencias(usuario_id):
            if alvo in f["descricao"].lower():
                db.pausar_recorrencia(f["id"], usuario_id)
                return f"⏸️ Conta fixa *{f['descricao']}* pausada."
        return f"Não achei conta fixa com {alvo!r}."

    if acao != "nova" or len(args) < 5:
        return (
            "Use `/fixa nova <descrição> <valor> <categoria> <dia> [conta]`.\n"
            "Ex.: `/fixa nova aluguel 1500 moradia 5 Nubank`"
        )

    descricao, categoria = args[1], args[3].lower()

    valor = _centavos(args[2])
    if not valor or valor <= 0:
        return "O valor precisa ser maior que zero."

    if categoria not in db.CATEGORIAS_GASTO:
        return (
            f"Não conheço a categoria {categoria!r}.\n"
            f"Use uma destas: {', '.join(db.CATEGORIAS_GASTO)}."
        )

    try:
        dia = int(args[4])
    except ValueError:
        return "O dia precisa ser um número de 1 a 31."
    if not 1 <= dia <= 31:
        return "O dia precisa estar entre 1 e 31."

    conta_id = None
    if len(args) > 5:
        conta = _conta_por_nome(usuario_id, " ".join(args[5:]))
        if conta is None:
            return f"Não achei a conta {' '.join(args[5:])!r}."
        conta_id = conta["id"]

    # Começa no mês corrente: cadastrar hoje não deve cobrar meses passados.
    hoje = brain.hoje_local()
    from . import regras
    inicio = date(hoje.year, hoje.month, regras.dia_valido(hoje.year, hoje.month, dia))

    db.criar_recorrencia(
        usuario_id, "gasto", valor, categoria, descricao,
        dia_do_mes=dia, inicio_em=inicio.isoformat(), conta_id=conta_id,
    )
    rotulo = db.ROTULOS.get(categoria, categoria.title())
    return (
        f"📅 Conta fixa criada: *{descricao}* — {brl(valor)} · {rotulo}, "
        f"todo dia {dia}."
    )


# --------------------------------------------------------------------------
# Cartão
# --------------------------------------------------------------------------

def _cmd_pagar(usuario_id: int, args: list[str], hoje: date) -> str:
    if len(args) < 2:
        return (
            "Use `/pagar <cartão> <vencimento> <conta de origem>`.\n"
            "Ex.: `/pagar Nubank 2026-04-17 Itau`"
        )

    cartao = _conta_por_nome(usuario_id, args[0])
    if cartao is None:
        return f"Não achei o cartão {args[0]!r}."

    vencimento = args[1]
    try:
        date.fromisoformat(vencimento)
    except ValueError:
        return f"Vencimento precisa estar em AAAA-MM-DD (recebi {vencimento!r})."

    if len(args) > 2:
        origem = _conta_por_nome(usuario_id, " ".join(args[2:]))
        if origem is None:
            return f"Não achei a conta {' '.join(args[2:])!r}."
    else:
        # Sem origem explícita, usa a primeira conta corrente.
        correntes = [
            c for c in db.listar_contas(usuario_id) if c["tipo"] == "corrente"
        ]
        if not correntes:
            return "Diga de qual conta sai o pagamento: `/pagar <cartão> <venc> <conta>`."
        origem = correntes[0]

    try:
        pid = lancamentos.pagar_fatura(
            usuario_id, cartao["id"], origem["id"], vencimento, hoje
        )
    except ValueError as e:
        return f"Não consegui pagar: {e}"

    pago = db.obter_lancamento(pid, usuario_id)
    return (
        f"✅ Fatura de {vencimento} do *{cartao['nome']}* paga: "
        f"{brl(pago['valor_centavos'])} saindo de *{origem['nome']}*.\n"
        f"_Saldo de {origem['nome']}: {brl(db.saldo_conta(origem['id'], usuario_id))}_"
    )


# --------------------------------------------------------------------------
# Correções
# --------------------------------------------------------------------------

CAMPOS_CORRIGIR = {"valor", "categoria", "descricao", "data", "conta"}


def _cmd_corrigir(usuario_id: int, args: list[str]) -> str:
    if len(args) < 2:
        return (
            "Use `/corrigir <id> campo=valor`.\n"
            "Campos: valor, categoria, descricao, data, conta.\n"
            "Ex.: `/corrigir 42 valor=54,90 categoria=lazer`"
        )

    try:
        lancamento_id = int(args[0])
    except ValueError:
        return f"O id precisa ser um número (recebi {args[0]!r}). Veja em `/ultimos`."

    mudancas: dict = {}
    for par in args[1:]:
        if "=" not in par:
            return f"Formato esperado: campo=valor (recebi {par!r})."
        campo, valor = par.split("=", 1)
        campo = campo.strip().lower()

        if campo not in CAMPOS_CORRIGIR:
            return f"Não dá para corrigir {campo!r}. Campos: {', '.join(sorted(CAMPOS_CORRIGIR))}."

        if campo == "valor":
            centavos = _centavos(valor)
            if not centavos:
                return f"Valor inválido: {valor!r}."
            mudancas["valor_centavos"] = centavos
        elif campo == "data":
            try:
                mudancas["ocorrido_em"] = date.fromisoformat(valor)
            except ValueError:
                return f"Data precisa estar em AAAA-MM-DD (recebi {valor!r})."
        elif campo == "conta":
            conta = _conta_por_nome(usuario_id, valor)
            if conta is None:
                return f"Não achei a conta {valor!r}."
            mudancas["conta_id"] = conta["id"]
        else:
            mudancas[campo] = valor

    if not mudancas:
        return "Nada para mudar."

    try:
        lancamentos.editar(usuario_id, lancamento_id, **mudancas)
    except ValueError as e:
        return f"Não consegui corrigir: {e}"

    l = db.obter_lancamento(lancamento_id, usuario_id)
    rotulo = db.ROTULOS.get(l["categoria"], l["categoria"].title())
    return (
        f"✏️ Corrigido: {brl(l['valor_centavos'])} · {rotulo} — "
        f"{l['descricao']} ({l['ocorrido_em']})"
    )


def _cmd_apagar(usuario_id: int, args: list[str]) -> str:
    if not args:
        return "Use `/apagar <id>`. Veja os ids em `/ultimos`."

    try:
        lancamento_id = int(args[0])
    except ValueError:
        return f"O id precisa ser um número (recebi {args[0]!r})."

    alvo = db.obter_lancamento(lancamento_id, usuario_id)
    if alvo is None:
        return f"Não achei o lançamento {lancamento_id}."

    # Apagar uma parcela de doze deixaria onze órfãs — o grupo sai junto.
    if alvo["parcela_grupo"]:
        quantas = lancamentos.apagar_parcelamento(usuario_id, alvo["parcela_grupo"])
        return (
            f"🗑️ Parcelamento apagado inteiro: {quantas} parcelas de "
            f"*{alvo['descricao']}*."
        )

    db.apagar_lancamento(lancamento_id, usuario_id)
    rotulo = db.ROTULOS.get(alvo["categoria"], alvo["categoria"].title())
    return f"🗑️ Apagado: {brl(alvo['valor_centavos'])} · {rotulo} — {alvo['descricao']}"


def _cmd_ultimos(usuario_id: int) -> str:
    linhas = db.listar_recentes(usuario_id, 15)
    if not linhas:
        return "Nenhum lançamento ainda."

    partes = ["*Últimos lançamentos* (id para corrigir/apagar)", ""]
    for l in linhas:
        icone = {"gasto": "💸", "receita": "💰"}.get(l["tipo"], "🔄")
        rotulo = db.ROTULOS.get(l["categoria"], l["categoria"].title())
        parcela = ""
        if l["parcela_num"]:
            parcela = f" ({l['parcela_num']}/{l['parcela_total']})"
        partes.append(
            f"`{l['id']}` {icone} {brl(l['valor_centavos'])} · {rotulo} — "
            f"{l['descricao']}{parcela} · {l['ocorrido_em']}"
        )
    return "\n".join(partes)


# --------------------------------------------------------------------------
# Despachante
# --------------------------------------------------------------------------

def executar(usuario_id: int, linha: str, hoje: Optional[date] = None) -> Optional[str]:
    """Executa o comando e devolve a resposta — ou None se não for comando.

    Devolver None é o contrato com quem chama: significa "isto é conversa
    normal, manda para o interpretador".
    """
    texto = (linha or "").strip()
    if not texto.startswith("/"):
        return None

    partes = texto[1:].split()
    if not partes:
        return None

    hoje = hoje or brain.hoje_local()
    cmd, args = partes[0].lower(), partes[1:]

    if cmd in ("ajuda", "help", "comandos"):
        return AJUDA_COMANDOS
    if cmd == "contas":
        return _cmd_contas(usuario_id)
    if cmd == "conta":
        return _cmd_conta(usuario_id, args)
    if cmd in ("orcamento", "orçamento"):
        return _cmd_orcamento(usuario_id, args, hoje)
    if cmd == "fixas":
        return _cmd_fixas(usuario_id)
    if cmd == "fixa":
        return _cmd_fixa(usuario_id, args)
    if cmd == "faturas":
        return brain._faturas(usuario_id, hoje)
    if cmd == "pagar":
        return _cmd_pagar(usuario_id, args, hoje)
    if cmd == "corrigir":
        return _cmd_corrigir(usuario_id, args)
    if cmd == "apagar":
        return _cmd_apagar(usuario_id, args)
    if cmd in ("ultimos", "últimos"):
        return _cmd_ultimos(usuario_id)

    return (
        f"Não conheço o comando `/{cmd}`.\n"
        "Digite `/ajuda` para ver a lista."
    )
