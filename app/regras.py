"""Regras financeiras puras — sem banco, sem rede. Só data e aritmética."""

import calendar
from datetime import date


def somar_meses(ano: int, mes: int, delta: int) -> tuple[int, int]:
    total = ano * 12 + (mes - 1) + delta
    return total // 12, total % 12 + 1


def dia_valido(ano: int, mes: int, dia: int) -> int:
    """Encaixa o dia no mês: 31 em fevereiro vira 28 (ou 29 em bissexto)."""
    return min(dia, calendar.monthrange(ano, mes)[1])


def somar_meses_data(d: date, delta: int) -> date:
    """Mesma data `delta` meses depois, encaixando o dia no mês de destino.

    31 de janeiro + 1 mês = 28 de fevereiro (ou 29, em bissexto).
    """
    ano, mes = somar_meses(d.year, d.month, delta)
    return date(ano, mes, dia_valido(ano, mes, d.day))


def vencimento_da_fatura(compra: date, fechamento: int, vencimento: int) -> date:
    """Data de vencimento da fatura em que esta compra cai.

    A fatura é identificada pelo seu vencimento porque é assim que a pessoa
    pensa nela ("a fatura de março"). Guardar essa data no lançamento, em vez
    de recalcular na consulta, congela o histórico: se o cliente mudar o dia de
    fechamento do cartão, as faturas antigas continuam como estavam.
    """
    ano, mes = compra.year, compra.month

    # O próprio dia do fechamento já pertence à fatura seguinte.
    if compra.day >= fechamento:
        ano, mes = somar_meses(ano, mes, 1)

    # Vencimento igual ou anterior ao fechamento só pode cair no mês seguinte
    # ao do fechamento — senão a fatura venceria antes de fechar.
    if vencimento <= fechamento:
        ano, mes = somar_meses(ano, mes, 1)

    return date(ano, mes, dia_valido(ano, mes, vencimento))


def dividir_parcelas(total_centavos: int, n: int) -> list[int]:
    """Divide um total em n parcelas que somam exatamente o total.

    O resto é espalhado um centavo por parcela, começando pela primeira —
    nunca jogado inteiro na primeira. R$ 1,00 em 7x vira 15+15+14+14+14+14+14,
    não 16+14*6: assim duas parcelas nunca diferem em mais de um centavo.
    """
    if n <= 0:
        raise ValueError("número de parcelas precisa ser maior que zero")

    base, resto = divmod(total_centavos, n)
    return [base + (1 if i < resto else 0) for i in range(n)]
