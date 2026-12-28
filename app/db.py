"""Camada de persistência (SQLite).

Valores monetários são SEMPRE inteiros em centavos. Nenhum float toca o banco.
"""

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Iterator, Optional

from .config import DB_PATH

CATEGORIAS_GASTO = [
    "alimentacao",
    "mercado",
    "transporte",
    "moradia",
    "saude",
    "educacao",
    "lazer",
    "compras",
    "servicos",
    "assinaturas",
    "outros",
]

CATEGORIAS_RECEITA = [
    "salario",
    "freelance",
    "vendas",
    "rendimentos",
    "outros",
]

TIPOS_CONTA = ["corrente", "dinheiro", "poupanca", "cartao"]

# Rótulos bonitos para exibição.
ROTULOS = {
    "alimentacao": "Alimentação",
    "mercado": "Mercado",
    "transporte": "Transporte",
    "moradia": "Moradia",
    "saude": "Saúde",
    "educacao": "Educação",
    "lazer": "Lazer",
    "compras": "Compras",
    "servicos": "Serviços",
    "assinaturas": "Assinaturas",
    "salario": "Salário",
    "freelance": "Freelance",
    "vendas": "Vendas",
    "rendimentos": "Rendimentos",
    "outros": "Outros",
    "transferencia": "Transferência",
}

# Colunas de `lancamentos`, num só lugar: o SCHEMA e a migração precisam
# montar exatamente a mesma tabela, senão um banco novo e um banco migrado
# divergem em silêncio.
COLUNAS_LANCAMENTOS = """
    id               INTEGER PRIMARY KEY,
    usuario_id       INTEGER NOT NULL REFERENCES usuarios(id),
    tipo             TEXT    NOT NULL
                     CHECK (tipo IN ('gasto', 'receita', 'transferencia')),
    valor_centavos   INTEGER NOT NULL CHECK (valor_centavos > 0),
    categoria        TEXT    NOT NULL,
    descricao        TEXT    NOT NULL,
    ocorrido_em      TEXT    NOT NULL,
    criado_em        TEXT    NOT NULL,
    mensagem_bruta   TEXT,
    -- De onde saiu / onde entrou. NULL nos lançamentos anteriores às contas.
    conta_id         INTEGER REFERENCES contas(id),
    -- Só em transferência: para onde foi.
    conta_destino_id INTEGER REFERENCES contas(id),
    -- Vencimento da fatura em que a compra caiu. NULL fora do cartão.
    fatura_em        TEXT,
    parcela_grupo    TEXT,
    parcela_num      INTEGER,
    parcela_total    INTEGER,
    recorrencia_id   INTEGER REFERENCES recorrencias(id)
"""

