/* Regras financeiras puras — espelho de app/regras.py.
 *
 * ATENÇÃO: este arquivo existe DUAS VEZES no projeto, aqui e em Python. Isso é
 * dívida conhecida, não descuido: enquanto o PWA não tiver servidor, as duas
 * metades precisam calcular fatura e parcela sozinhas. A defesa contra elas
 * divergirem em silêncio é a bateria de testes idêntica dos dois lados
 * (tests/test_financas.py e tests/test_pwa.js). Mudou aqui, mude lá.
 *
 * No dia em que o app virar cliente de uma API, este arquivo some.
 */

(function (window) {
  'use strict';

  /* Mês aqui é 1..12, como em Python — NÃO o 0..11 do Date. A conversão
     acontece só na fronteira, ao criar ou ler um Date. Misturar as duas
     convenções no meio da conta é a origem clássica do bug de "um mês". */

  function diasNoMes(ano, mes) {
    // Dia 0 do mês seguinte = último dia deste mês. Cobre bissexto de graça.
    return new Date(ano, mes, 0).getDate();
  }

  /* Encaixa o dia no mês: 31 em fevereiro vira 28 (ou 29, em bissexto). */
  function diaValido(ano, mes, dia) {
    return Math.min(dia, diasNoMes(ano, mes));
  }

  function somarMeses(ano, mes, delta) {
    const total = ano * 12 + (mes - 1) + delta;
    const m = ((total % 12) + 12) % 12;          // seguro para delta negativo
    return [Math.floor(total / 12), m + 1];
  }

  /* Mesma data `delta` meses depois, encaixando o dia no mês de destino.
     31 de janeiro + 1 mês = 28 de fevereiro. */
  function somarMesesData(d, delta) {
    const [ano, mes] = somarMeses(d.getFullYear(), d.getMonth() + 1, delta);
    return new Date(ano, mes - 1, diaValido(ano, mes, d.getDate()));
  }

  /* Data de vencimento da fatura em que esta compra cai.
   *
   * A fatura é identificada pelo seu vencimento porque é assim que a pessoa
   * pensa nela ("a fatura de março"). Guardar essa data no lançamento, em vez
   * de recalcular na consulta, congela o histórico: mudar o dia de fechamento
   * do cartão afeta só as compras futuras.
   */
  function vencimentoDaFatura(compra, fechamento, vencimento) {
    let ano = compra.getFullYear();
    let mes = compra.getMonth() + 1;

    // O próprio dia do fechamento já pertence à fatura seguinte.
    if (compra.getDate() >= fechamento) {
      [ano, mes] = somarMeses(ano, mes, 1);
    }

    // Vencimento igual ou anterior ao fechamento só pode cair no mês seguinte
    // ao do fechamento — senão a fatura venceria antes de fechar.
    if (vencimento <= fechamento) {
      [ano, mes] = somarMeses(ano, mes, 1);
    }

    return new Date(ano, mes - 1, diaValido(ano, mes, vencimento));
  }

  /* Divide um total em n parcelas que somam exatamente o total.
   *
   * O resto é espalhado um centavo por parcela, começando pela primeira —
   * nunca jogado inteiro na primeira. R$ 1,00 em 7x vira 15+15+14+14+14+14+14,
   * não 16+14*6: assim duas parcelas nunca diferem em mais de um centavo.
   */
  function dividirParcelas(totalCentavos, n) {
    if (!Number.isInteger(n) || n <= 0) {
      throw new Error('número de parcelas precisa ser maior que zero');
    }
    const base = Math.floor(totalCentavos / n);
    const resto = totalCentavos - base * n;

    const partes = [];
    for (let i = 0; i < n; i++) {
      partes.push(base + (i < resto ? 1 : 0));
    }
    return partes;
  }

  window.Regras = {
    diasNoMes, diaValido, somarMeses, somarMesesData,
    vencimentoDaFatura, dividirParcelas,
  };
}(typeof window === 'undefined' ? globalThis : window));
