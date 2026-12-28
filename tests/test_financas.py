"""Testes do núcleo financeiro: fatura de cartão, parcelas, recorrência,
contas, transferência e orçamento.

    python -m tests.test_financas

Rodam sem chave de API e sem internet.
"""

import sqlite3
import sys
import tempfile
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import (brain, comandos, db, lancamentos, orcamento,  # noqa: E402
                 parser_local, regras)
from app import fmt  # noqa: E402

NL = chr(10)

FALHAS: list[str] = []


def checar(nome: str, condicao: bool, detalhe: str = "") -> None:
    if condicao:
        print(f"  ok   {nome}")
    else:
        print(f"  FALHA {nome} {detalhe}")
        FALHAS.append(nome)


# --------------------------------------------------------------------------
# Regra da fatura
# --------------------------------------------------------------------------

def testar_fatura() -> None:
    print("\n[fatura do cartão]")

    # Cartão fecha dia 10, vence dia 17 — vencimento no mesmo mês do fechamento.
    # Compra no dia 5 (antes do fechamento) entra na fatura que vence neste mês.
    v = regras.vencimento_da_fatura(date(2026, 3, 5), fechamento=10, vencimento=17)
    checar("compra antes do fechamento vence no mês corrente",
           v == date(2026, 3, 17), str(v))

    # Compra no dia 12 (depois do fechamento) só entra na fatura seguinte.
    v = regras.vencimento_da_fatura(date(2026, 3, 12), fechamento=10, vencimento=17)
    checar("compra depois do fechamento vence no mês seguinte",
           v == date(2026, 4, 17), str(v))

    # O próprio dia do fechamento já é da próxima fatura — é como os bancos fazem.
    v = regras.vencimento_da_fatura(date(2026, 3, 10), fechamento=10, vencimento=17)
    checar("compra no dia do fechamento já é da fatura seguinte",
           v == date(2026, 4, 17), str(v))

    # Cartão que fecha dia 28 e vence dia 5: o vencimento é SEMPRE no mês
    # seguinte ao fechamento, senão venceria antes de fechar.
    v = regras.vencimento_da_fatura(date(2026, 3, 20), fechamento=28, vencimento=5)
    checar("vencimento menor que fechamento cai no mês seguinte",
           v == date(2026, 4, 5), str(v))

    v = regras.vencimento_da_fatura(date(2026, 3, 29), fechamento=28, vencimento=5)
    checar("fechamento 28 / vencimento 5, compra depois de fechar",
           v == date(2026, 5, 5), str(v))

    # Dia que não existe no mês cai no último dia dele.
    v = regras.vencimento_da_fatura(date(2026, 2, 1), fechamento=5, vencimento=31)
    checar("vencimento 31 em fevereiro cai no último dia",
           v == date(2026, 2, 28), str(v))

    # Guarda de virada de ano (já funciona pela aritmética de meses).
    v = regras.vencimento_da_fatura(date(2026, 12, 15), fechamento=10, vencimento=17)
    checar("virada de ano", v == date(2027, 1, 17), str(v))


# --------------------------------------------------------------------------
# Parcelas
# --------------------------------------------------------------------------

def testar_parcelas() -> None:
    print("\n[parcelas]")

    # R$ 100,00 em 3x não divide exato: 33,33 sobra 1 centavo. O resto vai na
    # primeira parcela — é o que os bancos fazem.
    p = regras.dividir_parcelas(10000, 3)
    checar("3x de 100 reais", p == [3334, 3333, 3333], str(p))
    checar("3x soma exatamente o total", sum(p) == 10000, str(sum(p)))

    p = regras.dividir_parcelas(10000, 1)
    checar("1x devolve o total", p == [10000], str(p))

    # Caso cruel: R$ 1,00 em 7x.
    p = regras.dividir_parcelas(100, 7)
    checar("7x de 1 real soma exato", sum(p) == 100, str(p))
    checar("7x de 1 real tem 7 parcelas", len(p) == 7, str(p))

    # Nenhuma combinação pode perder nem criar centavo.
    ruins = [
        (total, n)
        for total in (1, 7, 99, 100, 333, 4590, 123457, 999999)
        for n in range(1, 25)
        if sum(regras.dividir_parcelas(total, n)) != total
    ]
    checar("nenhuma divisão perde centavo", ruins == [], str(ruins[:5]))

    # A diferença entre a maior e a menor parcela nunca passa de 1 centavo.
    desiguais = [
        (total, n)
        for total in (1, 7, 99, 100, 333, 4590, 123457, 999999)
        for n in range(1, 25)
        if max(regras.dividir_parcelas(total, n))
        - min(regras.dividir_parcelas(total, n)) > 1
    ]
    checar("parcelas diferem no máximo 1 centavo", desiguais == [],
           str(desiguais[:5]))

    for n in (0, -3):
        try:
            regras.dividir_parcelas(10000, n)
            checar(f"recusa {n} parcelas", False, "não levantou erro")
        except ValueError:
            checar(f"recusa {n} parcelas", True)


# --------------------------------------------------------------------------
# Contas / carteiras
# --------------------------------------------------------------------------

def testar_contas() -> None:
    print(NL + "[contas]")
    with tempfile.TemporaryDirectory() as tmp:
        db.DB_PATH = Path(tmp) / "teste.db"
        db.init()
        uid = db.obter_ou_criar_usuario("5511999999999", "Leonardo")

        cc = db.criar_conta(uid, "Nubank", "corrente", saldo_inicial_centavos=50000)
        checar("cria conta corrente", isinstance(cc, int) and cc > 0)

        dinheiro = db.criar_conta(uid, "Carteira", "dinheiro")
        checar("cria conta de dinheiro", isinstance(dinheiro, int))

        cartao = db.criar_conta(uid, "Nubank Cartao", "cartao",
                                dia_fechamento=10, dia_vencimento=17,
                                limite_centavos=500000)
        checar("cria cartao", isinstance(cartao, int))

        contas = db.listar_contas(uid)
        checar("lista as tres contas", len(contas) == 3, str(len(contas)))
        nomes = {c["nome"] for c in contas}
        checar("lista traz os nomes", nomes == {"Nubank", "Carteira", "Nubank Cartao"},
               str(nomes))

        linha = db.obter_conta(cartao, uid)
        checar("le o cartao pelo id", linha["nome"] == "Nubank Cartao", str(linha))
        checar("cartao guarda o fechamento", linha["dia_fechamento"] == 10)
        checar("cartao guarda o vencimento", linha["dia_vencimento"] == 17)

        # Conta de outro usuario nao pode ser lida.
        outro = db.obter_ou_criar_usuario("5511888888888", "Outro")
        checar("nao le conta de outro usuario", db.obter_conta(cartao, outro) is None)
        checar("lista de outro usuario vem vazia", db.listar_contas(outro) == [])

        # Cartao sem fechamento/vencimento nao faz sentido: a fatura fica indefinida.
        try:
            db.criar_conta(uid, "Cartao Torto", "cartao")
            checar("recusa cartao sem fechamento", False, "nao levantou erro")
        except ValueError:
            checar("recusa cartao sem fechamento", True)

        try:
            db.criar_conta(uid, "Tipo Errado", "cripto")
            checar("recusa tipo invalido", False, "nao levantou erro")
        except ValueError:
            checar("recusa tipo invalido", True)

        for dia in (0, 32):
            try:
                db.criar_conta(uid, "Cartao Dia Ruim", "cartao",
                               dia_fechamento=dia, dia_vencimento=17)
                checar(f"recusa dia de fechamento {dia}", False, "nao levantou erro")
            except ValueError:
                checar(f"recusa dia de fechamento {dia}", True)

        # Arquivar tira da lista do dia a dia sem apagar historico.
        db.arquivar_conta(dinheiro, uid)
        ativas = db.listar_contas(uid)
        checar("conta arquivada sai da lista", len(ativas) == 2, str(len(ativas)))
        checar("conta arquivada ainda existe",
               db.obter_conta(dinheiro, uid) is not None)
        checar("lista com arquivadas traz tudo",
               len(db.listar_contas(uid, incluir_arquivadas=True)) == 3)


# --------------------------------------------------------------------------
# Migracao do banco antigo
# --------------------------------------------------------------------------

# Esquema exatamente como era antes do nucleo financeiro. O parceiro tem um
# finance.db real nesse formato — se a migracao o quebrar, ele perde os dados.
ESQUEMA_ANTIGO = """
CREATE TABLE usuarios (
    id        INTEGER PRIMARY KEY,
    telefone  TEXT NOT NULL UNIQUE,
    nome      TEXT,
    criado_em TEXT NOT NULL
);
CREATE TABLE lancamentos (
    id             INTEGER PRIMARY KEY,
    usuario_id     INTEGER NOT NULL REFERENCES usuarios(id),
    tipo           TEXT    NOT NULL CHECK (tipo IN ('gasto', 'receita')),
    valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
    categoria      TEXT    NOT NULL,
    descricao      TEXT    NOT NULL,
    ocorrido_em    TEXT    NOT NULL,
    criado_em      TEXT    NOT NULL,
    mensagem_bruta TEXT
);
CREATE TABLE mensagens_processadas (
    id            TEXT PRIMARY KEY,
    processado_em TEXT NOT NULL
);
"""