SCHEMA = f"""
CREATE TABLE IF NOT EXISTS usuarios (
    id          INTEGER PRIMARY KEY,
    telefone    TEXT    NOT NULL UNIQUE,
    nome        TEXT,
    criado_em   TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS contas (
    id                     INTEGER PRIMARY KEY,
    usuario_id             INTEGER NOT NULL REFERENCES usuarios(id),
    nome                   TEXT    NOT NULL,
    tipo                   TEXT    NOT NULL
                           CHECK (tipo IN ('corrente','dinheiro','poupanca','cartao')),
    saldo_inicial_centavos INTEGER NOT NULL DEFAULT 0,
    -- Só para cartão de crédito. Sem os dois, a fatura fica indefinida.
    dia_fechamento         INTEGER CHECK (dia_fechamento BETWEEN 1 AND 31),
    dia_vencimento         INTEGER CHECK (dia_vencimento BETWEEN 1 AND 31),
    limite_centavos        INTEGER,
    arquivada              INTEGER NOT NULL DEFAULT 0,
    criado_em              TEXT    NOT NULL,
    UNIQUE (usuario_id, nome)
);

CREATE TABLE IF NOT EXISTS recorrencias (
    id                 INTEGER PRIMARY KEY,
    usuario_id         INTEGER NOT NULL REFERENCES usuarios(id),
    tipo               TEXT    NOT NULL CHECK (tipo IN ('gasto', 'receita')),
    valor_centavos     INTEGER NOT NULL CHECK (valor_centavos > 0),
    categoria          TEXT    NOT NULL,
    descricao          TEXT    NOT NULL,
    conta_id           INTEGER REFERENCES contas(id),
    dia_do_mes         INTEGER NOT NULL CHECK (dia_do_mes BETWEEN 1 AND 31),
    inicio_em          TEXT    NOT NULL,
    fim_em             TEXT,
    ativa              INTEGER NOT NULL DEFAULT 1,
    -- Competência (AAAA-MM) já materializada. Guardar a competência, e não a
    -- data, é o que torna a materialização idempotente.
    ultima_competencia TEXT,
    criado_em          TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS orcamentos (
    id              INTEGER PRIMARY KEY,
    usuario_id      INTEGER NOT NULL REFERENCES usuarios(id),
    categoria       TEXT    NOT NULL,
    limite_centavos INTEGER NOT NULL CHECK (limite_centavos > 0),
    criado_em       TEXT    NOT NULL,
    UNIQUE (usuario_id, categoria)
);

CREATE TABLE IF NOT EXISTS lancamentos ({COLUNAS_LANCAMENTOS});

-- O WhatsApp reentrega webhooks quando não recebe 200 a tempo. Sem esta
-- tabela, uma reentrega lançaria o mesmo gasto duas vezes.
CREATE TABLE IF NOT EXISTS mensagens_processadas (
    id           TEXT PRIMARY KEY,
    processado_em TEXT NOT NULL
);
"""


# Índices à parte do SCHEMA: eles tocam colunas que, num banco antigo, só
# existem depois da migração. Criar antes quebraria o `init()`.
INDICES = """
CREATE INDEX IF NOT EXISTS idx_lanc_usuario_data
    ON lancamentos (usuario_id, ocorrido_em);

CREATE INDEX IF NOT EXISTS idx_lanc_fatura
    ON lancamentos (conta_id, fatura_em);

CREATE INDEX IF NOT EXISTS idx_lanc_parcela
    ON lancamentos (parcela_grupo);
"""


@contextmanager
def conectar() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init() -> None:
    with conectar() as conn:
        conn.executescript(SCHEMA)
    _migrar_lancamentos()
    with conectar() as conn:
        conn.executescript(INDICES)


def _migrar_lancamentos() -> None:
    """Leva um banco do esquema antigo (só gasto/receita) para o novo.

    Por que reconstruir a tabela em vez de `ALTER TABLE ADD COLUMN`: o esquema
    antigo tem `CHECK (tipo IN ('gasto','receita'))`, e o SQLite não sabe
    alterar um CHECK. Sem a reconstrução, toda transferência — inclusive o
    pagamento de fatura — seria rejeitada num banco que já existia.

    É idempotente: se `conta_id` já existe, não faz nada.
    """
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        colunas = {
            linha["name"]
            for linha in conn.execute("PRAGMA table_info(lancamentos)")
        }
        if not colunas or "conta_id" in colunas:
            return  # banco novo (o SCHEMA já criou certo) ou já migrado

        # Só as colunas que existem nos dois esquemas atravessam a cópia.
        antigas = [
            c for c in (
                "id", "usuario_id", "tipo", "valor_centavos", "categoria",
                "descricao", "ocorrido_em", "criado_em", "mensagem_bruta",
            )
            if c in colunas
        ]
        lista = ", ".join(antigas)

        # Chave estrangeira desligada durante a troca: o DROP da tabela antiga
        # aconteceria com as referências ainda apontando para ela.
        conn.execute("PRAGMA foreign_keys = OFF")
        conn.execute("BEGIN")
        conn.execute(f"CREATE TABLE lancamentos_novo ({COLUNAS_LANCAMENTOS})")
        conn.execute(
            f"INSERT INTO lancamentos_novo ({lista}) SELECT {lista} FROM lancamentos"
        )
        conn.execute("DROP TABLE lancamentos")
        conn.execute("ALTER TABLE lancamentos_novo RENAME TO lancamentos")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_lanc_usuario_data"
            " ON lancamentos (usuario_id, ocorrido_em)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_lanc_fatura"
            " ON lancamentos (conta_id, fatura_em)"
        )
        conn.commit()

        # Garante que a troca não deixou referência quebrada para trás.
        quebradas = conn.execute("PRAGMA foreign_key_check").fetchall()
        if quebradas:
            raise RuntimeError(
                f"migração deixou {len(quebradas)} referência(s) quebrada(s)"
            )
    finally:
        conn.close()


