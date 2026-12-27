/* Testes da camada de dados do PWA — rodam em node, sem navegador.
 *
 *     node tests/test_pwa_dados.js
 *
 * Espelham tests/test_financas.py: o app precisa calcular fatura, parcela,
 * saldo e pagamento exatamente como o núcleo Python. Mudou de um lado, mude do
 * outro e rode as duas baterias.
 */

const fs = require('fs');
const path = require('path');

const PWA = path.join(__dirname, '..', 'pwa');

function carregarFabrica() {
  const fonte = ['regras.js', 'dados.js']
    .map((a) => fs.readFileSync(path.join(PWA, a), 'utf8'))
    .join('\n;\n');
  const janela = {};
  // eslint-disable-next-line no-new-func
  new Function('window', fonte)(janela);
  if (!janela.criarDados) throw new Error('dados.js não publicou window.criarDados');
  return janela.criarDados;
}

const criarDados = carregarFabrica();

/* localStorage de mentira: um objeto com a mesma interface. */
function armazenamentoFalso(inicial) {
  const mapa = new Map(inicial ? Object.entries(inicial) : []);
  return {
    getItem: (k) => (mapa.has(k) ? mapa.get(k) : null),
    setItem: (k, v) => mapa.set(k, String(v)),
    removeItem: (k) => mapa.delete(k),
    _bruto: () => Object.fromEntries(mapa),
  };
}

const CHAVE = 'financebot.dados.v1';

let passou = 0;
const falhas = [];
const grupo = (n) => console.log('\n[' + n + ']');