def testar_migracao() -> None:
    print(NL + "[migracao de banco antigo]")
    with tempfile.TemporaryDirectory() as tmp:
        caminho = Path(tmp) / "antigo.db"

        # Monta um banco no formato velho, com dados dentro.
        conn = sqlite3.connect(caminho)
        conn.executescript(ESQUEMA_ANTIGO)
        conn.execute(
            "INSERT INTO usuarios (id, telefone, nome, criado_em)"
            " VALUES (1, '5511999999999', 'Leonardo', '2026-01-01T00:00:00Z')"
        )
        conn.execute(
            "INSERT INTO lancamentos (usuario_id, tipo, valor_centavos, categoria,"
            " descricao, ocorrido_em, criado_em, mensagem_bruta)"
            " VALUES (1, 'gasto', 4590, 'mercado', 'compra da semana',"
            " '2026-08-11', '2026-08-11T12:00:00Z', 'gastei 45,90 no mercado')"
        )
        conn.execute(
            "INSERT INTO lancamentos (usuario_id, tipo, valor_centavos, categoria,"
            " descricao, ocorrido_em, criado_em, mensagem_bruta)"
            " VALUES (1, 'receita', 300000, 'salario', 'salario',"
            " '2026-08-05', '2026-08-05T12:00:00Z', 'recebi 3000')"
        )
        conn.execute(
            "INSERT INTO mensagens_processadas (id, processado_em)"
            " VALUES ('wamid.VELHO', '2026-08-11T12:00:00Z')"
        )
        conn.commit()
        conn.close()

        # Roda a migracao.
        db.DB_PATH = caminho
        db.init()

        with db.conectar() as c:
            colunas = {r["name"] for r in c.execute("PRAGMA table_info(lancamentos)")}
        for nova in ("conta_id", "conta_destino_id", "fatura_em", "parcela_grupo",
                     "parcela_num", "parcela_total", "recorrencia_id"):
            checar(f"coluna {nova} foi criada", nova in colunas, str(sorted(colunas)))

        # O dado antigo tem que continuar la, intacto.
        total = db.total_periodo(1, "gasto", "1900-01-01", "2030-01-01")
        checar("gasto antigo sobreviveu", total == 4590, str(total))
        receita = db.total_periodo(1, "receita", "1900-01-01", "2030-01-01")
        checar("receita antiga sobreviveu", receita == 300000, str(receita))

        recentes = db.listar_recentes(1, 10)
        checar("os dois lancamentos continuam la", len(recentes) == 2,
               str(len(recentes)))
        checar("descricao preservada",
               any(r["descricao"] == "compra da semana" for r in recentes))
        checar("lancamento antigo fica sem conta",
               all(r["conta_id"] is None for r in db.listar_recentes(1, 10)))

        # A idempotencia do webhook nao pode ser perdida na migracao.
        checar("mensagem ja processada continua bloqueada",
               db.marcar_processada("wamid.VELHO") is False)

        # O usuario antigo continua sendo o mesmo.
        checar("usuario antigo reconhecido",
               db.obter_ou_criar_usuario("5511999999999") == 1)

        # E agora o banco migrado aceita transferencia, que o CHECK velho barrava.
        cc = db.criar_conta(1, "Nubank", "corrente")
        destino = db.criar_conta(1, "Carteira", "dinheiro")
        with db.conectar() as c:
            c.execute(
                """INSERT INTO lancamentos
                   (usuario_id, tipo, valor_centavos, categoria, descricao,
                    ocorrido_em, criado_em, conta_id, conta_destino_id)
                   VALUES (1, 'transferencia', 10000, 'outros', 'saque',
                           '2026-08-12', '2026-08-12T00:00:00Z', ?, ?)""",
                (cc, destino),
            )
        checar("banco migrado aceita transferencia", True)

        # Rodar init() de novo nao pode quebrar nem duplicar nada.
        db.init()
        checar("init() duas vezes e seguro",
               db.total_periodo(1, "gasto", "1900-01-01", "2030-01-01") == 4590)


# --------------------------------------------------------------------------
# Lancar no cartao: fatura e parcelas
# --------------------------------------------------------------------------

def _cenario(tmp):
    """Banco limpo com uma corrente e um cartao (fecha 10, vence 17)."""
    db.DB_PATH = Path(tmp) / "teste.db"
    db.init()
    uid = db.obter_ou_criar_usuario("5511999999999", "Leonardo")
    cc = db.criar_conta(uid, "Nubank", "corrente", saldo_inicial_centavos=100000)
    cartao = db.criar_conta(uid, "Cartao", "cartao",
                            dia_fechamento=10, dia_vencimento=17)
    return uid, cc, cartao