def _agora() -> str:
    return datetime.now(timezone.utc).isoformat()


# --------------------------------------------------------------------------
# Usuários
# --------------------------------------------------------------------------

def obter_ou_criar_usuario(telefone: str, nome: Optional[str] = None) -> int:
    with conectar() as conn:
        linha = conn.execute(
            "SELECT id FROM usuarios WHERE telefone = ?", (telefone,)
        ).fetchone()
        if linha:
            if nome:
                conn.execute(
                    "UPDATE usuarios SET nome = ? WHERE id = ? AND nome IS NULL",
                    (nome, linha["id"]),
                )
            return linha["id"]

        cur = conn.execute(
            "INSERT INTO usuarios (telefone, nome, criado_em) VALUES (?, ?, ?)",
            (telefone, nome, _agora()),
        )
        return cur.lastrowid


# --------------------------------------------------------------------------
# Contas / carteiras
# --------------------------------------------------------------------------

def _validar_dia(nome_campo: str, dia: Optional[int]) -> None:
    if dia is None:
        return
    if not isinstance(dia, int) or not 1 <= dia <= 31:
        raise ValueError(f"{nome_campo} precisa ser um dia entre 1 e 31 (recebi {dia!r})")


def criar_conta(
    usuario_id: int,
    nome: str,
    tipo: str,
    saldo_inicial_centavos: int = 0,
    dia_fechamento: Optional[int] = None,
    dia_vencimento: Optional[int] = None,
    limite_centavos: Optional[int] = None,
) -> int:
    if tipo not in TIPOS_CONTA:
        raise ValueError(
            f"tipo de conta invalido: {tipo!r}. Use um de {TIPOS_CONTA}"
        )

    _validar_dia("dia_fechamento", dia_fechamento)
    _validar_dia("dia_vencimento", dia_vencimento)

    # Cartao sem fechamento e vencimento nao tem como saber em que fatura a
    # compra cai — e esse e o unico motivo de existir o tipo "cartao".
    if tipo == "cartao" and (dia_fechamento is None or dia_vencimento is None):
        raise ValueError(
            "cartao de credito exige dia_fechamento e dia_vencimento"
        )

    with conectar() as conn:
        cur = conn.execute(
            """INSERT INTO contas
               (usuario_id, nome, tipo, saldo_inicial_centavos, dia_fechamento,
                dia_vencimento, limite_centavos, criado_em)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (usuario_id, nome, tipo, saldo_inicial_centavos, dia_fechamento,
             dia_vencimento, limite_centavos, _agora()),
        )
        return cur.lastrowid


def obter_conta(conta_id: int, usuario_id: int) -> Optional[sqlite3.Row]:
    """Le uma conta SEMPRE no escopo do dono — nunca por id solto."""
    with conectar() as conn:
        return conn.execute(
            "SELECT * FROM contas WHERE id = ? AND usuario_id = ?",
            (conta_id, usuario_id),
        ).fetchone()


def listar_contas(
    usuario_id: int, incluir_arquivadas: bool = False
) -> list[sqlite3.Row]:
    sql = "SELECT * FROM contas WHERE usuario_id = ?"
    if not incluir_arquivadas:
        sql += " AND arquivada = 0"
    sql += " ORDER BY arquivada, tipo, nome"
    with conectar() as conn:
        return conn.execute(sql, (usuario_id,)).fetchall()


def arquivar_conta(conta_id: int, usuario_id: int) -> bool:
    """Tira a conta do dia a dia sem apagar o historico ligado a ela."""
    with conectar() as conn:
        cur = conn.execute(
            "UPDATE contas SET arquivada = 1 WHERE id = ? AND usuario_id = ?",
            (conta_id, usuario_id),
        )
        return cur.rowcount > 0


# --------------------------------------------------------------------------
# Lançamentos
# --------------------------------------------------------------------------

def inserir_lancamento(
    usuario_id: int,
    tipo: str,
    valor_centavos: int,
    categoria: str,
    descricao: str,
    ocorrido_em: str,
    mensagem_bruta: str = "",
    *,
    conta_id: Optional[int] = None,
    conta_destino_id: Optional[int] = None,
    fatura_em: Optional[str] = None,
    parcela_grupo: Optional[str] = None,
    parcela_num: Optional[int] = None,
    parcela_total: Optional[int] = None,
    recorrencia_id: Optional[int] = None,
) -> int:
    with conectar() as conn:
        cur = conn.execute(
            """INSERT INTO lancamentos
               (usuario_id, tipo, valor_centavos, categoria, descricao,
                ocorrido_em, criado_em, mensagem_bruta, conta_id,
                conta_destino_id, fatura_em, parcela_grupo, parcela_num,
                parcela_total, recorrencia_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                usuario_id,
                tipo,
                valor_centavos,
                categoria,
                descricao,
                ocorrido_em,
                _agora(),
                mensagem_bruta,
                conta_id,
                conta_destino_id,
                fatura_em,
                parcela_grupo,
                parcela_num,
                parcela_total,
                recorrencia_id,
            ),
        )
        return cur.lastrowid