function checar(nome, ok, detalhe) {
  if (ok) { passou++; console.log('  ok   ' + nome); }
  else { falhas.push(nome); console.log('  FALHA ' + nome + ' ' + (detalhe === undefined ? '' : detalhe)); }
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const soma = (xs) => xs.reduce((a, b) => a + b, 0);

/* Cenário: conta corrente com R$ 1.000 e cartão que fecha 10 / vence 17. */
function cenario() {
  const D = criarDados(armazenamentoFalso());
  const cc = D.criarConta({ nome: 'Nubank', tipo: 'corrente', saldoInicialCentavos: 100000 });
  const cartao = D.criarConta({
    nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17,
  });
  return { D, cc, cartao };
}

// ---------------------------------------------------------------------------

function testarMigracao() {
  grupo('migração do localStorage antigo');

  // Formato v1 exatamente como está nos aparelhos hoje.
  const antigo = {
    versao: 1,
    lancamentos: [
      { id: 1700000000001, tipo: 'gasto', valorCentavos: 4590, categoria: 'mercado',
        descricao: 'compra da semana', data: '2026-08-11', criadoEm: '2026-08-11T12:00:00Z' },
      { id: 1700000000002, tipo: 'receita', valorCentavos: 300000, categoria: 'salario',
        descricao: 'salario', data: '2026-08-05', criadoEm: '2026-08-05T12:00:00Z' },
    ],
  };
  const store = armazenamentoFalso({ [CHAVE]: JSON.stringify(antigo) });
  const D = criarDados(store);

  checar('migra para a versão 3', D.estado().versao === 3, String(D.estado().versao));
  checar('não perde lançamento', D.estado().lancamentos.length === 2,
    String(D.estado().lancamentos.length));
  checar('soma preservada',
    soma(D.estado().lancamentos.map((l) => l.valorCentavos)) === 304590);
  checar('descrição preservada',
    D.estado().lancamentos[0].descricao === 'compra da semana');
  checar('ganha lista de contas vazia', igual(D.contas(), []), JSON.stringify(D.contas()));
  checar('lançamento antigo fica sem conta',
    D.estado().lancamentos.every((l) => l.contaId === null));
  checar('ids antigos preservados',
    D.estado().lancamentos[0].id === 1700000000001);

  // Carregar de novo não pode remigrar nem duplicar.
  const D2 = criarDados(store);
  checar('recarregar é idempotente', D2.estado().lancamentos.length === 2,
    String(D2.estado().lancamentos.length));
  checar('continua na versão 3', D2.estado().versao === 3);

  // Armazenamento vazio começa limpo, na versão nova.
  const D3 = criarDados(armazenamentoFalso());
  checar('aparelho novo começa na versão 3', D3.estado().versao === 3);
  checar('aparelho novo começa vazio', D3.estado().lancamentos.length === 0);

  // Lixo no armazenamento não pode derrubar o app. O console.error é o
  // comportamento esperado aqui, então silenciamos para a saída ficar limpa.
  const erroOriginal = console.error;
  console.error = () => {};
  const D4 = criarDados(armazenamentoFalso({ [CHAVE]: '{isso nao e json' }));
  console.error = erroOriginal;
  checar('dado corrompido não quebra', D4.estado().lancamentos.length === 0);
}

function testarMigracaoV3() {
  grupo('migracao v2 -> v3');

  // Acervo v2 de verdade: tem contas e campos de fatura, nao tem recorrencias.
  const v2 = {
    versao: 2, contas: [], orcamentos: [],
    lancamentos: [{ id: 1, tipo: 'gasto', valorCentavos: 5000, categoria: 'mercado',
      descricao: 'feira', data: '2026-11-10', contaId: null, contaDestinoId: null,
      faturaEm: '2026-12-05', parcelaGrupo: 'pabc', parcelaNum: 2, parcelaTotal: 3 }],
  };
  const D = criarDados(armazenamentoFalso({ [CHAVE]: JSON.stringify(v2) }));
  const e = D.estado();
  checar('v2 vira v3', e.versao === 3, String(e.versao));
  checar('ganha recorrencias vazio', Array.isArray(e.recorrencias) && e.recorrencias.length === 0);
  checar('nao perde o lancamento', e.lancamentos.length === 1);
  checar('lancamento antigo ganha recorrenciaId nulo', e.lancamentos[0].recorrenciaId === null);
  // So campos que TEM padrao na migracao pegam o `...l` fora de ordem;
  // valorCentavos sobreviveria de qualquer jeito.
  const antigo = e.lancamentos[0];
  checar('nao mexe no que ja existia',
    antigo.valorCentavos === 5000 && antigo.faturaEm === '2026-12-05'
      && antigo.parcelaGrupo === 'pabc' && antigo.parcelaNum === 2
      && antigo.parcelaTotal === 3,
    JSON.stringify(antigo));

  // Acervo v1 (sem contas) tem de atravessar as duas migracoes de uma vez.
  const v1 = { lancamentos: [{ id: 1, tipo: 'gasto', valorCentavos: 100,
    categoria: 'outros', descricao: 'x', data: '2026-01-01' }] };
  const D1 = criarDados(armazenamentoFalso({ [CHAVE]: JSON.stringify(v1) }));
  checar('v1 chega em v3', D1.estado().versao === 3);
  checar('v1 ganha recorrencias', Array.isArray(D1.estado().recorrencias));
  checar('v1 ganha recorrenciaId', D1.estado().lancamentos[0].recorrenciaId === null);

  // Acervo ja em v3 nao e reescrito.
  const v3 = {
    versao: 3, contas: [], orcamentos: [],
    recorrencias: [{ id: 7, descricao: 'aluguel', valorCentavos: 90000 }],
    lancamentos: [{ ...v2.lancamentos[0], recorrenciaId: 7 }],
  };
  const D3 = criarDados(armazenamentoFalso({ [CHAVE]: JSON.stringify(v3) }));
  checar('v3 passa intacto', JSON.stringify(D3.estado()) === JSON.stringify(v3),
    JSON.stringify(D3.estado()));

  // Quando a migracao roda de fato (restaurar um backup marcado como antigo),
  // o que ja havia de recorrencia tambem tem de sobreviver.
  const D5 = criarDados(armazenamentoFalso());
  D5.substituir(JSON.parse(JSON.stringify({ ...v3, versao: 2 })));
  checar('migracao preserva recorrencias',
    JSON.stringify(D5.estado().recorrencias) === JSON.stringify(v3.recorrencias),
    JSON.stringify(D5.estado().recorrencias));
  checar('migracao preserva recorrenciaId',
    D5.estado().lancamentos[0].recorrenciaId === 7,
    String(D5.estado().lancamentos[0].recorrenciaId));

  // registrar() carrega o campo.
  const D4 = criarDados(armazenamentoFalso());
  const [idSem] = D4.registrar({ tipo: 'gasto', valorCentavos: 100,
    categoria: 'outros', descricao: 'x', data: '2026-12-01' });
  checar('registrar sem recorrencia grava null',
    D4.obterLancamento(idSem).recorrenciaId === null);
  const [idCom] = D4.registrar({ tipo: 'gasto', valorCentavos: 100,
    categoria: 'outros', descricao: 'y', data: '2026-12-01', recorrenciaId: 7 });
  checar('registrar com recorrencia grava o id',
    D4.obterLancamento(idCom).recorrenciaId === 7);

  // Transferencia tambem e lancamento: o v3 nao e remigrado, entao o campo
  // tem de nascer junto.
  const de = D4.criarConta({ nome: 'Origem', tipo: 'corrente' });
  const para = D4.criarConta({ nome: 'Destino', tipo: 'poupanca' });
  D4.transferir({ valorCentavos: 100, origemId: de, destinoId: para,
    data: '2026-12-01' });
  checar('transferir grava recorrenciaId nulo',
    D4.estado().lancamentos.at(-1).recorrenciaId === null);
}

function testarContas() {
  grupo('contas');
  const { D, cc, cartao } = cenario();

  checar('cria duas contas', D.contas().length === 2, String(D.contas().length));
  checar('saldo inicial da corrente', D.saldoConta(cc) === 100000,
    String(D.saldoConta(cc)));
  checar('cartão começa zerado', D.saldoConta(cartao) === 0);
  checar('lê a conta pelo id', D.obterConta(cartao).nome === 'Visa');
  checar('cartão guarda o fechamento', D.obterConta(cartao).diaFechamento === 10);

  // Cartão sem fechamento/vencimento não tem como saber a fatura.
  let erro = false;
  try { D.criarConta({ nome: 'Torto', tipo: 'cartao' }); } catch (e) { erro = true; }
  checar('recusa cartão sem os dias', erro);

  erro = false;
  try { D.criarConta({ nome: 'Cripto', tipo: 'bitcoin' }); } catch (e) { erro = true; }
  checar('recusa tipo inválido', erro);

  erro = false;
  try { D.criarConta({ nome: 'Nubank', tipo: 'corrente' }); } catch (e) { erro = true; }
  checar('recusa nome repetido', erro);

  // Arquivar tira do dia a dia sem apagar histórico.
  D.arquivarConta(cc);
  checar('arquivada sai da lista', D.contas().length === 1, String(D.contas().length));
  checar('arquivada ainda existe', D.obterConta(cc) !== undefined);
  checar('lista com arquivadas traz tudo', D.contas(true).length === 2);

  // Resolver por tipo e por nome é o que liga "no cartão" a uma conta.
  const { D: D2, cc: cc2, cartao: cartao2 } = cenario();
  checar('resolve por tipo', D2.resolverConta('cartao') === cartao2);
  checar('resolve por nome', D2.resolverConta('nubank') === cc2);
  checar('dica desconhecida devolve null', D2.resolverConta('itau') === null);
  checar('sem dica devolve null', D2.resolverConta(null) === null);
}

function testarCartaoEParcelas() {
  grupo('cartão e parcelas');
  const { D, cc, cartao } = cenario();

  // Compra à vista no cartão, depois do fechamento -> fatura de abril.
  let ids = D.registrar({
    tipo: 'gasto', valorCentavos: 10000, categoria: 'mercado',
    descricao: 'mercado', data: '2026-03-12', contaId: cartao,
  });
  checar('à vista cria um lançamento', ids.length === 1, String(ids.length));
  let l = D.obterLancamento(ids[0]);
  checar('compra no cartão ganha fatura', l.faturaEm === '2026-04-17', String(l.faturaEm));
  checar('data da compra preservada', l.data === '2026-03-12', String(l.data));

  // Fora do cartão não tem fatura.
  ids = D.registrar({
    tipo: 'gasto', valorCentavos: 5000, categoria: 'mercado',
    descricao: 'feira', data: '2026-03-12', contaId: cc,
  });
  checar('gasto fora do cartão não tem fatura',
    D.obterLancamento(ids[0]).faturaEm === null);

  // Sem conta continua valendo (compatibilidade com o modelo antigo).
  ids = D.registrar({
    tipo: 'gasto', valorCentavos: 3000, categoria: 'lazer',
    descricao: 'cinema', data: '2026-03-12',
  });
  checar('lançamento sem conta continua valendo',
    D.obterLancamento(ids[0]).contaId === null);

  // R$ 300 em 3x no cartão.
  const { D: E, cartao: cartaoE } = cenario();
  ids = E.registrar({
    tipo: 'gasto', valorCentavos: 30000, categoria: 'compras',
    descricao: 'geladeira', data: '2026-03-12', contaId: cartaoE, parcelas: 3,
  });
  checar('3x cria três lançamentos', ids.length === 3, String(ids.length));

  const linhas = ids.map((i) => E.obterLancamento(i));
  checar('parcelas somam o total',
    soma(linhas.map((x) => x.valorCentavos)) === 30000);
  checar('uma parcela por fatura seguinte',
    igual(linhas.map((x) => x.faturaEm),
      ['2026-04-17', '2026-05-17', '2026-06-17']),
    JSON.stringify(linhas.map((x) => x.faturaEm)));
  checar('competência anda um mês por parcela',
    igual(linhas.map((x) => x.data),
      ['2026-03-12', '2026-04-12', '2026-05-12']),
    JSON.stringify(linhas.map((x) => x.data)));
  checar('numera as parcelas',
    igual(linhas.map((x) => [x.parcelaNum, x.parcelaTotal]), [[1, 3], [2, 3], [3, 3]]));
  checar('parcelas compartilham o grupo',
    new Set(linhas.map((x) => x.parcelaGrupo)).size === 1);
  checar('ids das parcelas são únicos', new Set(ids).size === 3, JSON.stringify(ids));

  // O mês da compra enxerga só a primeira parcela.
  checar('mês da compra conta uma parcela só',
    E.total('gasto', '2026-03-01', '2026-03-31') === 10000,
    String(E.total('gasto', '2026-03-01', '2026-03-31')));

  // Divisão que não fecha exato.
  ids = E.registrar({
    tipo: 'gasto', valorCentavos: 10000, categoria: 'compras',
    descricao: 'fone', data: '2026-04-05', contaId: cartaoE, parcelas: 3,
  });
  checar('resto vai na primeira',
    igual(ids.map((i) => E.obterLancamento(i).valorCentavos), [3334, 3333, 3333]),
    JSON.stringify(ids.map((i) => E.obterLancamento(i).valorCentavos)));

  // Valor inválido é recusado.
  for (const v of [0, -100]) {
    let erro = false;
    try {
      E.registrar({ tipo: 'gasto', valorCentavos: v, categoria: 'outros',
        descricao: 'x', data: '2026-03-12' });
    } catch (e) { erro = true; }
    checar(`recusa valor ${v}`, erro);
  }
}

function testarSaldoETransferencia() {
  grupo('saldo e transferência');
  const { D, cc, cartao } = cenario();
  const carteira = D.criarConta({ nome: 'Carteira', tipo: 'dinheiro' });

  D.transferir({ valorCentavos: 20000, origemId: cc, destinoId: carteira, data: '2026-03-10' });
  checar('saldo da origem cai', D.saldoConta(cc) === 80000, String(D.saldoConta(cc)));
  checar('saldo do destino sobe', D.saldoConta(carteira) === 20000,
    String(D.saldoConta(carteira)));

  // O ponto central: transferir não é gastar.
  checar('transferência não vira gasto',
    D.total('gasto', '2026-03-01', '2026-03-31') === 0,
    String(D.total('gasto', '2026-03-01', '2026-03-31')));
  checar('transferência não vira receita',
    D.total('receita', '2026-03-01', '2026-03-31') === 0);
  checar('transferência fica fora do resumo por categoria',
    igual(D.porCategoria('gasto', '2026-03-01', '2026-03-31'), []));

  D.registrar({ tipo: 'gasto', valorCentavos: 5000, categoria: 'mercado',
    descricao: 'feira', data: '2026-03-11', contaId: carteira });
  checar('gasto baixa o saldo', D.saldoConta(carteira) === 15000,
    String(D.saldoConta(carteira)));

  D.registrar({ tipo: 'receita', valorCentavos: 300000, categoria: 'salario',
    descricao: 'salario', data: '2026-03-05', contaId: cc });
  checar('receita sobe o saldo', D.saldoConta(cc) === 380000, String(D.saldoConta(cc)));

  let erro = false;
  try { D.transferir({ valorCentavos: 100, origemId: cc, destinoId: cc, data: '2026-03-10' }); }
  catch (e) { erro = true; }
  checar('recusa transferência para a mesma conta', erro);
}

function testarFatura() {
  grupo('fatura: total e pagamento');
  const { D, cc, cartao } = cenario();

  D.registrar({ tipo: 'gasto', valorCentavos: 10000, categoria: 'mercado',
    descricao: 'mercado', data: '2026-03-12', contaId: cartao });
  D.registrar({ tipo: 'gasto', valorCentavos: 5000, categoria: 'lazer',
    descricao: 'cinema', data: '2026-03-20', contaId: cartao });
  D.registrar({ tipo: 'gasto', valorCentavos: 7000, categoria: 'compras',
    descricao: 'livro', data: '2026-04-15', contaId: cartao });

  checar('fatura de abril soma as duas', D.totalFatura(cartao, '2026-04-17') === 15000,
    String(D.totalFatura(cartao, '2026-04-17')));
  checar('fatura de maio soma a terceira',
    D.totalFatura(cartao, '2026-05-17') === 7000);
  checar('fatura lista seus itens', D.itensFatura(cartao, '2026-04-17').length === 2);
  checar('dívida do cartão é o saldo negativo', D.saldoConta(cartao) === -22000,
    String(D.saldoConta(cartao)));

  const abertas = D.faturasEmAberto(cartao);
  checar('duas faturas em aberto', abertas.length === 2, String(abertas.length));
  checar('da mais antiga para a mais nova',
    igual(abertas.map((f) => f.faturaEm), ['2026-04-17', '2026-05-17']),
    JSON.stringify(abertas.map((f) => f.faturaEm)));

  const gastosAntes = D.total('gasto', '1900-01-01', '2030-01-01');
  const pid = D.pagarFatura(cartao, cc, '2026-04-17', '2026-04-17');
  const pago = D.obterLancamento(pid);

  checar('pagamento é transferência', pago.tipo === 'transferencia', pago.tipo);
  checar('pagamento vale o total da fatura', pago.valorCentavos === 15000,
    String(pago.valorCentavos));
  checar('pagar fatura não conta despesa duas vezes',
    D.total('gasto', '1900-01-01', '2030-01-01') === gastosAntes,
    `${gastosAntes} -> ${D.total('gasto', '1900-01-01', '2030-01-01')}`);
  checar('corrente baixou o valor da fatura', D.saldoConta(cc) === 85000,
    String(D.saldoConta(cc)));
  checar('dívida caiu para a fatura seguinte', D.saldoConta(cartao) === -7000,
    String(D.saldoConta(cartao)));
  checar('fatura de abril fica paga', D.faturaPaga(cartao, '2026-04-17') === true);
  checar('fatura de maio continua aberta', D.faturaPaga(cartao, '2026-05-17') === false);
  checar('paga sai da lista de abertas',
    igual(D.faturasEmAberto(cartao).map((f) => f.faturaEm), ['2026-05-17']));

  let erro = false;
  try { D.pagarFatura(cartao, cc, '2026-04-17', '2026-04-18'); } catch (e) { erro = true; }
  checar('recusa pagar a mesma fatura duas vezes', erro);
  checar('saldo não mudou com a tentativa', D.saldoConta(cc) === 85000,
    String(D.saldoConta(cc)));

  erro = false;
  try { D.pagarFatura(cartao, cc, '2026-09-17', '2026-09-17'); } catch (e) { erro = true; }
  checar('recusa pagar fatura vazia', erro);
}

function testarApagar() {
  grupo('apagar');
  const { D, cc, cartao } = cenario();

  const a = D.registrar({ tipo: 'gasto', valorCentavos: 1000, categoria: 'lazer',
    descricao: 'a', data: '2026-03-01', contaId: cc })[0];
  const b = D.registrar({ tipo: 'gasto', valorCentavos: 2000, categoria: 'lazer',
    descricao: 'b', data: '2026-03-02', contaId: cc })[0];

  checar('apaga o escolhido', D.apagarId(a).descricao === 'a');
  checar('o outro continua', D.obterLancamento(b) !== undefined);
  checar('apagar de novo não acha', D.apagarId(a) === null);

  const ids = D.registrar({ tipo: 'gasto', valorCentavos: 120000, categoria: 'compras',
    descricao: 'geladeira', data: '2026-03-12', contaId: cartao, parcelas: 12 });
  const grupoId = D.obterLancamento(ids[0]).parcelaGrupo;
  checar('apaga as 12 parcelas de uma vez', D.apagarGrupo(grupoId) === 12);
  checar('não sobrou parcela',
    ids.every((i) => D.obterLancamento(i) === undefined));
  checar('grupo inexistente devolve zero', D.apagarGrupo('nao-existe') === 0);
}

function testarOrcamento() {
  grupo('orçamento');
  const { D, cc } = cenario();

  D.definirOrcamento('mercado', 100000);     // R$ 1.000
  D.definirOrcamento('lazer', 20000);        // R$ 200
  checar('define dois orçamentos', D.orcamentos().length === 2,
    String(D.orcamentos().length));

  // Redefinir sobrescreve, não duplica.
  D.definirOrcamento('mercado', 120000);
  checar('redefinir não duplica', D.orcamentos().length === 2,
    String(D.orcamentos().length));
  checar('redefinir atualiza o limite',
    D.orcamentos().find((o) => o.categoria === 'mercado').limiteCentavos === 120000);

  let sit = D.situacaoOrcamento('2026-03-01', '2026-03-31');
  let porCat = Object.fromEntries(sit.map((s) => [s.categoria, s]));
  checar('sem gasto fica em zero', porCat.mercado.gasto === 0);
  checar('nenhum estouro no começo', sit.every((s) => !s.estourou));

  D.registrar({ tipo: 'gasto', valorCentavos: 72000, categoria: 'mercado',
    descricao: 'mes', data: '2026-03-10', contaId: cc });
  porCat = Object.fromEntries(
    D.situacaoOrcamento('2026-03-01', '2026-03-31').map((s) => [s.categoria, s]));
  checar('soma o gasto da categoria', porCat.mercado.gasto === 72000,
    String(porCat.mercado.gasto));
  checar('calcula a fração', Math.abs(porCat.mercado.fracao - 0.6) < 0.001,
    String(porCat.mercado.fracao));
  checar('60% não alerta', !porCat.mercado.alerta);
  checar('60% não estourou', !porCat.mercado.estourou);

  D.registrar({ tipo: 'gasto', valorCentavos: 24000, categoria: 'mercado',
    descricao: 'extra', data: '2026-03-15', contaId: cc });
  porCat = Object.fromEntries(
    D.situacaoOrcamento('2026-03-01', '2026-03-31').map((s) => [s.categoria, s]));
  checar('80% liga o alerta', porCat.mercado.alerta);
  checar('80% ainda não é estouro', !porCat.mercado.estourou);

  D.registrar({ tipo: 'gasto', valorCentavos: 30000, categoria: 'mercado',
    descricao: 'estouro', data: '2026-03-20', contaId: cc });
  porCat = Object.fromEntries(
    D.situacaoOrcamento('2026-03-01', '2026-03-31').map((s) => [s.categoria, s]));
  checar('passar do limite estoura', porCat.mercado.estourou);
  checar('mostra quanto passou', porCat.mercado.restante === 120000 - 126000,
    String(porCat.mercado.restante));

  // Categoria sem orçamento não aparece.
  D.registrar({ tipo: 'gasto', valorCentavos: 5000, categoria: 'transporte',
    descricao: 'uber', data: '2026-03-21', contaId: cc });
  checar('só categorias com orçamento aparecem',
    igual(D.situacaoOrcamento('2026-03-01', '2026-03-31').map((s) => s.categoria).sort(),
      ['lazer', 'mercado']),
    JSON.stringify(D.situacaoOrcamento('2026-03-01', '2026-03-31').map((s) => s.categoria)));

  // Transferência não consome orçamento.
  const carteira = D.criarConta({ nome: 'Carteira', tipo: 'dinheiro' });
  D.transferir({ valorCentavos: 50000, origemId: cc, destinoId: carteira,
    data: '2026-03-22' });
  porCat = Object.fromEntries(
    D.situacaoOrcamento('2026-03-01', '2026-03-31').map((s) => [s.categoria, s]));
  checar('transferência não consome orçamento', porCat.mercado.gasto === 126000,
    String(porCat.mercado.gasto));

  D.removerOrcamento('lazer');
  checar('remove orçamento', D.orcamentos().length === 1);

  for (const limite of [0, -100]) {
    let erro = false;
    try { D.definirOrcamento('saude', limite); } catch (e) { erro = true; }
    checar(`recusa limite ${limite}`, erro);
  }

  // Sobrevive ao recarregar.
  const store = armazenamentoFalso();
  const E = criarDados(store);
  E.definirOrcamento('mercado', 50000);
  checar('orçamento sobrevive ao recarregar',
    criarDados(store).orcamentos().length === 1);
}

function testarCategoriasMaisUsadas() {
  grupo('categorias mais usadas');
  const { D, cc } = cenario();

  checar('sem historico devolve a ordem fixa',
    igual(D.categoriasMaisUsadas('2026-01-01', '2026-12-31'), D.ORDEM_PADRAO),
    JSON.stringify(D.categoriasMaisUsadas('2026-01-01', '2026-12-31')));
  checar('sempre devolve as 11',
    D.categoriasMaisUsadas('2026-01-01', '2026-12-31').length === 11,
    String(D.categoriasMaisUsadas('2026-01-01', '2026-12-31').length));

  // Tres lancamentos de lazer e um de mercado -> lazer na frente.
  // Lazer e o 6o da ordem fixa e mercado o 1o: so a frequencia explica a troca.
  for (const d of ['2026-03-01', '2026-03-02', '2026-03-03']) {
    D.registrar({ tipo: 'gasto', valorCentavos: 1000, categoria: 'lazer',
      descricao: 'x', data: d, contaId: cc });
  }
  D.registrar({ tipo: 'gasto', valorCentavos: 9000, categoria: 'mercado',
    descricao: 'y', data: '2026-03-04', contaId: cc });

  const ordem = D.categoriasMaisUsadas('2026-03-01', '2026-03-31');
  checar('mais frequente vem primeiro', ordem[0] === 'lazer', ordem[0]);
  checar('conta frequencia, nao valor', ordem[1] === 'mercado', ordem[1]);
  checar('categoria sem uso continua na lista', ordem.includes('saude'));
  checar('nenhuma categoria repetida', new Set(ordem).size === ordem.length);

  checar('gasto fora do periodo nao reordena',
    D.categoriasMaisUsadas('2026-05-01', '2026-05-31')[0] === 'mercado',
    D.categoriasMaisUsadas('2026-05-01', '2026-05-31')[0]);

  // Transferencia nao e gasto e nao pode reordenar nada.
  const carteira = D.criarConta({ nome: 'Carteira', tipo: 'dinheiro' });
  D.transferir({ valorCentavos: 50000, origemId: cc, destinoId: carteira,
    data: '2026-03-05' });
  checar('transferencia nao entra na ordem',
    !D.categoriasMaisUsadas('2026-03-01', '2026-03-31').includes('transferencia'));

  // Receita tambem nao: a grade so lanca despesa.
  D.registrar({ tipo: 'receita', valorCentavos: 300000, categoria: 'salario',
    descricao: 'salario', data: '2026-03-06', contaId: cc });
  checar('receita nao entra na ordem',
    !D.categoriasMaisUsadas('2026-03-01', '2026-03-31').includes('salario'));
}


function testarPersistencia() {
  grupo('persistência');
  const store = armazenamentoFalso();
  const D = criarDados(store);
  const cc = D.criarConta({ nome: 'Nubank', tipo: 'corrente', saldoInicialCentavos: 50000 });
  D.registrar({ tipo: 'gasto', valorCentavos: 4590, categoria: 'mercado',
    descricao: 'feira', data: '2026-03-12', contaId: cc });

  // Outra instância sobre o mesmo armazenamento tem que enxergar tudo.
  const D2 = criarDados(store);
  checar('conta sobrevive ao recarregar', D2.contas().length === 1);
  checar('lançamento sobrevive ao recarregar',
    D2.total('gasto', '2026-03-01', '2026-03-31') === 4590);
  checar('saldo sobrevive ao recarregar', D2.saldoConta(cc) === 50000 - 4590,
    String(D2.saldoConta(cc)));

  // Armazenamento cheio não pode derrubar o app (modo privado do Safari).
  const cheio = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => {},
  };
  const D3 = criarDados(cheio);
  let quebrou = false;
  try {
    D3.criarConta({ nome: 'X', tipo: 'corrente' });
  } catch (e) { quebrou = true; }
  checar('armazenamento cheio não lança exceção crua', !quebrou);
}

// ---------------------------------------------------------------------------

function main() {
  console.log('='.repeat(60));
  console.log('  finance-bot · camada de dados do PWA');
  console.log('='.repeat(60));

  testarMigracao();
  testarMigracaoV3();
  testarContas();
  testarCartaoEParcelas();
  testarSaldoETransferencia();
  testarFatura();
  testarApagar();
  testarOrcamento();
  testarCategoriasMaisUsadas();
  testarPersistencia();

  console.log('\n' + '='.repeat(60));
  if (falhas.length) {
    console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
    process.exit(1);
  }
  console.log(`  Tudo passou. (${passou} checagens)`);
}

main();