def testar_lancar_no_cartao() -> None:
    print(NL + "[lancar no cartao]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        # Compra a vista no cartao, depois do fechamento -> fatura de abril.
        ids = lancamentos.registrar(
            uid, "gasto", 10000, "mercado", "compra do mes",
            date(2026, 3, 12), conta_id=cartao,
        )
        checar("compra a vista cria um lancamento", len(ids) == 1, str(ids))

        l = db.obter_lancamento(ids[0], uid)
        checar("compra no cartao ganha fatura", l["fatura_em"] == "2026-04-17",
               str(l["fatura_em"]))
        checar("data da compra preservada", l["ocorrido_em"] == "2026-03-12",
               str(l["ocorrido_em"]))
        checar("compra fica ligada ao cartao", l["conta_id"] == cartao)

        # Compra na conta corrente nao tem fatura nenhuma.
        ids = lancamentos.registrar(
            uid, "gasto", 5000, "mercado", "feira",
            date(2026, 3, 12), conta_id=cc,
        )
        l = db.obter_lancamento(ids[0], uid)
        checar("gasto fora do cartao nao tem fatura", l["fatura_em"] is None,
               str(l["fatura_em"]))

        # Sem conta nenhuma tambem funciona (compatibilidade com o que existia).
        ids = lancamentos.registrar(
            uid, "gasto", 3000, "lazer", "cinema", date(2026, 3, 12),
        )
        l = db.obter_lancamento(ids[0], uid)
        checar("lancamento sem conta continua valendo", l["conta_id"] is None)

        # Conta de outro dono nao pode ser usada.
        outro = db.obter_ou_criar_usuario("5511888888888", "Outro")
        try:
            lancamentos.registrar(outro, "gasto", 1000, "outros", "x",
                                  date(2026, 3, 12), conta_id=cartao)
            checar("recusa conta de outro usuario", False, "nao levantou erro")
        except ValueError:
            checar("recusa conta de outro usuario", True)


def testar_parcelamento() -> None:
    print(NL + "[parcelamento no cartao]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        # R$ 300,00 em 3x no cartao, comprado dia 12/03 (ja fechou dia 10).
        ids = lancamentos.registrar(
            uid, "gasto", 30000, "compras", "geladeira",
            date(2026, 3, 12), conta_id=cartao, parcelas=3,
        )
        checar("3x cria tres lancamentos", len(ids) == 3, str(len(ids)))

        linhas = [db.obter_lancamento(i, uid) for i in ids]
        valores = [l["valor_centavos"] for l in linhas]
        checar("parcelas somam o total", sum(valores) == 30000, str(valores))
        checar("parcelas iguais quando divide exato",
               valores == [10000, 10000, 10000], str(valores))

        faturas = [l["fatura_em"] for l in linhas]
        checar("uma parcela por fatura seguinte",
               faturas == ["2026-04-17", "2026-05-17", "2026-06-17"], str(faturas))

        # A competencia anda junto com a fatura: senao o mes da compra somaria
        # os R$ 300 inteiros e o relatorio mentiria.
        competencias = [l["ocorrido_em"] for l in linhas]
        checar("competencia anda um mes por parcela",
               competencias == ["2026-03-12", "2026-04-12", "2026-05-12"],
               str(competencias))

        nums = [(l["parcela_num"], l["parcela_total"]) for l in linhas]
        checar("numera as parcelas", nums == [(1, 3), (2, 3), (3, 3)], str(nums))

        grupos = {l["parcela_grupo"] for l in linhas}
        checar("parcelas compartilham o grupo", len(grupos) == 1, str(grupos))
        checar("grupo nao e nulo", grupos.pop() is not None)

        # O mes da compra so enxerga a primeira parcela.
        marco = db.total_periodo(uid, "gasto", "2026-03-01", "2026-03-31")
        checar("mes da compra conta so uma parcela", marco == 10000, str(marco))

        # Parcelamento que nao divide exato: R$ 100,00 em 3x.
        ids = lancamentos.registrar(
            uid, "gasto", 10000, "compras", "fone",
            date(2026, 4, 5), conta_id=cartao, parcelas=3,
        )
        valores = [db.obter_lancamento(i, uid)["valor_centavos"] for i in ids]
        checar("parcela quebrada soma exato", sum(valores) == 10000, str(valores))
        checar("resto vai na primeira", valores == [3334, 3333, 3333], str(valores))

        # Parcelar fora do cartao anda pelos meses do calendario.
        ids = lancamentos.registrar(
            uid, "gasto", 20000, "educacao", "curso",
            date(2026, 1, 31), conta_id=cc, parcelas=2,
        )
        linhas = [db.obter_lancamento(i, uid) for i in ids]
        checar("parcela fora do cartao nao tem fatura",
               all(l["fatura_em"] is None for l in linhas))
        checar("dia 31 cai no ultimo dia de fevereiro",
               [l["ocorrido_em"] for l in linhas] == ["2026-01-31", "2026-02-28"],
               str([l["ocorrido_em"] for l in linhas]))


# --------------------------------------------------------------------------
# Transferencia, saldo e pagamento de fatura
# --------------------------------------------------------------------------

def testar_transferencia_e_saldo() -> None:
    print(NL + "[transferencia e saldo]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)   # corrente comeca com R$ 1.000,00
        carteira = db.criar_conta(uid, "Carteira", "dinheiro")

        checar("saldo inicial da corrente",
               db.saldo_conta(cc, uid) == 100000, str(db.saldo_conta(cc, uid)))
        checar("conta nova zera", db.saldo_conta(carteira, uid) == 0)

        # Saque: tira R$ 200 da corrente e poe na carteira.
        tid = lancamentos.transferir(uid, 20000, cc, carteira, date(2026, 3, 10))
        checar("transferencia cria um lancamento", isinstance(tid, int) and tid > 0)
        checar("saldo da origem cai", db.saldo_conta(cc, uid) == 80000,
               str(db.saldo_conta(cc, uid)))
        checar("saldo do destino sobe", db.saldo_conta(carteira, uid) == 20000,
               str(db.saldo_conta(carteira, uid)))

        # O ponto mais importante: transferir nao e gastar.
        gastos = db.total_periodo(uid, "gasto", "2026-03-01", "2026-03-31")
        checar("transferencia nao vira gasto", gastos == 0, str(gastos))
        receitas = db.total_periodo(uid, "receita", "2026-03-01", "2026-03-31")
        checar("transferencia nao vira receita", receitas == 0, str(receitas))
        resumo = db.total_por_categoria(uid, "gasto", "2026-03-01", "2026-03-31")
        checar("transferencia fica fora do resumo por categoria",
               resumo == [], str(resumo))

        # Gasto e receita mexem no saldo da conta.
        lancamentos.registrar(uid, "gasto", 5000, "mercado", "feira",
                              date(2026, 3, 11), conta_id=carteira)
        checar("gasto baixa o saldo da conta",
               db.saldo_conta(carteira, uid) == 15000,
               str(db.saldo_conta(carteira, uid)))
        lancamentos.registrar(uid, "receita", 300000, "salario", "salario",
                              date(2026, 3, 5), conta_id=cc)
        checar("receita sobe o saldo da conta",
               db.saldo_conta(cc, uid) == 380000, str(db.saldo_conta(cc, uid)))

        # Transferir para a propria conta nao faz sentido.
        try:
            lancamentos.transferir(uid, 1000, cc, cc, date(2026, 3, 10))
            checar("recusa transferencia para a mesma conta", False, "sem erro")
        except ValueError:
            checar("recusa transferencia para a mesma conta", True)

        # Conta de outro dono, dos dois lados.
        outro = db.obter_ou_criar_usuario("5511888888888", "Outro")
        try:
            lancamentos.transferir(outro, 1000, cc, carteira, date(2026, 3, 10))
            checar("recusa transferencia com conta alheia", False, "sem erro")
        except ValueError:
            checar("recusa transferencia com conta alheia", True)


def testar_fatura_e_pagamento() -> None:
    print(NL + "[fatura: total e pagamento]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        # Duas compras que caem na fatura de abril e uma que cai na de maio.
        lancamentos.registrar(uid, "gasto", 10000, "mercado", "mercado",
                              date(2026, 3, 12), conta_id=cartao)
        lancamentos.registrar(uid, "gasto", 5000, "lazer", "cinema",
                              date(2026, 3, 20), conta_id=cartao)
        lancamentos.registrar(uid, "gasto", 7000, "compras", "livro",
                              date(2026, 4, 15), conta_id=cartao)

        total_abril = db.total_fatura(uid, cartao, "2026-04-17")
        checar("fatura de abril soma as duas compras", total_abril == 15000,
               str(total_abril))
        total_maio = db.total_fatura(uid, cartao, "2026-05-17")
        checar("fatura de maio soma a terceira", total_maio == 7000,
               str(total_maio))

        itens = db.itens_fatura(uid, cartao, "2026-04-17")
        checar("fatura lista seus itens", len(itens) == 2, str(len(itens)))

        # A divida do cartao e o saldo negativo dele.
        checar("divida do cartao antes de pagar",
               db.saldo_conta(cartao, uid) == -22000,
               str(db.saldo_conta(cartao, uid)))

        gastos_antes = db.total_periodo(uid, "gasto", "1900-01-01", "2030-01-01")

        # Pagar a fatura de abril: sai da corrente, entra no cartao.
        pid = lancamentos.pagar_fatura(uid, cartao, cc, "2026-04-17",
                                       date(2026, 4, 17))
        checar("pagamento cria lancamento", isinstance(pid, int) and pid > 0)

        pago = db.obter_lancamento(pid, uid)
        checar("pagamento e uma transferencia", pago["tipo"] == "transferencia",
               str(pago["tipo"]))
        checar("pagamento sai da corrente", pago["conta_id"] == cc)
        checar("pagamento entra no cartao", pago["conta_destino_id"] == cartao)
        checar("pagamento vale o total da fatura",
               pago["valor_centavos"] == 15000, str(pago["valor_centavos"]))

        # O ponto critico: pagar fatura NAO e uma despesa nova.
        gastos_depois = db.total_periodo(uid, "gasto", "1900-01-01", "2030-01-01")
        checar("pagar fatura nao conta despesa duas vezes",
               gastos_depois == gastos_antes,
               f"{gastos_antes} -> {gastos_depois}")

        checar("corrente baixou o valor da fatura",
               db.saldo_conta(cc, uid) == 100000 - 15000,
               str(db.saldo_conta(cc, uid)))
        checar("divida do cartao caiu para a fatura seguinte",
               db.saldo_conta(cartao, uid) == -7000,
               str(db.saldo_conta(cartao, uid)))

        checar("fatura de abril fica marcada como paga",
               db.fatura_paga(uid, cartao, "2026-04-17") is True)
        checar("fatura de maio continua em aberto",
               db.fatura_paga(uid, cartao, "2026-05-17") is False)

        # Pagar fatura vazia nao deve criar lancamento de zero.
        try:
            lancamentos.pagar_fatura(uid, cartao, cc, "2026-09-17",
                                     date(2026, 9, 17))
            checar("recusa pagar fatura vazia", False, "sem erro")
        except ValueError:
            checar("recusa pagar fatura vazia", True)


def testar_faturas_em_aberto() -> None:
    print(NL + "[faturas em aberto]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        lancamentos.registrar(uid, "gasto", 10000, "mercado", "mercado",
                              date(2026, 3, 12), conta_id=cartao)
        lancamentos.registrar(uid, "gasto", 7000, "compras", "livro",
                              date(2026, 4, 15), conta_id=cartao)
        lancamentos.registrar(uid, "gasto", 3000, "lazer", "cinema",
                              date(2026, 5, 14), conta_id=cartao)

        abertas = db.faturas_em_aberto(uid, cartao)
        checar("lista as tres faturas em aberto", len(abertas) == 3,
               str(len(abertas)))
        checar("vem da mais antiga para a mais nova",
               [f["fatura_em"] for f in abertas]
               == ["2026-04-17", "2026-05-17", "2026-06-17"],
               str([f["fatura_em"] for f in abertas]))
        checar("traz o total de cada fatura",
               [f["total"] for f in abertas] == [10000, 7000, 3000],
               str([f["total"] for f in abertas]))

        lancamentos.pagar_fatura(uid, cartao, cc, "2026-04-17", date(2026, 4, 17))
        abertas = db.faturas_em_aberto(uid, cartao)
        checar("fatura paga sai da lista de abertas", len(abertas) == 2,
               str([f["fatura_em"] for f in abertas]))
        checar("a mais antiga em aberto agora e maio",
               abertas[0]["fatura_em"] == "2026-05-17",
               str(abertas[0]["fatura_em"]))

        # Pagar a mesma fatura de novo tiraria dinheiro da conta sem quitar
        # nada — tem que ser recusado.
        try:
            lancamentos.pagar_fatura(uid, cartao, cc, "2026-04-17",
                                     date(2026, 4, 18))
            checar("recusa pagar a mesma fatura duas vezes", False, "sem erro")
        except ValueError:
            checar("recusa pagar a mesma fatura duas vezes", True)

        checar("saldo da corrente nao mudou com a tentativa",
               db.saldo_conta(cc, uid) == 100000 - 10000,
               str(db.saldo_conta(cc, uid)))


# --------------------------------------------------------------------------
# Contas fixas (recorrencias)
# --------------------------------------------------------------------------

def testar_corrigir_pagamento_de_fatura() -> None:
    """Corrigir a data do pagamento nao pode DESPAGAR a fatura.

    `fatura_em` carrega dois significados. Num gasto no cartao e "em que fatura
    a compra caiu", derivado da data. Na transferencia que quita a fatura e
    "qual fatura este pagamento paga", escolhido e nao derivado. O recalculo de
    `editar` serve so para o primeiro — e na linha de pagamento o `conta_id` e a
    conta de ORIGEM, que nao e cartao, entao o recalculo zerava o `fatura_em` e
    a fatura voltava a constar em aberto com o dinheiro ja fora da conta.
    """
    print(NL + "[corrigir o pagamento de uma fatura]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        lancamentos.registrar(uid, "gasto", 10000, "mercado", "mercado",
                              date(2026, 3, 12), conta_id=cartao)
        venc = regras.vencimento_da_fatura(date(2026, 3, 12), 10, 17).isoformat()
        pid = lancamentos.pagar_fatura(uid, cartao, cc, venc, date(2026, 4, 17))
        checar("a fatura comeca paga", db.fatura_paga(uid, cartao, venc))

        saldo_antes = db.saldo_conta(uid, cc)

        # O dedo: "paguei no dia 16, nao no 17".
        lancamentos.editar(uid, pid, ocorrido_em=date(2026, 4, 16))

        checar("corrigir a data nao despaga a fatura",
               db.fatura_paga(uid, cartao, venc) is True)
        l = db.obter_lancamento(pid, uid)
        checar("o pagamento continua amarrado a mesma fatura",
               l["fatura_em"] == venc, str(l["fatura_em"]))
        checar("e a data corrigida pegou",
               l["ocorrido_em"] == "2026-04-16", str(l["ocorrido_em"]))
        checar("o saldo nao mudou, so a data",
               db.saldo_conta(uid, cc) == saldo_antes,
               f"{db.saldo_conta(uid, cc)} != {saldo_antes}")

        # A consequencia pior do bug: com o fatura_em zerado, pagar_fatura
        # deixava pagar de novo e o dinheiro saia duas vezes.
        try:
            lancamentos.pagar_fatura(uid, cartao, cc, venc, date(2026, 4, 18))
            checar("nao deixa pagar a mesma fatura duas vezes", False,
                   "aceitou o segundo pagamento")
        except ValueError:
            checar("nao deixa pagar a mesma fatura duas vezes", True)

        # Mudar a conta de origem tambem nao pode soltar o pagamento da fatura.
        outra = db.criar_conta(uid, "Carteira", "corrente",
                               saldo_inicial_centavos=50000)
        lancamentos.editar(uid, pid, conta_id=outra)
        # Afirma sobre ESTA linha, nao sobre `fatura_paga`: com o defeito
        # presente ja existiria um segundo pagamento com `fatura_em` cheio, e
        # `fatura_paga` responderia True pelo motivo errado — a afirmacao
        # passava sem poder falhar.
        checar("trocar a conta de origem tambem nao solta o vinculo",
               db.obter_lancamento(pid, uid)["fatura_em"] == venc,
               str(db.obter_lancamento(pid, uid)["fatura_em"]))


def testar_quitacao_por_valor() -> None:
    """Espelha testarQuitacaoPorValor: "paga" é cobrir o total, não existir
    um pagamento."""
    print(NL + "[fatura: quitacao por valor]")
    venc = "2026-03-17"

    with tempfile.TemporaryDirectory() as tmp:
        def montar(com_compra=True):
            # Banco novo por caso: um pagamento de um caso nao pode cobrir outro.
            pasta = tempfile.mkdtemp(dir=tmp)
            uid, cc, cartao = _cenario(pasta)
            if com_compra:
                lancamentos.registrar(uid, "gasto", 50000, "compras",
                                      "geladeira", date(2026, 3, 5),
                                      conta_id=cartao)
            return uid, cc, cartao

        # Transferencia direta para montar o "ja pago": nao depende de
        # pagar_fatura, que e justamente o que esta sendo testado.
        def transferir_para(c, valor, fatura_em=venc):
            uid, cc, cartao = c
            return lancamentos.transferir(uid, valor, cc, cartao,
                                          date(2026, 3, 15),
                                          fatura_em=fatura_em)

        def paga(c):
            return db.fatura_paga(c[0], c[2], venc)

        def resta(c):
            return db.restante_da_fatura(c[0], c[2], venc)

        def pago(c):
            return db.pago_da_fatura(c[0], c[2], venc)

        def pagar(c, valor=None):
            uid, cc, cartao = c
            return lancamentos.pagar_fatura(uid, cartao, cc, venc,
                                            date(2026, 3, 17),
                                            valor_centavos=valor)

        def recusa(c, valor=None):
            try:
                pagar(c, valor)
            except ValueError as erro:
                return str(erro)
            return ""

        c = montar()
        transferir_para(c, 25000)
        checar("fatura paga pela metade não está paga",
               paga(c) is False and resta(c) == 25000,
               f"{paga(c)} / {resta(c)}")

        c = montar()
        transferir_para(c, 50000)
        checar("fatura paga por inteiro está paga",
               paga(c) is True and resta(c) == 0, f"{paga(c)} / {resta(c)}")

        c = montar()
        transferir_para(c, 20000)
        depois_da_primeira = paga(c)
        transferir_para(c, 30000)
        checar("dois pagamentos parciais que somam o total quitam",
               depois_da_primeira is False and paga(c) is True
               and pago(c) == 50000,
               f"{depois_da_primeira} -> {paga(c)} / {pago(c)}")

        c = montar()
        pagar(c, 60000)
        checar("pagamento acima do restante cobre e não vira troco",
               paga(c) is True and resta(c) == 0 and pago(c) == 60000,
               f"{paga(c)} / {resta(c)} / {pago(c)}")

        c = montar(com_compra=False)
        transferir_para(c, 10000)
        checar("fatura sem compra não está paga", paga(c) is False,
               str(paga(c)))

        c = montar()
        transferir_para(c, 50000, fatura_em=None)
        abertas = [f["fatura_em"] for f in db.faturas_em_aberto(c[0], c[2])]
        checar("transferência sem faturaEm não conta como pagamento",
               pago(c) == 0 and paga(c) is False and venc in abertas,
               f"{pago(c)} / {paga(c)} / {abertas}")

        c = montar()
        transferir_para(c, 20000)
        antes_de_quitar = paga(c)
        resto = db.obter_lancamento(pagar(c), c[0])
        checar("pagar sem valor paga o restante",
               antes_de_quitar is False and resto["valor_centavos"] == 30000
               and resto["fatura_em"] == venc and paga(c) is True,
               f"{antes_de_quitar} / {resto['valor_centavos']} / {paga(c)}")

        saldo_antes = db.saldo_conta(c[1], c[0])
        msg = recusa(c)
        checar("pagar de novo uma fatura já coberta é recusado",
               "já foi paga" in msg
               and db.saldo_conta(c[1], c[0]) == saldo_antes, msg)

        c = montar()
        parcial = db.obter_lancamento(pagar(c, 20000), c[0])
        checar("pagar com valor informado registra esse valor",
               parcial["valor_centavos"] == 20000 and resta(c) == 30000,
               f"{parcial['valor_centavos']} / {resta(c)}")

        c = montar()
        saldo_antes = db.saldo_conta(c[1], c[0])
        msgs = [recusa(c, v) for v in (0, -100)]
        checar("valor zero ou negativo é recusado",
               all("maior que zero" in m for m in msgs)
               and db.saldo_conta(c[1], c[0]) == saldo_antes, str(msgs))

        # Fracao de centavo no acervo derruba toda tela que formata dinheiro.
        c = montar()
        saldo_antes = db.saldo_conta(c[1], c[0])
        msg = recusa(c, 100.5)
        checar("valor que não é inteiro de centavos é recusado",
               "maior que zero" in msg
               and db.saldo_conta(c[1], c[0]) == saldo_antes, msg or "aceitou")

        # A lista: quem nao esta coberta continua nela, dizendo quanto falta.
        def lista(c):
            return [dict(f) for f in db.faturas_em_aberto(c[0], c[2])]

        def comprar(c, valor, dia):
            lancamentos.registrar(c[0], "gasto", valor, "compras", "livro",
                                  date(2026, 3, dia), conta_id=c[2])

        def resposta_do_bot(c):
            return brain.processar(c[0], "como esta minha fatura?",
                                   date(2026, 3, 12))

        c = montar()
        transferir_para(c, 25000)
        abertas = lista(c)
        checar("fatura paga pela metade continua na lista",
               len(abertas) == 1 and abertas[0]["fatura_em"] == venc
               and abertas[0].get("restante") == 25000, str(abertas))

        c = montar()
        transferir_para(c, 50000)
        checar("fatura coberta sai da lista", lista(c) == [], str(lista(c)))

        c = montar()
        pagar(c)
        comprar(c, 7000, 8)
        abertas = lista(c)
        checar("compra lançada depois do pagamento reabre a fatura",
               len(abertas) == 1 and abertas[0]["fatura_em"] == venc
               and abertas[0].get("restante") == 7000, str(abertas))

        c = montar()
        comprar(c, 7000, 8)
        transferir_para(c, 20000)
        abertas = lista(c)
        checar("o total da lista continua sendo o das compras",
               [(f["total"], f["qtd"]) for f in abertas] == [(57000, 2)]
               and [f.get("restante") for f in abertas] == [37000], str(abertas))

        c = montar()
        r = resposta_do_bot(c)
        checar("o bot não diz quanto falta em fatura sem pagamento",
               "R$ 500,00" in r and "faltam" not in r, r)
        transferir_para(c, 20000)
        r = resposta_do_bot(c)
        checar("o bot diz quanto falta na fatura parcialmente paga",
               "R$ 500,00" in r and "faltam R$ 300,00" in r, r)

        # Corrigir compra: o devido nao pode encolher abaixo do que ja foi pago.
        def compra_de(c):
            return db.itens_fatura(c[0], c[2], venc)[0]["id"]

        def corrigir(c, alvo, **campos):
            try:
                lancamentos.editar(c[0], alvo, **campos)
            except ValueError as erro:
                return str(erro)
            return ""

        def retrato(c, alvo):
            return dict(db.obter_lancamento(alvo, c[0]))

        # Paga 500, chega compra de 70 (reabre) e tenta tirar da de 500.
        def reaberta():
            c = montar()
            alvo = compra_de(c)
            pagar(c)
            comprar(c, 7000, 8)
            return c, alvo

        for rotulo, campos in (
            ("baixando o valor", lambda c: {"valor_centavos": 10000}),
            ("mudando a data para outro vencimento",
             lambda c: {"ocorrido_em": date(2026, 3, 15)}),
            ("mudando a conta", lambda c: {"conta_id": c[1]}),
            # Mesmo vencimento: so a troca de conta denuncia a saida.
            ("mudando para outro cartao de mesmo vencimento",
             lambda c: {"conta_id": db.criar_conta(
                 c[0], "Gemeo", "cartao",
                 dia_fechamento=10, dia_vencimento=17)}),
        ):
            c, alvo = reaberta()
            antes = retrato(c, alvo)
            msg = corrigir(c, alvo, **campos(c))
            checar(f"fatura reaberta: o pago nao passa do devido, {rotulo}",
                   "apague o pagamento" in msg and retrato(c, alvo) == antes,
                   msg or "aceitou")

        # 1000 devidos, 200 pagos: baixar de 500 para 300 ainda cabe.
        c = montar()
        alvo = compra_de(c)
        comprar(c, 50000, 8)
        pagar(c, 20000)
        msg = corrigir(c, alvo, valor_centavos=30000)
        checar("com folga, baixar o valor passa",
               msg == "" and resta(c) == 60000, msg or str(resta(c)))

        c = montar()
        alvo = compra_de(c)
        pagar(c, 20000)
        msg = corrigir(c, alvo, valor_centavos=19999)
        checar("paga em parte: baixar abaixo do pago e recusado",
               "apague o pagamento" in msg, msg or "aceitou")
        msg = corrigir(c, alvo, valor_centavos=20000)
        checar("paga em parte: baixar ate o pago passa",
               msg == "" and paga(c) is True, msg)

        # Pagar a mais e permitido; o que nao diminui o devido segue passando.
        c = montar()
        alvo = compra_de(c)
        pagar(c, 60000)
        msg = corrigir(c, alvo, descricao="feira")
        checar("paga a mais: descricao grava", msg == "", msg)
        msg = corrigir(c, alvo, valor_centavos=55000)
        checar("paga a mais: subir o valor passa", msg == "", msg)
        msg = corrigir(c, alvo, valor_centavos=40000)
        checar("paga a mais: baixar e recusado",
               "apague o pagamento" in msg, msg or "aceitou")


def testar_recorrencias() -> None:
    print(NL + "[contas fixas]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        rid = db.criar_recorrencia(
            uid, "gasto", 150000, "moradia", "aluguel",
            conta_id=cc, dia_do_mes=5, inicio_em="2026-01-05",
        )
        checar("cria conta fixa", isinstance(rid, int) and rid > 0)
        checar("lista conta fixa", len(db.listar_recorrencias(uid)) == 1)

        # Materializa ate 31/03: janeiro, fevereiro e marco.
        criados = lancamentos.materializar_recorrencias(uid, date(2026, 3, 31))
        checar("materializa tres meses", len(criados) == 3, str(len(criados)))

        total = db.total_periodo(uid, "gasto", "2026-01-01", "2026-03-31")
        checar("soma os tres alugueis", total == 450000, str(total))

        datas = sorted(
            db.obter_lancamento(i, uid)["ocorrido_em"] for i in criados
        )
        checar("um por mes, no dia certo",
               datas == ["2026-01-05", "2026-02-05", "2026-03-05"], str(datas))

        l = db.obter_lancamento(criados[0], uid)
        checar("lancamento aponta para a conta fixa", l["recorrencia_id"] == rid)
        checar("lancamento herda a conta", l["conta_id"] == cc)

        # IDEMPOTENCIA: rodar de novo nao pode criar nada.
        de_novo = lancamentos.materializar_recorrencias(uid, date(2026, 3, 31))
        checar("rodar de novo nao cria nada", de_novo == [], str(de_novo))
        checar("total continua o mesmo",
               db.total_periodo(uid, "gasto", "2026-01-01", "2026-03-31") == 450000)

        # Rodar tres vezes seguidas tambem nao.
        lancamentos.materializar_recorrencias(uid, date(2026, 3, 31))
        lancamentos.materializar_recorrencias(uid, date(2026, 3, 31))
        checar("rodar varias vezes nao duplica",
               db.total_periodo(uid, "gasto", "2026-01-01", "2026-03-31") == 450000,
               str(db.total_periodo(uid, "gasto", "2026-01-01", "2026-03-31")))

        # Avancar o mes cria so o mes novo.
        novos = lancamentos.materializar_recorrencias(uid, date(2026, 4, 30))
        checar("abril cria so um", len(novos) == 1, str(len(novos)))


def testar_recorrencia_apos_falha() -> None:
    """Marcador parado nao pode fazer o aluguel ser lancado duas vezes.

    `registrar()` grava e commita cada mes na hora, e `marcar_competencia` so
    anda depois do laco inteiro. Uma excecao entre os dois deixa os
    lancamentos salvos com o marcador onde estava — e a execucao seguinte acha
    os mesmos meses "pendentes" outra vez. O docstring de
    `materializar_recorrencias` promete "idempotente por construcao": e esta a
    falha que a promessa tem de aguentar, porque o bot chama isto a cada
    mensagem.
    """
    print(NL + "[conta fixa depois de uma falha]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, _ = _cenario(tmp)

        rid = db.criar_recorrencia(
            uid, "gasto", 150000, "moradia", "aluguel",
            conta_id=cc, dia_do_mes=5, inicio_em="2026-01-05",
        )
        criados = lancamentos.materializar_recorrencias(uid, date(2026, 3, 31))
        checar("materializa os tres meses", len(criados) == 3, str(len(criados)))

        # Exatamente o que a falha deixa para tras: as linhas gravadas e
        # commitadas, o marcador no lugar de antes.
        with db.conectar() as conn:
            conn.execute(
                "UPDATE recorrencias SET ultima_competencia = NULL WHERE id = ?",
                (rid,),
            )

        de_novo = lancamentos.materializar_recorrencias(uid, date(2026, 3, 31))
        checar("com o marcador parado, nao relanca nada",
               de_novo == [], str(de_novo))

        total = db.total_periodo(uid, "gasto", "2026-01-01", "2026-03-31")
        checar("o aluguel continua somando uma vez por mes",
               total == 450000, str(total))

        with db.conectar() as conn:
            linhas = conn.execute(
                "SELECT ocorrido_em, COUNT(*) c FROM lancamentos"
                " WHERE recorrencia_id = ? GROUP BY ocorrido_em"
                " HAVING c > 1",
                (rid,),
            ).fetchall()
        checar("e nenhum mes tem linha repetida",
               linhas == [], str([tuple(x) for x in linhas]))

        # O marcador tambem volta a contar a verdade, senao toda execucao
        # seguinte varre meses que ja estao gravados.
        r = db.listar_recorrencias(uid)[0]
        checar("o marcador se reconcilia com o que esta gravado",
               r["ultima_competencia"] == "2026-03", str(r["ultima_competencia"]))


def testar_recorrencia_dia_curto() -> None:
    print(NL + "[conta fixa no dia 31]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        db.criar_recorrencia(uid, "gasto", 9990, "assinaturas", "streaming",
                             conta_id=cc, dia_do_mes=31, inicio_em="2026-01-31")
        criados = lancamentos.materializar_recorrencias(uid, date(2026, 3, 31))
        datas = sorted(db.obter_lancamento(i, uid)["ocorrido_em"] for i in criados)
        checar("dia 31 vira ultimo dia do mes curto",
               datas == ["2026-01-31", "2026-02-28", "2026-03-31"], str(datas))


def testar_recorrencia_limites() -> None:
    print(NL + "[conta fixa: fim, pausa e dia que nao chegou]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        # Com data de termino: so ate marco.
        db.criar_recorrencia(uid, "gasto", 10000, "educacao", "curso",
                             conta_id=cc, dia_do_mes=10,
                             inicio_em="2026-01-10", fim_em="2026-03-31")
        criados = lancamentos.materializar_recorrencias(uid, date(2026, 6, 30))
        checar("respeita a data de termino", len(criados) == 3, str(len(criados)))

        # O dia do mes ainda nao chegou: nao lanca adiantado.
        uid2 = db.obter_ou_criar_usuario("5511777777777", "Maria")
        cc2 = db.criar_conta(uid2, "Conta", "corrente")
        db.criar_recorrencia(uid2, "gasto", 20000, "moradia", "condominio",
                             conta_id=cc2, dia_do_mes=25, inicio_em="2026-03-25")
        criados = lancamentos.materializar_recorrencias(uid2, date(2026, 3, 10))
        checar("nao lanca antes do dia chegar", criados == [], str(criados))
        criados = lancamentos.materializar_recorrencias(uid2, date(2026, 3, 25))
        checar("lanca quando o dia chega", len(criados) == 1, str(criados))

        # Pausada nao materializa.
        uid3 = db.obter_ou_criar_usuario("5511666666666", "Joao")
        cc3 = db.criar_conta(uid3, "Conta", "corrente")
        r = db.criar_recorrencia(uid3, "gasto", 5000, "lazer", "academia",
                                 conta_id=cc3, dia_do_mes=1,
                                 inicio_em="2026-01-01")
        db.pausar_recorrencia(r, uid3)
        criados = lancamentos.materializar_recorrencias(uid3, date(2026, 6, 30))
        checar("conta fixa pausada nao lanca", criados == [], str(criados))


def testar_recorrencia_no_cartao() -> None:
    print(NL + "[conta fixa no cartao]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        db.criar_recorrencia(uid, "gasto", 5590, "assinaturas", "streaming",
                             conta_id=cartao, dia_do_mes=20,
                             inicio_em="2026-03-20")
        criados = lancamentos.materializar_recorrencias(uid, date(2026, 4, 30))
        linhas = [db.obter_lancamento(i, uid) for i in criados]
        checar("assinatura no cartao cai na fatura",
               [l["fatura_em"] for l in linhas] == ["2026-04-17", "2026-05-17"],
               str([l["fatura_em"] for l in linhas]))


# --------------------------------------------------------------------------
# Orcamento por categoria
# --------------------------------------------------------------------------

def testar_orcamento() -> None:
    print(NL + "[orcamento]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        db.definir_orcamento(uid, "mercado", 100000)     # R$ 1.000,00
        db.definir_orcamento(uid, "lazer", 20000)        # R$ 200,00
        checar("define dois orcamentos", len(db.listar_orcamentos(uid)) == 2)

        # Redefinir a mesma categoria sobrescreve, nao duplica.
        db.definir_orcamento(uid, "mercado", 120000)
        orcs = db.listar_orcamentos(uid)
        checar("redefinir nao duplica", len(orcs) == 2, str(len(orcs)))
        mercado = [o for o in orcs if o["categoria"] == "mercado"][0]
        checar("redefinir atualiza o limite",
               mercado["limite_centavos"] == 120000, str(mercado["limite_centavos"]))

        # Sem gasto nenhum: 0%.
        sit = orcamento.situacao(uid, "2026-03-01", "2026-03-31")
        por_cat = {s["categoria"]: s for s in sit}
        checar("orcamento sem gasto fica em zero",
               por_cat["mercado"]["gasto"] == 0, str(por_cat["mercado"]))
        checar("nenhum estouro no comeco",
               all(not s["estourou"] for s in sit))

        # Gasta 60% do mercado.
        lancamentos.registrar(uid, "gasto", 72000, "mercado", "mes",
                              date(2026, 3, 10), conta_id=cc)
        sit = orcamento.situacao(uid, "2026-03-01", "2026-03-31")
        por_cat = {s["categoria"]: s for s in sit}
        checar("soma o gasto da categoria",
               por_cat["mercado"]["gasto"] == 72000, str(por_cat["mercado"]["gasto"]))
        checar("calcula a fracao usada",
               abs(por_cat["mercado"]["fracao"] - 0.6) < 0.001,
               str(por_cat["mercado"]["fracao"]))
        checar("60% ainda nao estourou", not por_cat["mercado"]["estourou"])
        checar("60% ja esta em alerta de 80%? nao",
               not por_cat["mercado"]["alerta"], str(por_cat["mercado"]))

        # Passa de 80%: entra em alerta, mas ainda nao estourou.
        lancamentos.registrar(uid, "gasto", 24000, "mercado", "extra",
                              date(2026, 3, 15), conta_id=cc)
        por_cat = {s["categoria"]: s
                   for s in orcamento.situacao(uid, "2026-03-01", "2026-03-31")}
        checar("80% liga o alerta", por_cat["mercado"]["alerta"],
               str(por_cat["mercado"]))
        checar("80% ainda nao e estouro", not por_cat["mercado"]["estourou"])

        # Estoura.
        lancamentos.registrar(uid, "gasto", 30000, "mercado", "estouro",
                              date(2026, 3, 20), conta_id=cc)
        por_cat = {s["categoria"]: s
                   for s in orcamento.situacao(uid, "2026-03-01", "2026-03-31")}
        checar("passar do limite estoura", por_cat["mercado"]["estourou"],
               str(por_cat["mercado"]))
        checar("mostra quanto passou",
               por_cat["mercado"]["restante"] == 120000 - 126000,
               str(por_cat["mercado"]["restante"]))

        # Categoria sem orcamento nao aparece na situacao.
        lancamentos.registrar(uid, "gasto", 5000, "transporte", "uber",
                              date(2026, 3, 21), conta_id=cc)
        cats = {s["categoria"]
                for s in orcamento.situacao(uid, "2026-03-01", "2026-03-31")}
        checar("so categorias com orcamento aparecem",
               cats == {"mercado", "lazer"}, str(cats))

        # Transferencia nao consome orcamento.
        carteira = db.criar_conta(uid, "Carteira", "dinheiro")
        lancamentos.transferir(uid, 50000, cc, carteira, date(2026, 3, 22))
        por_cat = {s["categoria"]: s
                   for s in orcamento.situacao(uid, "2026-03-01", "2026-03-31")}
        checar("transferencia nao consome orcamento",
               por_cat["mercado"]["gasto"] == 126000,
               str(por_cat["mercado"]["gasto"]))

        db.remover_orcamento(uid, "lazer")
        checar("remove orcamento", len(db.listar_orcamentos(uid)) == 1)

        for limite in (0, -100):
            try:
                db.definir_orcamento(uid, "saude", limite)
                checar(f"recusa limite {limite}", False, "sem erro")
            except (ValueError, sqlite3.IntegrityError):
                checar(f"recusa limite {limite}", True)


# --------------------------------------------------------------------------
# Corrigir e apagar lancamento
# --------------------------------------------------------------------------

def testar_editar_lancamento() -> None:
    print(NL + "[corrigir lancamento]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        lid = lancamentos.registrar(uid, "gasto", 4590, "mercado", "mercado",
                                    date(2026, 3, 12), conta_id=cc)[0]

        # Digitou o valor errado.
        ok = lancamentos.editar(uid, lid, valor_centavos=5490)
        checar("edita o valor", ok is True)
        checar("valor novo gravado",
               db.obter_lancamento(lid, uid)["valor_centavos"] == 5490,
               str(db.obter_lancamento(lid, uid)["valor_centavos"]))

        # Categoria errada.
        lancamentos.editar(uid, lid, categoria="alimentacao",
                           descricao="almoco de domingo")
        l = db.obter_lancamento(lid, uid)
        checar("edita a categoria", l["categoria"] == "alimentacao",
               str(l["categoria"]))
        checar("edita a descricao", l["descricao"] == "almoco de domingo",
               str(l["descricao"]))

        # Mudar a data de uma compra no cartao tem que recalcular a fatura.
        cid = lancamentos.registrar(uid, "gasto", 10000, "compras", "tenis",
                                    date(2026, 3, 5), conta_id=cartao)[0]
        checar("fatura antes da correcao",
               db.obter_lancamento(cid, uid)["fatura_em"] == "2026-03-17",
               str(db.obter_lancamento(cid, uid)["fatura_em"]))
        lancamentos.editar(uid, cid, ocorrido_em=date(2026, 3, 15))
        checar("corrigir a data recalcula a fatura",
               db.obter_lancamento(cid, uid)["fatura_em"] == "2026-04-17",
               str(db.obter_lancamento(cid, uid)["fatura_em"]))

        # Mover para fora do cartao limpa a fatura.
        lancamentos.editar(uid, cid, conta_id=cc)
        checar("mover para a corrente limpa a fatura",
               db.obter_lancamento(cid, uid)["fatura_em"] is None,
               str(db.obter_lancamento(cid, uid)["fatura_em"]))

        # Valor invalido e recusado.
        for v in (0, -500):
            try:
                lancamentos.editar(uid, lid, valor_centavos=v)
                checar(f"recusa valor {v}", False, "sem erro")
            except ValueError:
                checar(f"recusa valor {v}", True)

        # Lancamento de outro dono.
        outro = db.obter_ou_criar_usuario("5511888888888", "Outro")
        try:
            lancamentos.editar(outro, lid, valor_centavos=100)
            checar("recusa editar lancamento alheio", False, "sem erro")
        except ValueError:
            checar("recusa editar lancamento alheio", True)
        checar("lancamento alheio ficou intacto",
               db.obter_lancamento(lid, uid)["valor_centavos"] == 5490)


def testar_apagar_lancamento() -> None:
    print(NL + "[apagar lancamento]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        a = lancamentos.registrar(uid, "gasto", 1000, "lazer", "a",
                                  date(2026, 3, 1), conta_id=cc)[0]
        b = lancamentos.registrar(uid, "gasto", 2000, "lazer", "b",
                                  date(2026, 3, 2), conta_id=cc)[0]

        # Apagar um especifico, nao so o ultimo.
        apagado = db.apagar_lancamento(a, uid)
        checar("apaga o lancamento escolhido", apagado is not None)
        checar("devolve o que foi apagado", apagado["descricao"] == "a",
               str(apagado["descricao"]))
        checar("o outro continua la", db.obter_lancamento(b, uid) is not None)
        checar("apagar de novo nao acha nada",
               db.apagar_lancamento(a, uid) is None)

        # Lancamento de outro dono nao pode ser apagado.
        outro = db.obter_ou_criar_usuario("5511888888888", "Outro")
        checar("nao apaga lancamento alheio",
               db.apagar_lancamento(b, outro) is None)
        checar("lancamento alheio sobreviveu",
               db.obter_lancamento(b, uid) is not None)

        # Apagar um parcelamento inteiro: 12x vira zero de uma vez.
        ids = lancamentos.registrar(uid, "gasto", 120000, "compras", "geladeira",
                                    date(2026, 3, 12), conta_id=cartao,
                                    parcelas=12)
        grupo = db.obter_lancamento(ids[0], uid)["parcela_grupo"]
        quantos = lancamentos.apagar_parcelamento(uid, grupo)
        checar("apaga as 12 parcelas de uma vez", quantos == 12, str(quantos))
        checar("nao sobrou parcela",
               all(db.obter_lancamento(i, uid) is None for i in ids))
        checar("apagar grupo inexistente devolve zero",
               lancamentos.apagar_parcelamento(uid, "grupo-que-nao-existe") == 0)


# --------------------------------------------------------------------------
# Integracao: conversa -> nucleo financeiro
# --------------------------------------------------------------------------

def testar_parser_cartao_e_parcelas() -> None:
    print(NL + "[interpretador: cartao e parcelas]")
    hoje = date(2026, 3, 12)

    chamadas = parser_local.interpretar("comprei geladeira 1200 em 12x no cartao", hoje)
    nome, args = chamadas[0]
    checar("entende que e um gasto", nome == "registrar_gasto", nome)
    checar("pega o valor cheio", args["valor"] == 1200.0, str(args.get("valor")))
    checar("pega as 12 parcelas", args.get("parcelas") == 12, str(args.get("parcelas")))
    checar("pega o cartao", args.get("conta") == "cartao", str(args.get("conta")))
    checar("descricao limpa de 12x e cartao",
           "x" not in args["descricao"].split() and "cartao" not in args["descricao"],
           repr(args["descricao"]))

    # "3 vezes" tambem.
    _, args = parser_local.interpretar("tenis 300 em 3 vezes no credito", hoje)[0]
    checar("entende '3 vezes'", args.get("parcelas") == 3, str(args.get("parcelas")))
    checar("'credito' tambem e cartao", args.get("conta") == "cartao",
           str(args.get("conta")))

    # Sem parcela nem conta: nada de novo nos argumentos.
    _, args = parser_local.interpretar("gastei 45 no mercado", hoje)[0]
    checar("compra simples nao inventa parcela", args.get("parcelas") in (None, 1),
           str(args.get("parcelas")))
    checar("compra simples nao inventa conta", args.get("conta") is None,
           str(args.get("conta")))

    # Dinheiro e debito tambem viram dica de conta.
    _, args = parser_local.interpretar("almoco 32 em dinheiro", hoje)[0]
    checar("entende 'em dinheiro'", args.get("conta") == "dinheiro",
           str(args.get("conta")))

    # Consultas novas.
    chamadas = parser_local.interpretar("qual meu saldo?", hoje)
    checar("entende pedido de saldo", chamadas[0][0] == "ver_saldo",
           str(chamadas[0]))
    chamadas = parser_local.interpretar("como esta minha fatura?", hoje)
    checar("entende pedido de fatura", chamadas[0][0] == "ver_faturas",
           str(chamadas[0]))
    chamadas = parser_local.interpretar("como esta meu orcamento?", hoje)
    checar("entende pedido de orcamento", chamadas[0][0] == "ver_orcamento",
           str(chamadas[0]))


def testar_conversa_no_cartao() -> None:
    print(NL + "[conversa: lancar no cartao]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)
        hoje = date(2026, 3, 12)

        r = brain.processar(uid, "comprei geladeira 1200 em 12x no cartao", hoje)
        linhas = db.listar_recentes(uid, 20)
        checar("conversa cria as 12 parcelas", len(linhas) == 12, str(len(linhas)))
        checar("parcelas foram para o cartao",
               all(l["conta_id"] == cartao for l in linhas))
        checar("resposta avisa que parcelou", "12x" in r, r)
        checar("resposta mostra o valor da parcela", "R$ 100,00" in r, r)

        total_marco = db.total_periodo(uid, "gasto", "2026-03-01", "2026-03-31")
        checar("marco conta so a primeira parcela", total_marco == 10000,
               str(total_marco))

        # Gasto simples sem dizer conta nao quebra.
        brain.processar(uid, "gastei 45 no mercado", hoje)
        checar("gasto sem conta continua funcionando",
               db.total_periodo(uid, "gasto", "2026-03-01", "2026-03-31") == 14500,
               str(db.total_periodo(uid, "gasto", "2026-03-01", "2026-03-31")))


def testar_conversa_contas_fixas() -> None:
    print(NL + "[conversa: contas fixas entram sozinhas]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)

        db.criar_recorrencia(uid, "gasto", 150000, "moradia", "aluguel",
                             conta_id=cc, dia_do_mes=5, inicio_em="2026-01-05")

        # So de conversar, as contas fixas vencidas aparecem.
        brain.processar(uid, "gastei 45 no mercado", date(2026, 3, 12))
        total = db.total_periodo(uid, "gasto", "2026-01-01", "2026-03-31")
        checar("aluguel de 3 meses entrou sozinho", total == 450000 + 4500,
               str(total))

        # E nao duplica a cada mensagem.
        brain.processar(uid, "gastei 10 no cafe", date(2026, 3, 12))
        total = db.total_periodo(uid, "gasto", "2026-01-01", "2026-03-31")
        checar("segunda mensagem nao duplica as fixas", total == 450000 + 4500 + 1000,
               str(total))


def testar_conversa_alerta_orcamento() -> None:
    print(NL + "[conversa: alerta de orcamento]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)
        hoje = date(2026, 3, 12)
        db.definir_orcamento(uid, "mercado", 10000)   # R$ 100,00

        r = brain.processar(uid, "gastei 50 no mercado", hoje)
        checar("50% nao alerta", "orcamento" not in _sem_acento_min(r), r)

        r = brain.processar(uid, "gastei 35 no mercado", hoje)
        checar("85% avisa", "orcamento" in _sem_acento_min(r), r)
        checar("alerta mostra quanto resta", "R$ 15,00" in r, r)

        r = brain.processar(uid, "gastei 40 no mercado", hoje)
        checar("estouro avisa", "estourou" in _sem_acento_min(r), r)


def _sem_acento_min(texto: str) -> str:
    import unicodedata
    return "".join(
        c for c in unicodedata.normalize("NFD", texto.lower())
        if unicodedata.category(c) != "Mn"
    )


def testar_conversa_saldo_e_fatura() -> None:
    print(NL + "[conversa: saldo e fatura]")
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)
        hoje = date(2026, 3, 12)

        brain.processar(uid, "comprei tenis 300 no cartao", hoje)

        r = brain.processar(uid, "qual meu saldo?", hoje)
        checar("saldo lista a conta corrente", "Nubank" in r, r)
        checar("saldo mostra o valor da corrente", "R$ 1.000,00" in r, r)
        checar("saldo mostra a divida do cartao", "R$ 300,00" in r, r)

        r = brain.processar(uid, "como esta minha fatura?", hoje)
        checar("fatura mostra o vencimento", "17 de abril" in r, r)
        checar("fatura mostra o total", "R$ 300,00" in r, r)

        r = brain.processar(uid, "como esta meu orcamento?", hoje)
        checar("sem orcamento definido o bot explica",
               "orcamento" in _sem_acento_min(r), r)


# --------------------------------------------------------------------------
# Comandos de configuracao
# --------------------------------------------------------------------------

def testar_comandos() -> None:
    print(NL + "[comandos]")
    with tempfile.TemporaryDirectory() as tmp:
        db.DB_PATH = Path(tmp) / "teste.db"
        db.init()
        uid = db.obter_ou_criar_usuario("5511999999999", "Leonardo")
        hoje = date(2026, 3, 12)

        # Frase normal nao e comando: o bot deve continuar tratando como conversa.
        checar("frase comum nao e comando",
               comandos.executar(uid, "gastei 45 no mercado", hoje) is None)
        checar("texto vazio nao e comando",
               comandos.executar(uid, "", hoje) is None)

        # Sem contas ainda.
        r = comandos.executar(uid, "/contas", hoje)
        checar("sem conta o comando explica", r is not None and "nenhuma conta"
               in _sem_acento_min(r), str(r))

        # Cria conta corrente com saldo inicial.
        r = comandos.executar(uid, "/conta nova Nubank corrente 1000", hoje)
        checar("cria conta corrente", "Nubank" in r, r)
        contas = db.listar_contas(uid)
        checar("conta aparece no banco", len(contas) == 1, str(len(contas)))
        checar("saldo inicial em centavos",
               db.saldo_conta(contas[0]["id"], uid) == 100000,
               str(db.saldo_conta(contas[0]["id"], uid)))

        # Valor com virgula tambem.
        comandos.executar(uid, "/conta nova Carteira dinheiro 50,75", hoje)
        carteira = [c for c in db.listar_contas(uid) if c["nome"] == "Carteira"][0]
        checar("aceita valor com virgula",
               db.saldo_conta(carteira["id"], uid) == 5075,
               str(db.saldo_conta(carteira["id"], uid)))

        # Cartao precisa de fechamento e vencimento.
        r = comandos.executar(uid, "/conta nova Visa cartao", hoje)
        checar("cartao sem dias e recusado com explicacao",
               "fechamento" in _sem_acento_min(r), r)

        r = comandos.executar(uid, "/conta nova Visa cartao 0 10 17", hoje)
        checar("cria cartao com os dias", "Visa" in r, r)
        visa = [c for c in db.listar_contas(uid) if c["nome"] == "Visa"][0]
        checar("cartao guarda fechamento", visa["dia_fechamento"] == 10)

        r = comandos.executar(uid, "/conta nova Cripto bitcoin", hoje)
        checar("tipo invalido vira mensagem amigavel",
               "tipo" in _sem_acento_min(r), r)

        r = comandos.executar(uid, "/contas", hoje)
        checar("lista mostra as tres contas",
               all(n in r for n in ("Nubank", "Carteira", "Visa")), r)

        # Orcamento.
        r = comandos.executar(uid, "/orcamento mercado 1000", hoje)
        checar("define orcamento", "Mercado" in r, r)
        orcs = db.listar_orcamentos(uid)
        checar("orcamento gravado em centavos",
               orcs[0]["limite_centavos"] == 100000,
               str(orcs[0]["limite_centavos"]))
        r = comandos.executar(uid, "/orcamento", hoje)
        checar("lista orcamentos", "Mercado" in r, r)
        r = comandos.executar(uid, "/orcamento remover mercado", hoje)
        checar("remove orcamento", db.listar_orcamentos(uid) == [], r)

        # Conta fixa.
        r = comandos.executar(uid, "/fixa nova aluguel 1500 moradia 5 Nubank", hoje)
        checar("cria conta fixa", "aluguel" in _sem_acento_min(r), r)
        fixas = db.listar_recorrencias(uid)
        checar("fixa gravada", len(fixas) == 1, str(len(fixas)))
        checar("fixa com valor certo", fixas[0]["valor_centavos"] == 150000,
               str(fixas[0]["valor_centavos"]))
        checar("fixa no dia certo", fixas[0]["dia_do_mes"] == 5)
        r = comandos.executar(uid, "/fixas", hoje)
        checar("lista fixas", "aluguel" in _sem_acento_min(r), r)

        # Fatura e pagamento.
        lancamentos.registrar(uid, "gasto", 30000, "compras", "tenis",
                              date(2026, 3, 12), conta_id=visa["id"])
        r = comandos.executar(uid, "/faturas", hoje)
        checar("lista faturas em aberto", "R$ 300,00" in r, r)

        r = comandos.executar(uid, "/pagar Visa 2026-04-17 Nubank", hoje)
        checar("paga a fatura", "R$ 300,00" in r, r)
        checar("fatura fica paga",
               db.fatura_paga(uid, visa["id"], "2026-04-17") is True)

        r = comandos.executar(uid, "/pagar Visa 2026-04-17 Nubank", hoje)
        checar("pagar de novo avisa", "ja foi paga" in _sem_acento_min(r), r)

        # Corrigir e apagar por id.
        lid = lancamentos.registrar(uid, "gasto", 4590, "mercado", "feira",
                                    date(2026, 3, 12))[0]
        r = comandos.executar(uid, f"/corrigir {lid} valor=54,90", hoje)
        checar("corrige o valor",
               db.obter_lancamento(lid, uid)["valor_centavos"] == 5490,
               str(db.obter_lancamento(lid, uid)["valor_centavos"]))
        r = comandos.executar(uid, f"/corrigir {lid} categoria=lazer", hoje)
        checar("corrige a categoria",
               db.obter_lancamento(lid, uid)["categoria"] == "lazer", r)
        r = comandos.executar(uid, "/corrigir 99999 valor=10", hoje)
        checar("corrigir id inexistente avisa",
               "nao" in _sem_acento_min(r), r)

        r = comandos.executar(uid, f"/apagar {lid}", hoje)
        checar("apaga por id", db.obter_lancamento(lid, uid) is None, r)

        # Ajuda dos comandos.
        r = comandos.executar(uid, "/ajuda", hoje)
        checar("ajuda lista os comandos", "/conta" in r and "/pagar" in r, r)

        # Comando desconhecido nao fica mudo.
        r = comandos.executar(uid, "/batata", hoje)
        checar("comando desconhecido avisa",
               r is not None and "conheco" in _sem_acento_min(r), str(r))


def testar_comandos_na_conversa() -> None:
    print(NL + "[comandos dentro da conversa]")
    with tempfile.TemporaryDirectory() as tmp:
        db.DB_PATH = Path(tmp) / "teste.db"
        db.init()
        uid = db.obter_ou_criar_usuario("5511999999999", "Leonardo")
        hoje = date(2026, 3, 12)

        # O mesmo ponto de entrada do WhatsApp aceita comando.
        r = brain.processar(uid, "/conta nova Nubank corrente 1000", hoje)
        checar("processar aceita comando", "Nubank" in r, r)
        checar("conta foi criada pelo caminho da conversa",
               len(db.listar_contas(uid)) == 1)

        r = brain.processar(uid, "/ajuda", hoje)
        checar("ajuda de comandos pelo processar", "/pagar" in r, r[:60])

        # E continua tratando frase normal como lancamento.
        r = brain.processar(uid, "gastei 45 no mercado", hoje)
        checar("frase normal ainda registra", "R$ 45,00" in r, r)


# --------------------------------------------------------------------------
# Achados do uso real
# --------------------------------------------------------------------------

def testar_data_com_ano() -> None:
    print(NL + "[data mostra o ano quando precisa]")

    # Parcelamento feito em dezembro cai todo no ano seguinte. Mostrar so
    # "17 de janeiro" faz a pessoa achar que e daqui a um mes no ano corrente.
    hoje = date(2026, 12, 22)
    checar("ano diferente aparece",
           fmt.data_extenso(date(2027, 1, 17), hoje) == "17 de janeiro de 2027",
           fmt.data_extenso(date(2027, 1, 17), hoje))
    checar("mesmo ano nao polui",
           fmt.data_extenso(date(2026, 4, 17), hoje) == "17 de abril",
           fmt.data_extenso(date(2026, 4, 17), hoje))
    checar("sem referencia continua como antes",
           fmt.data_extenso(date(2026, 4, 17)) == "17 de abril",
           fmt.data_extenso(date(2026, 4, 17)))

    # E a resposta do bot tem que usar isso.
    with tempfile.TemporaryDirectory() as tmp:
        uid, cc, cartao = _cenario(tmp)
        r = brain.processar(uid, "comprei geladeira 2400 em 12x no cartao", hoje)
        checar("resposta do parcelamento mostra o ano", "de 2027" in r, r)
        r = brain.processar(uid, "como esta minha fatura?", hoje)
        checar("fatura mostra o ano", "de 2027" in r, r[:200])


def testar_categorias_de_compra() -> None:
    print(NL + "[categorias de eletro e movel]")
    hoje = date(2026, 3, 12)
    for palavra in ("geladeira", "fogao", "microondas", "maquina de lavar",
                    "sofa", "cama", "tv", "ar condicionado"):
        _, args = parser_local.interpretar(f"comprei {palavra} 1200", hoje)[0]
        checar(f"{palavra} e compras", args["categoria"] == "compras",
               f"{palavra} -> {args['categoria']}")


def testar_categorias_nao_regrediram() -> None:
    print(NL + "[categorias que ja existiam continuam onde estavam]")
    hoje = date(2026, 3, 12)

    # Oculos de grau e despesa de SAUDE, nao de compras. Ao acrescentar
    # eletro/movel em 'compras' eu movi 'oculos' sem querer; este teste existe
    # para isso nao acontecer de novo em silencio.
    esperado = {
        "oculos": "saude", "academia": "saude", "remedio": "saude",
        "livro": "educacao", "curso": "educacao",
        "movel": "moradia", "moveis": "moradia",
        "jogo": "lazer", "cinema": "lazer",
        "netflix": "assinaturas",
        "uber": "transporte", "mercado": "mercado", "almoco": "alimentacao",
    }
    for palavra, categoria in esperado.items():
        achou = parser_local.detectar_categoria(
            f"comprei {palavra} 450", parser_local.PALAVRAS_GASTO, "outros"
        )
        checar(f"{palavra} continua em {categoria}", achou == categoria,
               f"{palavra} -> {achou}")


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    print("=" * 60)
    print("  finance-bot · núcleo financeiro")
    print("=" * 60)

    testar_fatura()
    testar_parcelas()
    testar_contas()
    testar_migracao()
    testar_lancar_no_cartao()
    testar_parcelamento()
    testar_transferencia_e_saldo()
    testar_fatura_e_pagamento()
    testar_faturas_em_aberto()
    testar_corrigir_pagamento_de_fatura()
    testar_quitacao_por_valor()
    testar_recorrencias()
    testar_recorrencia_apos_falha()
    testar_recorrencia_dia_curto()
    testar_recorrencia_limites()
    testar_recorrencia_no_cartao()
    testar_orcamento()
    testar_editar_lancamento()
    testar_apagar_lancamento()
    testar_parser_cartao_e_parcelas()
    testar_conversa_no_cartao()
    testar_conversa_contas_fixas()
    testar_conversa_alerta_orcamento()
    testar_conversa_saldo_e_fatura()
    testar_comandos()
    testar_comandos_na_conversa()
    testar_data_com_ano()
    testar_categorias_de_compra()
    testar_categorias_nao_regrediram()

    print("\n" + "=" * 60)
    if FALHAS:
        print(f"  {len(FALHAS)} FALHA(S): {', '.join(FALHAS)}")
        return 1
    print("  Tudo passou.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