def obter_lancamento(
    lancamento_id: int, usuario_id: int
) -> Optional[sqlite3.Row]:
    """Le um lancamento SEMPRE no escopo do dono — nunca por id solto."""
    with conectar() as conn:
        return conn.execute(
            "SELECT * FROM lancamentos WHERE id = ? AND usuario_id = ?",
            (lancamento_id, usuario_id),
        ).fetchone()


def total_por_categoria(
    usuario_id: int, tipo: str, inicio: str, fim: str
) -> list[sqlite3.Row]:
    """Soma agrupada por categoria no intervalo [inicio, fim] (datas inclusive)."""
    with conectar() as conn:
        return conn.execute(
            """SELECT categoria, SUM(valor_centavos) AS total, COUNT(*) AS qtd
               FROM lancamentos
               WHERE usuario_id = ? AND tipo = ?
                 AND ocorrido_em BETWEEN ? AND ?
               GROUP BY categoria
               ORDER BY total DESC""",
            (usuario_id, tipo, inicio, fim),
        ).fetchall()


def total_periodo(
    usuario_id: int,
    tipo: str,
    inicio: str,
    fim: str,
    categoria: Optional[str] = None,
) -> int:
    sql = """SELECT COALESCE(SUM(valor_centavos), 0) AS total
             FROM lancamentos
             WHERE usuario_id = ? AND tipo = ?
               AND ocorrido_em BETWEEN ? AND ?"""
    params: list = [usuario_id, tipo, inicio, fim]
    if categoria:
        sql += " AND categoria = ?"
        params.append(categoria)

    with conectar() as conn:
        return conn.execute(sql, params).fetchone()["total"]


# --------------------------------------------------------------------------
# Contas fixas (recorrencias)
# --------------------------------------------------------------------------

def criar_recorrencia(
    usuario_id: int,
    tipo: str,
    valor_centavos: int,
    categoria: str,
    descricao: str,
    dia_do_mes: int,
    inicio_em: str,
    conta_id: Optional[int] = None,
    fim_em: Optional[str] = None,
) -> int:
    with conectar() as conn:
        cur = conn.execute(
            """INSERT INTO recorrencias
               (usuario_id, tipo, valor_centavos, categoria, descricao,
                conta_id, dia_do_mes, inicio_em, fim_em, criado_em)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (usuario_id, tipo, valor_centavos, categoria, descricao, conta_id,
             dia_do_mes, inicio_em, fim_em, _agora()),
        )
        return cur.lastrowid


def listar_recorrencias(
    usuario_id: int, apenas_ativas: bool = True
) -> list[sqlite3.Row]:
    sql = "SELECT * FROM recorrencias WHERE usuario_id = ?"
    if apenas_ativas:
        sql += " AND ativa = 1"
    sql += " ORDER BY dia_do_mes, descricao"
    with conectar() as conn:
        return conn.execute(sql, (usuario_id,)).fetchall()


def pausar_recorrencia(recorrencia_id: int, usuario_id: int) -> bool:
    with conectar() as conn:
        cur = conn.execute(
            "UPDATE recorrencias SET ativa = 0 WHERE id = ? AND usuario_id = ?",
            (recorrencia_id, usuario_id),
        )
        return cur.rowcount > 0


def existe_lancamento_de_recorrencia(
    recorrencia_id: int, usuario_id: int, ocorrido_em: str
) -> bool:
    """Ja existe o lancamento desta conta fixa nesta data?

    Para uma recorrencia o `ocorrido_em` E o vencimento daquele mes, entao o
    par (recorrencia, data) identifica a competencia sem precisar de coluna
    nova. E assim que `materializar_recorrencias` cumpre a promessa de ser
    idempotente mesmo quando o marcador ficou para tras.
    """
    with conectar() as conn:
        linha = conn.execute(
            "SELECT 1 FROM lancamentos"
            " WHERE recorrencia_id = ? AND usuario_id = ? AND ocorrido_em = ?"
            " LIMIT 1",
            (recorrencia_id, usuario_id, ocorrido_em),
        ).fetchone()
    return linha is not None


def marcar_competencia(
    recorrencia_id: int, usuario_id: int, competencia: str
) -> None:
    """Anota ate que competencia (AAAA-MM) esta recorrencia ja foi lancada."""
    with conectar() as conn:
        conn.execute(
            "UPDATE recorrencias SET ultima_competencia = ?"
            " WHERE id = ? AND usuario_id = ?",
            (competencia, recorrencia_id, usuario_id),
        )


# --------------------------------------------------------------------------
# Saldos e faturas
# --------------------------------------------------------------------------

def _soma(conn, sql: str, params: tuple) -> int:
    return conn.execute(sql, params).fetchone()[0] or 0


def saldo_conta(conta_id: int, usuario_id: int) -> int:
    """Saldo atual da conta, em centavos.

    saldo_inicial + receitas + transferências recebidas
                  − despesas − transferências enviadas

    Num cartão de crédito o resultado é **negativo**: é a dívida em aberto.
    Pagar a fatura é uma transferência PARA o cartão, que empurra o saldo de
    volta para zero — por isso a mesma fórmula serve para os dois casos.
    """
    with conectar() as conn:
        conta = conn.execute(
            "SELECT saldo_inicial_centavos FROM contas"
            " WHERE id = ? AND usuario_id = ?",
            (conta_id, usuario_id),
        ).fetchone()
        if conta is None:
            raise ValueError(f"conta {conta_id} não existe ou não é deste usuário")

        entra = _soma(
            conn,
            "SELECT SUM(valor_centavos) FROM lancamentos"
            " WHERE usuario_id = ? AND conta_id = ? AND tipo = 'receita'",
            (usuario_id, conta_id),
        ) + _soma(
            conn,
            "SELECT SUM(valor_centavos) FROM lancamentos"
            " WHERE usuario_id = ? AND conta_destino_id = ?"
            "   AND tipo = 'transferencia'",
            (usuario_id, conta_id),
        )
        sai = _soma(
            conn,
            "SELECT SUM(valor_centavos) FROM lancamentos"
            " WHERE usuario_id = ? AND conta_id = ?"
            "   AND tipo IN ('gasto', 'transferencia')",
            (usuario_id, conta_id),
        )
        return conta["saldo_inicial_centavos"] + entra - sai


def total_fatura(usuario_id: int, conta_id: int, fatura_em: str) -> int:
    """Soma das COMPRAS da fatura — o pagamento dela não entra nesta conta."""
    with conectar() as conn:
        return _soma(
            conn,
            "SELECT SUM(valor_centavos) FROM lancamentos"
            " WHERE usuario_id = ? AND conta_id = ? AND fatura_em = ?"
            "   AND tipo = 'gasto'",
            (usuario_id, conta_id, fatura_em),
        )


def itens_fatura(
    usuario_id: int, conta_id: int, fatura_em: str
) -> list[sqlite3.Row]:
    with conectar() as conn:
        return conn.execute(
            """SELECT * FROM lancamentos
               WHERE usuario_id = ? AND conta_id = ? AND fatura_em = ?
                 AND tipo = 'gasto'
               ORDER BY ocorrido_em, id""",
            (usuario_id, conta_id, fatura_em),
        ).fetchall()


def pago_da_fatura(usuario_id: int, conta_id: int, fatura_em: str) -> int:
    """Pagamento é a transferência PARA o cartão com a mesma data de vencimento
    — é assim que ele fica amarrado à fatura que quita, e não a um mês
    qualquer. Soma todos porque dá para pagar em pedaços."""
    with conectar() as conn:
        return _soma(
            conn,
            "SELECT SUM(valor_centavos) FROM lancamentos"
            " WHERE usuario_id = ? AND conta_destino_id = ? AND fatura_em = ?"
            "   AND tipo = 'transferencia'",
            (usuario_id, conta_id, fatura_em),
        )


def restante_da_fatura(usuario_id: int, conta_id: int, fatura_em: str) -> int:
    """Quanto falta. Pagar a mais não vira troco: sem o max, sairia dívida
    negativa."""
    return max(0, total_fatura(usuario_id, conta_id, fatura_em)
               - pago_da_fatura(usuario_id, conta_id, fatura_em))


def fatura_paga(usuario_id: int, conta_id: int, fatura_em: str) -> bool:
    """Paga é quando o dinheiro cobre, não quando existe um pagamento qualquer.

    O `total > 0` importa: "coberta" com total zero não afirma nada, e uma
    fatura sem compra passaria por paga.
    """
    total = total_fatura(usuario_id, conta_id, fatura_em)
    return total > 0 and pago_da_fatura(usuario_id, conta_id, fatura_em) >= total


def faturas_em_aberto(usuario_id: int, conta_id: int) -> list[sqlite3.Row]:
    """Faturas do cartão ainda não cobertas, da mais antiga para a mais nova.

    `total` é a soma das compras; `restante`, o que falta pagar.
    """
    with conectar() as conn:
        # O COALESCE importa: sem pagamento nenhum a soma é NULL, o restante
        # viraria NULL e justamente a fatura intocada sumiria da lista.
        return conn.execute(
            """SELECT fatura_em, SUM(valor_centavos) AS total, COUNT(*) AS qtd,
                      SUM(valor_centavos) - COALESCE((
                          SELECT SUM(valor_centavos) FROM lancamentos
                          WHERE usuario_id = ? AND conta_destino_id = ?
                            AND tipo = 'transferencia'
                            AND fatura_em = compras.fatura_em
                      ), 0) AS restante
               FROM lancamentos AS compras
               WHERE usuario_id = ? AND conta_id = ? AND tipo = 'gasto'
                 AND fatura_em IS NOT NULL
               GROUP BY fatura_em
               HAVING restante > 0
               ORDER BY fatura_em""",
            (usuario_id, conta_id, usuario_id, conta_id),
        ).fetchall()


def listar_recentes(usuario_id: int, limite: int = 10) -> list[sqlite3.Row]:
    with conectar() as conn:
        return conn.execute(
            """SELECT id, tipo, valor_centavos, categoria, descricao, ocorrido_em,
                      conta_id, conta_destino_id, fatura_em,
                      parcela_num, parcela_total
               FROM lancamentos
               WHERE usuario_id = ?
               ORDER BY id DESC
               LIMIT ?""",
            (usuario_id, limite),
        ).fetchall()


def apagar_ultimo(usuario_id: int) -> Optional[sqlite3.Row]:
    """Apaga o lançamento mais recente do usuário e devolve o que foi apagado."""
    with conectar() as conn:
        linha = conn.execute(
            """SELECT id, tipo, valor_centavos, categoria, descricao
               FROM lancamentos WHERE usuario_id = ?
               ORDER BY id DESC LIMIT 1""",
            (usuario_id,),
        ).fetchone()
        if linha is None:
            return None
        conn.execute("DELETE FROM lancamentos WHERE id = ?", (linha["id"],))
        return linha


# --------------------------------------------------------------------------
# Orcamento por categoria
# --------------------------------------------------------------------------

def definir_orcamento(usuario_id: int, categoria: str, limite_centavos: int) -> None:
    """Cria ou atualiza o limite da categoria. Redefinir sobrescreve."""
    if limite_centavos <= 0:
        raise ValueError("o limite do orcamento precisa ser maior que zero")

    with conectar() as conn:
        conn.execute(
            """INSERT INTO orcamentos (usuario_id, categoria, limite_centavos,
                                       criado_em)
               VALUES (?, ?, ?, ?)
               ON CONFLICT (usuario_id, categoria)
               DO UPDATE SET limite_centavos = excluded.limite_centavos""",
            (usuario_id, categoria, limite_centavos, _agora()),
        )


def listar_orcamentos(usuario_id: int) -> list[sqlite3.Row]:
    with conectar() as conn:
        return conn.execute(
            "SELECT * FROM orcamentos WHERE usuario_id = ? ORDER BY categoria",
            (usuario_id,),
        ).fetchall()


def remover_orcamento(usuario_id: int, categoria: str) -> bool:
    with conectar() as conn:
        cur = conn.execute(
            "DELETE FROM orcamentos WHERE usuario_id = ? AND categoria = ?",
            (usuario_id, categoria),
        )
        return cur.rowcount > 0


# --------------------------------------------------------------------------
# Corrigir e apagar
# --------------------------------------------------------------------------

CAMPOS_EDITAVEIS = {
    "valor_centavos", "categoria", "descricao", "ocorrido_em",
    "conta_id", "fatura_em",
}


def atualizar_lancamento(
    lancamento_id: int, usuario_id: int, campos: dict
) -> bool:
    """Atualiza os campos dados, sempre no escopo do dono.

    Recusa nome de coluna fora da lista branca: os campos chegam de fora, e
    montar SQL com chave de dicionario sem filtrar e injecao servida.
    """
    desconhecidos = set(campos) - CAMPOS_EDITAVEIS
    if desconhecidos:
        raise ValueError(f"campo nao editavel: {sorted(desconhecidos)}")
    if not campos:
        return False

    atribuicoes = ", ".join(f"{c} = ?" for c in campos)
    valores = list(campos.values()) + [lancamento_id, usuario_id]

    with conectar() as conn:
        cur = conn.execute(
            f"UPDATE lancamentos SET {atribuicoes}"
            " WHERE id = ? AND usuario_id = ?",
            valores,
        )
        return cur.rowcount > 0


def apagar_lancamento(
    lancamento_id: int, usuario_id: int
) -> Optional[sqlite3.Row]:
    """Apaga um lancamento especifico e devolve o que saiu (ou None)."""
    with conectar() as conn:
        linha = conn.execute(
            "SELECT * FROM lancamentos WHERE id = ? AND usuario_id = ?",
            (lancamento_id, usuario_id),
        ).fetchone()
        if linha is None:
            return None
        conn.execute(
            "DELETE FROM lancamentos WHERE id = ? AND usuario_id = ?",
            (lancamento_id, usuario_id),
        )
        return linha


def apagar_grupo_parcelas(usuario_id: int, parcela_grupo: str) -> int:
    """Apaga todas as parcelas do mesmo parcelamento. Devolve quantas sairam."""
    with conectar() as conn:
        cur = conn.execute(
            "DELETE FROM lancamentos WHERE usuario_id = ? AND parcela_grupo = ?",
            (usuario_id, parcela_grupo),
        )
        return cur.rowcount


# --------------------------------------------------------------------------
# Idempotência de webhooks
# --------------------------------------------------------------------------

def marcar_processada(message_id: str) -> bool:
    """Devolve True se a mensagem é nova; False se já foi processada antes."""
    with conectar() as conn:
        try:
            conn.execute(
                "INSERT INTO mensagens_processadas (id, processado_em) VALUES (?, ?)",
                (message_id, _agora()),
            )
            return True
        except sqlite3.IntegrityError:
            return False
