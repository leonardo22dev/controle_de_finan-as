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

  // Acervo ja em v3 e bem formado sai identico.
  const v3 = {
    versao: 3, contas: [], orcamentos: [],
    recorrencias: [{ id: 7, tipo: 'gasto', valorCentavos: 90000,
      categoria: 'moradia', descricao: 'aluguel', contaId: null, diaDoMes: 5,
      inicioEm: '2026-11-05', fimEm: null, ativa: true,
      ultimaCompetencia: '2026-11', criadoEm: '2026-11-01T12:00:00.000Z' }],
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

/* Saneamento de contas, lancamentos e orcamentos — a mesma porta unica que as
   fixas ja tinham. Backup editado a mao, truncado ou vindo de outra versao
   chega por `carregar()` (o que ja esta no aparelho) e por `substituir()` (o
   botao Importar). Sem saneamento, um `null` em `lancamentos` ZERA o acervo na
   carga de um v1/v2, e num v3 atravessa ate o armazenamento e mata o app na
   abertura seguinte. */
function testarSaneamentoDoAcervo() {
  grupo('saneamento de contas, lancamentos e orcamentos');

  const bom = { id: 1, tipo: 'gasto', valorCentavos: 5000, categoria: 'mercado',
    descricao: 'feira', data: '2026-12-01', contaId: 5, contaDestinoId: null,
    faturaEm: null, parcelaGrupo: null, parcelaNum: null, parcelaTotal: null,
    recorrenciaId: null };
  const conta = { id: 5, nome: 'Nubank', tipo: 'corrente',
    saldoInicialCentavos: 100000, diaFechamento: null, diaVencimento: null,
    limiteCentavos: null, arquivada: false };

  /* As duas portas. A da carga engole a excecao e cai em vazio(), entao e la
     que a perda total acontece; a da importacao grava antes de desenhar. */
  function pelaCarga(acervo) {
    const silencio = console.error;
    console.error = () => {};
    try { return criarDados(armazenamentoFalso({ [CHAVE]: JSON.stringify(acervo) })); }
    finally { console.error = silencio; }
  }
  function pelaImportacao(acervo) {
    const D = criarDados(armazenamentoFalso());
    D.substituir(JSON.parse(JSON.stringify(acervo)));
    return D;
  }
  /* Mede o que a tela inicial mede. Devolve o texto do estouro em vez de
     deixar subir: assim a falha sai nomeada, e nao como pilha. */
  const soma = (D) => {
    try { return D.total('gasto', '2026-12-01', '2026-12-31'); }
    catch (e) { return `ESTOUROU: ${e.message}`; }
  };
  const nomes = (D) => {
    try { return D.contas().map((c) => c.nome).join(); }
    catch (e) { return `ESTOUROU: ${e.message}`; }
  };
  const saldo = (D, id) => {
    try { return D.saldoConta(id); }
    catch (e) { return `ESTOUROU: ${e.message}`; }
  };
  const orcs = (D) => {
    try { return D.orcamentos(); }
    catch (e) { return [`ESTOUROU: ${e.message}`]; }
  };

  // Um null em cada array, nas duas formas de acervo e nas duas portas.
  for (const [forma, acervo] of [
    ['v2', { versao: 2, lancamentos: [null, bom], contas: [null, conta],
      orcamentos: [null, { categoria: 'mercado', limiteCentavos: 20000 }] }],
    ['v3', { versao: 3, lancamentos: [null, bom], contas: [null, conta],
      orcamentos: [null, { categoria: 'mercado', limiteCentavos: 20000 }],
      recorrencias: [] }],
  ]) {
    for (const [porta, abrir] of [['na carga', pelaCarga], ['na importacao', pelaImportacao]]) {
      const D = abrir(acervo);
      checar(`${forma} ${porta}: o lancamento bom sobrevive`,
        D.estado().lancamentos.length === 1
        && D.estado().lancamentos[0].valorCentavos === 5000,
        JSON.stringify(D.estado().lancamentos));
      checar(`${forma} ${porta}: a soma do mes sai certa`, soma(D) === 5000,
        String(soma(D)));
      checar(`${forma} ${porta}: a conta boa sobrevive`, nomes(D) === 'Nubank',
        nomes(D));
      checar(`${forma} ${porta}: o saldo da conta sai certo`,
        saldo(D, 5) === 95000, String(saldo(D, 5)));
      checar(`${forma} ${porta}: o orcamento bom sobrevive`,
        orcs(D).length === 1 && orcs(D)[0].categoria === 'mercado',
        JSON.stringify(orcs(D)));
    }
  }

  // O que o app exporta e o que ele importa: nada de null no armazenamento.
  const disco = armazenamentoFalso();
  const limpo = criarDados(disco);
  limpo.substituir({ versao: 3, recorrencias: [], orcamentos: [null],
    lancamentos: [null, bom], contas: [null, conta] });
  const gravado = JSON.parse(disco._bruto()[CHAVE]);
  checar('nada de null chega ao armazenamento',
    !gravado.lancamentos.includes(null) && !gravado.contas.includes(null)
    && !gravado.orcamentos.includes(null),
    JSON.stringify(gravado).slice(0, 120));

  /* Conta sem nome: o comparador de contas() chama localeCompare, e qual dos
     dois lados vem primeiro depende da ORDEM no array — pane latente. A sem
     nome vai por ULTIMO, que e a posicao em que ela estoura hoje. */
  const semNome = pelaImportacao({ versao: 3, lancamentos: [], orcamentos: [],
    recorrencias: [],
    contas: [{ ...conta, id: 6, nome: 'B' }, { ...conta, id: 7, nome: 'C' },
      { ...conta, id: 8, nome: undefined }] });
  checar('conta sem nome nao derruba a lista', nomes(semNome).split(',').length === 3,
    nomes(semNome));
  checar('e ganha um nome legivel, nunca "undefined"',
    !/undefined/.test(nomes(semNome)), nomes(semNome));

  // Conta sem saldo inicial: brl(undefined) imprime "R$ NaN,NaN" na tela inicial.
  const semSaldo = pelaImportacao({ versao: 3, lancamentos: [], orcamentos: [],
    recorrencias: [], contas: [{ id: 9, nome: 'A', tipo: 'corrente' }] });
  checar('conta sem saldo inicial vale zero',
    semSaldo.saldoConta(9) === 0, String(semSaldo.saldoConta(9)));
  const saldoTexto = pelaImportacao({ versao: 3, lancamentos: [], orcamentos: [],
    recorrencias: [], contas: [{ id: 9, nome: 'A', tipo: 'corrente',
      saldoInicialCentavos: '100000' }] });
  checar('saldo so de digitos vira numero',
    saldoTexto.saldoConta(9) === 100000, String(saldoTexto.saldoConta(9)));
  const saldoTorto = pelaImportacao({ versao: 3, lancamentos: [], orcamentos: [],
    recorrencias: [], contas: [{ id: 9, nome: 'A', tipo: 'corrente',
      saldoInicialCentavos: 'abc' }] });
  checar('saldo ilegivel vale zero em vez de NaN',
    saldoTorto.saldoConta(9) === 0, String(saldoTorto.saldoConta(9)));

  /* Conta sem tipo: o mesmo comparador tambem chama localeCompare em `tipo`.
     O padrao e corrente de proposito — cartao arrastaria regra de fatura. */
  const semTipo = pelaImportacao({ versao: 3, lancamentos: [], orcamentos: [],
    recorrencias: [], contas: [{ id: 9, nome: 'A', tipo: 'poupanca' },
      { id: 10, nome: 'B' }] });
  checar('conta sem tipo nao derruba a lista', nomes(semTipo) === 'B,A',
    nomes(semTipo));
  checar('e o tipo vira corrente, nunca cartao',
    semTipo.estado().contas[1].tipo === 'corrente',
    JSON.stringify(semTipo.estado().contas.map((c) => c.tipo)));

  /* Conta com id vazio: `<option value="">` e byte a byte igual a opcao
     "sem conta", entao a fixa sairia sem conta e sem aviso. Virando null, as
     guardas que o app ja tem a recusam em voz alta. */
  const idVazio = pelaImportacao({ versao: 3, lancamentos: [], orcamentos: [],
    recorrencias: [], contas: [{ ...conta, id: '' }] });
  checar('id vazio vira null, que o app ja sabe recusar',
    idVazio.estado().contas[0].id === null,
    JSON.stringify(idVazio.estado().contas[0].id));
  // Id presente e aproveitavel nunca e trocado: e por ele que tudo se acha.
  const idTorto = pelaImportacao({ versao: 3, lancamentos: [], orcamentos: [],
    recorrencias: [], contas: [{ ...conta, id: 'a"b' }] });
  checar('id torto mas utilizavel fica como veio',
    idTorto.estado().contas[0].id === 'a"b',
    String(idTorto.estado().contas[0].id));

  /* Lancamento: os campos que as somas e as ordenacoes tocam. Valor que nao e
     inteiro vale zero porque um NaN numa reduce envenena o mes inteiro — o
     registro nao some, so para de contar como dinheiro. */
  const valores = pelaImportacao({ versao: 3, contas: [], orcamentos: [],
    recorrencias: [],
    lancamentos: [{ ...bom, id: 1, contaId: null, valorCentavos: '5000' },
      { ...bom, id: 2, contaId: null, valorCentavos: 'abc' },
      { ...bom, id: 3, contaId: null, valorCentavos: undefined }] });
  checar('valor so de digitos vira numero e conta', soma(valores) === 5000,
    String(soma(valores)));
  checar('valor ilegivel nao envenena o mes',
    typeof soma(valores) === 'number', String(soma(valores)));
  checar('e nenhum lancamento e descartado',
    valores.estado().lancamentos.length === 3,
    String(valores.estado().lancamentos.length));

  // Lancamento sem data: fica guardado e fora de todo periodo. Inventar uma
  // data poria dinheiro num mes a que ele nao pertence.
  const semData = pelaImportacao({ versao: 3, contas: [], orcamentos: [],
    recorrencias: [], lancamentos: [{ ...bom, contaId: null, data: undefined }] });
  checar('lancamento sem data fica guardado',
    semData.estado().lancamentos.length === 1);
  checar('e nao aparece em periodo nenhum',
    semData.doIntervalo('1900-01-01', '2999-12-31').length === 0,
    JSON.stringify(semData.doIntervalo('1900-01-01', '2999-12-31')));

  // Sem tipo, a linha apareceria na lista e sumiria do total: dois numeros
  // discordando na mesma tela.
  const semTipoLanc = pelaImportacao({ versao: 3, contas: [], orcamentos: [],
    recorrencias: [], lancamentos: [{ ...bom, contaId: null, tipo: undefined }] });
  checar('lancamento sem tipo conta como gasto',
    soma(semTipoLanc) === 5000, String(soma(semTipoLanc)));
  // E o tipo que existe nunca e trocado.
  const transf = pelaImportacao({ versao: 3, orcamentos: [], recorrencias: [],
    contas: [conta, { ...conta, id: 6, nome: 'Outra' }],
    lancamentos: [{ ...bom, tipo: 'transferencia', contaDestinoId: 6 }] });
  checar('transferencia continua transferencia',
    transf.estado().lancamentos[0].tipo === 'transferencia'
    && soma(transf) === 0, JSON.stringify(transf.estado().lancamentos[0].tipo));

  /* Lancamento sem id: dois deles respondem ao mesmo String(undefined), entao
     o toque numa linha apagaria a outra — o defeito que proximoId() existe
     para impedir. */
  const semIds = pelaImportacao({ versao: 3, contas: [], orcamentos: [],
    recorrencias: [],
    lancamentos: [{ ...bom, contaId: null, id: undefined, descricao: 'primeiro' },
      { ...bom, contaId: null, id: undefined, descricao: 'segundo' },
      { ...bom, contaId: null, id: null, descricao: 'terceiro' },
      { ...bom, contaId: null, id: '', descricao: 'quarto' }] });
  const ids = semIds.estado().lancamentos.map((l) => l.id);
  checar('lancamento sem id ganha um',
    ids.every((x) => Number.isInteger(x) && x > 0), JSON.stringify(ids));
  checar('e os ids sao distintos entre si', new Set(ids).size === 4,
    JSON.stringify(ids));
  // Sem id proprio, o toque numa linha abriria (e apagaria) a outra.
  const porToque = ids.map((x) => (semIds.obterLancamento(x) || {}).descricao);
  checar('cada linha responde por si no toque',
    porToque.join() === 'primeiro,segundo,terceiro,quarto',
    JSON.stringify(porToque));
  // Id ja existente nao e remexido: e a unica alca da linha.
  const idComAspas = pelaImportacao({ versao: 3, contas: [], orcamentos: [],
    recorrencias: [], lancamentos: [{ ...bom, contaId: null, id: 'x"y' }] });
  checar('id de lancamento que serve fica como veio',
    idComAspas.estado().lancamentos[0].id === 'x"y',
    String(idComAspas.estado().lancamentos[0].id));

  /* `faturaEm` que nao e texto: faturasEmAberto() e renderFaturas() ordenam
     por localeCompare nele, entao um {} ali derruba o cartao de faturas e,
     pelo atalho da v3, mata o app na abertura seguinte — a assinatura exata da
     Critica, so que pelo campo da fatura.
     Os dois valores sao DISTINTOS de proposito: um sort de um elemento so
     nunca chama o comparador, e a fixture passaria com o defeito no lugar. */
  const faturas = (D, id) => {
    try { return D.faturasEmAberto(id); }
    catch (e) { return `ESTOUROU: ${e.message}`; }
  };
  const faturaTorta = pelaImportacao({ versao: 3, orcamentos: [],
    recorrencias: [], contas: [{ ...conta, nome: 'Cartao', tipo: 'cartao' }],
    lancamentos: [{ ...bom, id: 1, faturaEm: {} },
      { ...bom, id: 2, faturaEm: [] }] });
  checar('faturaEm que nao e texto vira "sem fatura"',
    faturaTorta.estado().lancamentos.every((l) => l.faturaEm === null),
    JSON.stringify(faturaTorta.estado().lancamentos.map((l) => l.faturaEm)));
  checar('e as faturas em aberto saem sem estourar',
    Array.isArray(faturas(faturaTorta, 5)), String(faturas(faturaTorta, 5)));
  // Degradar para "sem fatura" nao tira a compra do mes nem do saldo do cartao.
  checar('os dois lancamentos continuam contando no mes',
    soma(faturaTorta) === 10000, String(soma(faturaTorta)));
  checar('e continuam pendurados no cartao',
    saldo(faturaTorta, 5) === 90000, String(saldo(faturaTorta, 5)));
  // Texto fica como veio: e por ele que a fatura se acha.
  const faturaBoa = pelaImportacao({ versao: 3, orcamentos: [],
    recorrencias: [], contas: [{ ...conta, nome: 'Cartao', tipo: 'cartao' }],
    lancamentos: [{ ...bom, id: 1, faturaEm: '2026-12-17' },
      { ...bom, id: 2, faturaEm: '2026-11-17' }] });
  checar('faturaEm de texto fica como veio, e ordenado',
    faturas(faturaBoa, 5).length === 2
    && faturas(faturaBoa, 5)[0].faturaEm === '2026-11-17',
    JSON.stringify(faturas(faturaBoa, 5)));

  /* Categoria e descricao ausentes apareceriam como "undefined" na lista e
     numa linha propria do grafico de categorias. */
  const semNomes = pelaImportacao({ versao: 3, contas: [], orcamentos: [],
    recorrencias: [], lancamentos: [{ ...bom, contaId: null,
      categoria: undefined, descricao: undefined }] });
  checar('lancamento sem categoria cai em outros',
    semNomes.porCategoria('gasto', '2026-12-01', '2026-12-31')
      .map((x) => x.categoria).join() === 'outros',
    JSON.stringify(semNomes.porCategoria('gasto', '2026-12-01', '2026-12-31')));
  checar('e sem descricao ganha um texto legivel',
    semNomes.estado().lancamentos[0].descricao === 'sem descrição',
    String(semNomes.estado().lancamentos[0].descricao));

  // Orcamento torto: orcamentos() tambem ordena por localeCompare.
  const orc = pelaImportacao({ versao: 3, contas: [], lancamentos: [],
    recorrencias: [],
    orcamentos: [{ categoria: 'mercado', limiteCentavos: '20000' },
      { limiteCentavos: 100 }] });
  checar('orcamento sem categoria nao derruba a lista',
    orcs(orc).length === 2, JSON.stringify(orcs(orc)));
  checar('e o limite so de digitos vira numero',
    orcs(orc).some((o) => o.limiteCentavos === 20000), JSON.stringify(orcs(orc)));
  const situacao = (D) => {
    try { return D.situacaoOrcamento('2026-12-01', '2026-12-31'); }
    catch (e) { return [`ESTOUROU: ${e.message}`]; }
  };
  checar('a situacao do orcamento sai sem estourar',
    situacao(orc).length === 2 && situacao(orc).every((x) => x.categoria),
    JSON.stringify(situacao(orc)));

  /* Nada que seja registro e descartado: so o que nem objeto e, porque nao ha
     o que guardar. */
  const lixo = pelaImportacao({ versao: 3, recorrencias: [],
    lancamentos: [7, 'x', [], null, { ...bom, contaId: null }],
    contas: [7, 'x', [], null, conta],
    orcamentos: [7, 'x', [], null, { categoria: 'mercado', limiteCentavos: 100 }] });
  checar('o que nem objeto e sai dos tres arrays',
    lixo.estado().lancamentos.length === 1 && lixo.estado().contas.length === 1
    && lixo.estado().orcamentos.length === 1,
    JSON.stringify([lixo.estado().lancamentos.length, lixo.estado().contas.length,
      lixo.estado().orcamentos.length]));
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

/* Espelha testar_quitacao_por_valor: "paga" é cobrir o total, não existir
   um pagamento. */
function testarQuitacaoPorValor() {
  grupo('fatura: quitação por valor');
  const VENC = '2026-03-17';

  // Uma compra de R$ 500,00 na fatura, salvo no caso que pede fatura vazia.
  const montar = (comCompra = true) => {
    const c = cenario();
    if (comCompra) {
      c.D.registrar({ tipo: 'gasto', valorCentavos: 50000, categoria: 'compras',
        descricao: 'geladeira', data: '2026-03-05', contaId: c.cartao });
    }
    return c;
  };
  /* Transferência direta para montar o "já pago": não depende de pagarFatura,
     que é justamente o que está sendo testado. */
  const transferirPara = (c, valorCentavos, faturaEm = VENC) => c.D.transferir({
    valorCentavos, origemId: c.cc, destinoId: c.cartao, data: '2026-03-15', faturaEm,
  });
  const paga = (c) => c.D.faturaPaga(c.cartao, VENC);
  const resta = (c) => c.D.restanteDaFatura(c.cartao, VENC);
  const pago = (c) => c.D.pagoDaFatura(c.cartao, VENC);
  const pagar = (c, valor) => c.D.pagarFatura(c.cartao, c.cc, VENC, '2026-03-17', valor);
  const recusa = (fn) => {
    try { fn(); return ''; } catch (e) { return e.message; }
  };

  let c = montar();
  transferirPara(c, 25000);
  checar('fatura paga pela metade não está paga',
    paga(c) === false && resta(c) === 25000, `${paga(c)} / ${resta(c)}`);

  c = montar();
  transferirPara(c, 50000);
  checar('fatura paga por inteiro está paga',
    paga(c) === true && resta(c) === 0, `${paga(c)} / ${resta(c)}`);

  c = montar();
  transferirPara(c, 20000);
  const depoisDaPrimeira = paga(c);
  transferirPara(c, 30000);
  checar('dois pagamentos parciais que somam o total quitam',
    depoisDaPrimeira === false && paga(c) === true && pago(c) === 50000,
    `${depoisDaPrimeira} -> ${paga(c)} / ${pago(c)}`);

  c = montar();
  pagar(c, 60000);
  checar('pagamento acima do restante cobre e não vira troco',
    paga(c) === true && resta(c) === 0 && pago(c) === 60000,
    `${paga(c)} / ${resta(c)} / ${pago(c)}`);

  c = montar(false);
  transferirPara(c, 10000);
  checar('fatura sem compra não está paga', paga(c) === false, String(paga(c)));

  c = montar();
  transferirPara(c, 50000, null);
  checar('transferência sem faturaEm não conta como pagamento',
    pago(c) === 0 && paga(c) === false
    && c.D.faturasEmAberto(c.cartao).some((f) => f.faturaEm === VENC),
    `${pago(c)} / ${paga(c)}`);

  c = montar();
  transferirPara(c, 20000);
  const antesDeQuitar = paga(c);
  const idResto = pagar(c);
  const resto = c.D.obterLancamento(idResto);
  checar('pagar sem valor paga o restante',
    antesDeQuitar === false && resto.valorCentavos === 30000
    && resto.faturaEm === VENC && paga(c) === true,
    `${antesDeQuitar} / ${resto.valorCentavos} / ${paga(c)}`);

  const qtdAntes = c.D.estado().lancamentos.length;
  const msgDupla = recusa(() => pagar(c));
  checar('pagar de novo uma fatura já coberta é recusado',
    /já foi paga/.test(msgDupla) && c.D.estado().lancamentos.length === qtdAntes,
    msgDupla);

  c = montar();
  const idParcial = pagar(c, 20000);
  checar('pagar com valor informado registra esse valor',
    c.D.obterLancamento(idParcial).valorCentavos === 20000 && resta(c) === 30000,
    `${c.D.obterLancamento(idParcial).valorCentavos} / ${resta(c)}`);

  c = montar();
  const antes = c.D.estado().lancamentos.length;
  const msgs = [0, -100].map((v) => recusa(() => pagar(c, v)));
  checar('valor zero ou negativo é recusado',
    msgs.every((m) => /maior que zero/.test(m))
    && c.D.estado().lancamentos.length === antes,
    JSON.stringify(msgs));

  // Fração de centavo no acervo derruba toda tela que formata dinheiro.
  c = montar();
  const antesDaFracao = c.D.estado().lancamentos.length;
  const msgFracao = recusa(() => pagar(c, 100.5));
  checar('valor que não é inteiro de centavos é recusado',
    /maior que zero/.test(msgFracao)
    && c.D.estado().lancamentos.length === antesDaFracao,
    msgFracao || 'aceitou');

  /* A lista: quem não está coberta continua nela, dizendo quanto falta. */
  const lista = (cen) => cen.D.faturasEmAberto(cen.cartao);
  const resumo = (cen) => JSON.stringify(lista(cen));

  c = montar();
  transferirPara(c, 25000);
  checar('fatura paga pela metade continua na lista',
    lista(c).length === 1 && lista(c)[0].faturaEm === VENC
    && lista(c)[0].restante === 25000, resumo(c));

  c = montar();
  transferirPara(c, 50000);
  checar('fatura coberta sai da lista', lista(c).length === 0, resumo(c));

  c = montar();
  pagar(c);
  c.D.registrar({ tipo: 'gasto', valorCentavos: 7000, categoria: 'compras',
    descricao: 'livro', data: '2026-03-08', contaId: c.cartao });
  checar('compra lançada depois do pagamento reabre a fatura',
    lista(c).length === 1 && lista(c)[0].faturaEm === VENC
    && lista(c)[0].restante === 7000, resumo(c));

  c = montar();
  c.D.registrar({ tipo: 'gasto', valorCentavos: 7000, categoria: 'compras',
    descricao: 'livro', data: '2026-03-08', contaId: c.cartao });
  transferirPara(c, 20000);
  checar('o total da lista continua sendo o das compras',
    (lista(c)[0] || {}).total === 57000 && lista(c)[0].qtd === 2
    && lista(c)[0].restante === 37000, resumo(c));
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

function testarRecorrenciasCrud() {
  grupo('criar, pausar e remover fixas');
  const D = criarDados(armazenamentoFalso());
  const cc = D.criarConta({ nome: 'Nubank', tipo: 'corrente' });

  const id = D.criarRecorrencia({ valorCentavos: 150000, categoria: 'moradia',
    descricao: 'aluguel', diaDoMes: 5, inicioEm: '2026-12-05', contaId: cc });
  const r = D.recorrencias()[0];
  checar('criar devolve id', Number.isInteger(id) && id > 0, String(id));
  checar('nasce ativa', r.ativa === true);
  checar('nasce sem competencia', r.ultimaCompetencia === null);
  checar('tipo e sempre gasto', r.tipo === 'gasto');
  checar('guarda o dia', r.diaDoMes === 5);
  checar('guarda a conta', String(r.contaId) === String(cc));
  checar('fimEm ausente vira null', r.fimEm === null);

  // Aceita ultimaCompetencia na criacao: e como a interface diz "ja lancei este mes".
  const id2 = D.criarRecorrencia({ valorCentavos: 5000, categoria: 'assinaturas',
    descricao: 'streaming', diaDoMes: 1, inicioEm: '2026-12-01',
    ultimaCompetencia: '2026-12' });
  checar('aceita competencia inicial',
    D.recorrencias().find((x) => x.id === id2).ultimaCompetencia === '2026-12');

  // Ordem: dia do mes, depois descricao.
  checar('ordena por dia do mes', D.recorrencias().map((x) => x.diaDoMes).join() === '1,5');

  // Mesmo dia: desempata pela descricao. Inseridas ao contrario de proposito.
  const E = criarDados(armazenamentoFalso());
  for (const descricao of ['internet', 'agua']) {
    E.criarRecorrencia({ valorCentavos: 100, categoria: 'moradia', descricao,
      diaDoMes: 10, inicioEm: '2026-12-10' });
  }
  checar('mesmo dia ordena por descricao',
    E.recorrencias().map((x) => x.descricao).join() === 'agua,internet',
    E.recorrencias().map((x) => x.descricao).join());

  // Valor precisa ser centavo inteiro positivo, como em registrar().
  for (const mau of [0, -1, 10.5, '100']) {
    let erro = false;
    try {
      D.criarRecorrencia({ valorCentavos: mau, categoria: 'outros',
        descricao: 'x', diaDoMes: 1, inicioEm: '2026-12-01' });
    } catch (e) { erro = true; }
    checar('recusa valor ' + JSON.stringify(mau), erro);
  }
  for (const dia of [0, 32, 1.5]) {
    let erro = false;
    try {
      D.criarRecorrencia({ valorCentavos: 100, categoria: 'outros',
        descricao: 'x', diaDoMes: dia, inicioEm: '2026-12-01' });
    } catch (e) { erro = true; }
    checar('recusa dia ' + dia, erro);
  }
  let contaRuim = false;
  try {
    D.criarRecorrencia({ valorCentavos: 100, categoria: 'outros', descricao: 'x',
      diaDoMes: 1, inicioEm: '2026-12-01', contaId: 9999 });
  } catch (e) { contaRuim = true; }
  checar('recusa conta inexistente', contaRuim);

  // Pausar some da lista padrao e volta com o parametro.
  checar('pausar devolve true', D.pausarRecorrencia(id) === true);
  checar('pausada sai da lista', D.recorrencias().every((x) => x.id !== id));
  checar('pausada aparece com incluirPausadas',
    D.recorrencias(true).some((x) => x.id === id));
  checar('retomar devolve para a lista',
    D.pausarRecorrencia(id, true) === true && D.recorrencias().some((x) => x.id === id));
  checar('pausar id inexistente devolve false', D.pausarRecorrencia(9999) === false);

  // Remover NAO apaga os lancamentos ja criados: eles aconteceram de verdade.
  const [lanc] = D.registrar({ tipo: 'gasto', valorCentavos: 150000,
    categoria: 'moradia', descricao: 'aluguel', data: '2026-12-05',
    contaId: cc, recorrenciaId: id });
  // Um contador so para tudo: id repetido faz obterLancamento achar outra coisa.
  checar('ids de conta, fixas e lancamento nao colidem',
    new Set([cc, id, id2, lanc]).size === 4, [cc, id, id2, lanc].join());
  checar('remover devolve true', D.removerRecorrencia(id) === true);
  checar('a fixa sumiu', D.recorrencias(true).every((x) => x.id !== id));
  checar('o lancamento ficou', D.obterLancamento(lanc) !== undefined);
  checar('o lancamento mantem a origem', D.obterLancamento(lanc).recorrenciaId === id);
  checar('remover id inexistente devolve false', D.removerRecorrencia(9999) === false);

  // Persiste: outra instancia sobre a mesma chave enxerga a fixa.
  const arm = armazenamentoFalso();
  const A = criarDados(arm);
  const idA = A.criarRecorrencia({ valorCentavos: 100, categoria: 'outros', descricao: 'p',
    diaDoMes: 9, inicioEm: '2026-12-09' });
  checar('fixa sobrevive ao recarregar', criarDados(arm).recorrencias().length === 1);

  // Pausa, retomada e remocao tambem: fixa que volta sozinha lanca em dobro.
  const gravadas = () => criarDados(arm).recorrencias(true);
  A.pausarRecorrencia(idA);
  checar('pausa sobrevive ao recarregar', gravadas()[0].ativa === false);
  A.pausarRecorrencia(idA, true);
  checar('retomada sobrevive ao recarregar', gravadas()[0].ativa === true);
  A.removerRecorrencia(idA);
  checar('remocao sobrevive ao recarregar', gravadas().length === 0);
}

function testarMaterializar() {
  grupo('materializar contas fixas');

  function comFixa(extra) {
    const D = criarDados(armazenamentoFalso());
    const cc = D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
    const id = D.criarRecorrencia({ valorCentavos: 150000, categoria: 'moradia',
      descricao: 'aluguel', diaDoMes: 5, inicioEm: '2026-12-05', contaId: cc,
      ...extra });
    return { D, cc, id };
  }

  // Idempotencia: o anti-objetivo da spec.
  const a = comFixa();
  checar('cria no dia do vencimento',
    a.D.materializarRecorrencias('2026-12-05').length === 1);
  checar('rodar de novo no mesmo dia nao cria nada',
    a.D.materializarRecorrencias('2026-12-05').length === 0);
  checar('rodar de novo dias depois nao cria nada',
    a.D.materializarRecorrencias('2026-12-20').length === 0);
  checar('so existe um aluguel',
    a.D.estado().lancamentos.filter((l) => l.descricao === 'aluguel').length === 1);
  checar('competencia anotada',
    a.D.recorrencias()[0].ultimaCompetencia === '2026-12');
  const criado = a.D.obterLancamento(a.D.estado().lancamentos[0].id);
  checar('lancamento guarda a origem', criado.recorrenciaId === a.id);
  checar('lancamento cai na data do vencimento', criado.data === '2026-12-05');
  checar('lancamento e gasto', criado.tipo === 'gasto');
  checar('lancamento leva a conta da fixa', String(criado.contaId) === String(a.cc));

  // Nao lanca adiantado.
  const b = comFixa();
  checar('vespera nao lanca', b.D.materializarRecorrencias('2026-12-04').length === 0);
  checar('vespera nao anota competencia', b.D.recorrencias()[0].ultimaCompetencia === null);

  // Foco de revisao 2: seis meses de atraso de uma vez.
  const c = comFixa({ inicioEm: '2026-07-05' });
  const ids = c.D.materializarRecorrencias('2026-12-20');
  checar('seis meses atrasados viram seis lancamentos', ids.length === 6, String(ids.length));
  checar('ids sao todos distintos', new Set(ids).size === 6);
  checar('um por competencia, em ordem',
    c.D.estado().lancamentos.map((l) => l.data).join() ===
    '2026-07-05,2026-08-05,2026-09-05,2026-10-05,2026-11-05,2026-12-05');
  checar('para na competencia certa', c.D.recorrencias()[0].ultimaCompetencia === '2026-12');
  checar('rodar de novo depois do atraso nao cria nada',
    c.D.materializarRecorrencias('2026-12-20').length === 0);

  // Dia 31 em fevereiro cai no ultimo dia do mes, via diaValido.
  const d = comFixa({ diaDoMes: 31, inicioEm: '2027-01-31' });
  d.D.materializarRecorrencias('2027-03-31');
  checar('dia 31 encaixa em fevereiro',
    d.D.estado().lancamentos.map((l) => l.data).join() ===
    '2027-01-31,2027-02-28,2027-03-31',
    d.D.estado().lancamentos.map((l) => l.data).join());

  // fimEm encerra a fixa.
  const e = comFixa({ inicioEm: '2026-10-05', fimEm: '2026-11-30' });
  e.D.materializarRecorrencias('2026-12-20');
  checar('fimEm para a fixa', e.D.estado().lancamentos.length === 2,
    String(e.D.estado().lancamentos.length));
  checar('nada depois de fimEm',
    e.D.estado().lancamentos.every((l) => l.data <= '2026-11-30'));

  /* inicioEm no MEIO do mes, com o dia do mes antes dele: o vencimento deste
     mes ja passou, mas e anterior ao inicio da fixa. A competencia fecha e
     nada e lancado — sem a comparacao `vence >= inicioEm` sairia um lancamento
     com data anterior ao proprio inicio da fixa. */
  const meio = comFixa({ inicioEm: '2026-12-20', diaDoMes: 5 });
  checar('vencimento anterior ao inicioEm nao lanca',
    meio.D.materializarRecorrencias('2026-12-25').length === 0
    && meio.D.estado().lancamentos.length === 0,
    JSON.stringify(meio.D.estado().lancamentos.map((l) => l.data)));
  checar('mas a competencia daquele mes fecha',
    meio.D.recorrencias()[0].ultimaCompetencia === '2026-12',
    String(meio.D.recorrencias()[0].ultimaCompetencia));

  // inicioEm no futuro nao lanca nada agora.
  const f = comFixa({ inicioEm: '2027-03-05' });
  checar('inicio no futuro nao lanca',
    f.D.materializarRecorrencias('2026-12-20').length === 0);

  // ultimaCompetencia na criacao significa "este mes ja esta lancado".
  const g = comFixa({ ultimaCompetencia: '2026-12' });
  checar('competencia inicial pula o mes corrente',
    g.D.materializarRecorrencias('2026-12-20').length === 0);
  checar('e lanca o mes seguinte quando ele chega',
    g.D.materializarRecorrencias('2027-01-20').length === 1);

  // Fixa pausada nao materializa.
  const h = comFixa();
  h.D.pausarRecorrencia(h.id);
  checar('pausada nao lanca', h.D.materializarRecorrencias('2026-12-20').length === 0);

  // Duas fixas no mesmo dia: duas linhas, ids distintos.
  const i = comFixa();
  i.D.criarRecorrencia({ valorCentavos: 5000, categoria: 'assinaturas',
    descricao: 'streaming', diaDoMes: 5, inicioEm: '2026-12-05' });
  const doisIds = i.D.materializarRecorrencias('2026-12-10');
  checar('duas fixas no mesmo dia criam duas linhas', doisIds.length === 2);
  checar('sem id repetido entre elas', new Set(doisIds).size === 2);

  // Foco de revisao 1: conta arquivada depois nao trava a fixa.
  const j = comFixa();
  j.D.arquivarConta(j.cc);
  checar('conta arquivada ainda materializa',
    j.D.materializarRecorrencias('2026-12-10').length === 1);
  checar('e continua atribuida a conta arquivada',
    j.D.estado().lancamentos[0].contaId === j.cc,
    String(j.D.estado().lancamentos[0].contaId));

  // Fixa sem conta nenhuma tambem funciona.
  const k = criarDados(armazenamentoFalso());
  k.criarRecorrencia({ valorCentavos: 9900, categoria: 'servicos',
    descricao: 'internet', diaDoMes: 12, inicioEm: '2026-12-12' });
  checar('fixa sem conta materializa', k.materializarRecorrencias('2026-12-12').length === 1);
  checar('e fica sem conta', k.estado().lancamentos[0].contaId === null);

  // Acervo sem fixa nenhuma: barato e silencioso.
  const l = criarDados(armazenamentoFalso());
  checar('sem fixas nao cria nada', l.materializarRecorrencias('2026-12-12').length === 0);

  /* O armazenamento pode recusar uma escrita no meio (cota cheia). O que ficou
     gravado precisa ser coerente: lancamento sem a competencia junto vira
     aluguel em dobro na proxima abertura. Testa a recusa em cada escrita. */
  for (let aceitas = 0; aceitas <= 4; aceitas++) {
    const disco = armazenamentoFalso();
    let restantes = Infinity;
    const antes = criarDados({
      getItem: (c) => disco.getItem(c),
      setItem: (c, v) => {
        if (restantes-- <= 0) throw new Error('cota cheia');
        disco.setItem(c, v);
      },
    });
    antes.criarRecorrencia({ valorCentavos: 150000, categoria: 'moradia',
      descricao: 'aluguel', diaDoMes: 5, inicioEm: '2026-10-05' });
    restantes = aceitas;
    antes.materializarRecorrencias('2026-12-20');

    const reaberto = criarDados(disco);
    reaberto.materializarRecorrencias('2026-12-20');
    const datas = reaberto.estado().lancamentos.map((x) => x.data).join();
    checar(`escrita recusada apos ${aceitas} nao duplica nem perde`,
      datas === '2026-10-05,2026-11-05,2026-12-05', datas);
  }

  /* Backup editado a mao ou truncado: substituir() nao valida as fixas. Uma
     sem inicioEm aproveitavel nao pode impedir as outras de sairem. A ruim
     vence antes (dia 1), para ser a primeira do laco. */
  const boa = { id: 2, tipo: 'gasto', valorCentavos: 9900, categoria: 'servicos',
    descricao: 'internet', contaId: null, diaDoMes: 12, inicioEm: '2026-12-12',
    fimEm: null, ativa: true, ultimaCompetencia: null };
  for (const [rotulo, estrago] of [
    ['ausente', { inicioEm: undefined }],
    ['nulo', { inicioEm: null }],
    ['em outro formato', { inicioEm: '01/12/2026' }],
    ['ausente mas ja com competencia', { inicioEm: undefined, ultimaCompetencia: '2026-10' }],
  ]) {
    const ruim = { ...boa, id: 1, descricao: 'aluguel', diaDoMes: 1, ...estrago };
    const m = criarDados(armazenamentoFalso());
    m.substituir(JSON.parse(JSON.stringify({ versao: 3, lancamentos: [],
      contas: [], orcamentos: [], recorrencias: [ruim, boa] })));
    let erro = '';
    try { m.materializarRecorrencias('2026-12-20'); } catch (e) { erro = e.message; }
    const saiu = m.estado().lancamentos.map((x) => x.descricao).join();
    checar(`inicioEm ${rotulo} nao trava as outras fixas`,
      saiu === 'internet', erro || saiu);
    checar(`inicioEm ${rotulo} deixa o registro como estava`,
      m.recorrencias()[0].ultimaCompetencia === (ruim.ultimaCompetencia ?? null),
      String(m.recorrencias()[0].ultimaCompetencia));
  }

  /* Mesmo caminho, outros estragos. */
  function importar(estragoDaPrimeira) {
    const m = criarDados(armazenamentoFalso());
    const ruim = { ...boa, id: 1, descricao: 'aluguel', diaDoMes: 1,
      inicioEm: '2026-12-01', ...estragoDaPrimeira };
    m.substituir(JSON.parse(JSON.stringify({ versao: 3, lancamentos: [],
      contas: [], orcamentos: [], recorrencias: [ruim, boa] })));
    let erro = '';
    const aviso = console.error;
    console.error = () => {};            // o aviso e esperado aqui
    try { m.materializarRecorrencias('2026-12-20'); } catch (e) { erro = e.message; }
    finally { console.error = aviso; }
    const lancados = m.estado().lancamentos;
    return { m, erro, lancados, saiu: lancados.map((x) => x.descricao).join() };
  }

  // Conta que nao existe: sai sem conta, em vez de sumir todo mes.
  const semDono = importar({ contaId: 999 });
  checar('conta inexistente nao trava as outras fixas',
    semDono.saiu.includes('internet'), semDono.erro || semDono.saiu);
  const orfao = semDono.lancados.find((x) => x.descricao === 'aluguel');
  checar('fixa com conta inexistente sai sem conta',
    !!orfao && orfao.contaId === null, semDono.erro || semDono.saiu);
  checar('e sem fatura', !!orfao && orfao.faturaEm === null,
    semDono.erro || semDono.saiu);

  /* Isolamento do laço: registro que a migração deixa passar e só estoura ao
     lançar. A competência numérica não é zerada de propósito (zerar relançaria
     meses já pagos). */
  const quebrada = importar({ ultimaCompetencia: 202610 });
  checar('fixa que estoura no laco nao trava as outras', quebrada.saiu === 'internet',
    quebrada.erro || quebrada.saiu);
  checar('e o registro que estourou fica como estava',
    quebrada.m.recorrencias()[0].ultimaCompetencia === 202610);

  /* Saneamento na migracao: o que chega torto do backup e resolvido na porta,
     antes de qualquer consulta. */
  function sanear(lista) {
    const m = criarDados(armazenamentoFalso());
    let erro = '';
    let datas = '';
    let fixas = [];
    try {
      m.substituir(JSON.parse(JSON.stringify({ versao: 3, lancamentos: [],
        contas: [], orcamentos: [], recorrencias: lista })));
      m.materializarRecorrencias('2026-12-20');
      fixas = m.recorrencias(true);
      datas = m.estado().lancamentos.map((x) => x.descricao).join();
    } catch (e) { erro = e.message; }
    return { erro, fixas, saiu: datas, m };
  }

  const lixo = sanear([null, 7, 'fixa', [], boa]);
  checar('entrada que nao e objeto e descartada',
    lixo.fixas.length === 1 && lixo.saiu === 'internet', lixo.erro || lixo.saiu);

  /* Fixa sem id: o id e a unica alca dela, como no lancamento. Duas sem id
     respondem ao mesmo String(undefined), entao itemFixa desenha
     data-fixa="undefined" nas duas e remover a "internet" removeria o
     "aluguel". DUAS de proposito: com uma so nao ha com quem colidir e o
     teste passaria com o defeito no lugar. */
  const semIdFixa = sanear([
    { ...boa, id: undefined, descricao: 'aluguel', diaDoMes: 5,
      inicioEm: '2026-12-01' },
    { ...boa, id: undefined }]);
  const idsFixas = semIdFixa.fixas.map((r) => r.id);
  checar('fixa sem id ganha um',
    idsFixas.length === 2 && idsFixas.every((x) => Number.isInteger(x) && x > 0),
    JSON.stringify(idsFixas));
  checar('e duas fixas sem id ganham ids distintos',
    new Set(idsFixas).size === 2, JSON.stringify(idsFixas));
  const porIdFixa = idsFixas
    .map((x) => (semIdFixa.m.obterRecorrencia(x) || {}).descricao);
  checar('cada fixa responde por si pelo id',
    porIdFixa.join() === 'aluguel,internet', JSON.stringify(porIdFixa));
  /* Sem id na fixa, registrar() grava recorrenciaId null: a linha perde a
     marca "fixa" e a grade de categorias para de pular esses lancamentos. */
  const origens = semIdFixa.m.estado().lancamentos.map((l) => l.recorrenciaId);
  checar('e o lancamento dela lembra de qual fixa veio',
    origens.length === 2 && new Set(origens).size === 2
    && origens.every((x) => idsFixas.includes(x)), JSON.stringify(origens));
  const gradeSemId = semIdFixa.m.categoriasMaisUsadas('2026-01-01', '2026-12-31');
  checar('fixa sem id tambem fica fora da grade de categorias',
    gradeSemId[0] === 'mercado', gradeSemId.slice(0, 3).join());
  // Id que serve nunca e trocado: e por ele que a folha das fixas acha a linha.
  const idFixaTorto = sanear([{ ...boa, id: 'x"y' }]);
  checar('id de fixa que serve fica como veio',
    idFixaTorto.fixas[0].id === 'x"y', String(idFixaTorto.fixas[0].id));

  const semNome = { ...boa, descricao: undefined, categoria: undefined };
  const gemeas = sanear([{ ...semNome, id: 1 }, { ...semNome, id: 2 }]);
  checar('duas fixas sem descricao no mesmo dia saem as duas',
    gemeas.saiu === 'sem descrição,sem descrição', gemeas.erro || gemeas.saiu);
  checar('categoria ausente vira outros',
    gemeas.fixas.length === 2 && gemeas.fixas.every((r) => r.categoria === 'outros'),
    gemeas.erro);

  const numerica = sanear([{ ...boa, id: 1, descricao: 42 }, boa]);
  checar('descricao que nao e texto nao derruba a ordenacao',
    numerica.saiu === 'internet,sem descrição', numerica.erro || numerica.saiu);

  /* Nada e apagado: substituir() grava na hora, e o que sumisse aqui nao
     voltaria nem exportando depois. O que nao da para consertar fica guardado
     e e pulado na hora de lancar. */
  /* Qual guarda cada caso exercita:
     - booleano e '99.00': Number.isInteger(valor). registrar() converte com
       Number() e lancaria 1 e 99 centavos.
     - negativo, 'abc' e sem valor: NAO exercitam a clausula do valor neste
       laco, porque registrar() ja os recusa. Ficam pelo "guardada e nao
       lancada". Quem prende a clausula `valor <= 0` e o caso de valor zero
       com mes anterior ao inicioEm, logo abaixo.
     - dia zero, 40 e 12.5: dia < 1, dia > 31 e Number.isInteger(dia). Comecam
       em outubro para haver vencimento depois do inicio; em dezembro o dia
       zero seria pulado com ou sem guarda.
     - sem dia: nao lanca de jeito nenhum (a data sai NaN e encerra o laco), so
       prova que o registro fica guardado. */
  const cedo = '2026-10-01';
  for (const [rotulo, estrago] of [
    ['valor negativo', { valorCentavos: -1 }],
    ['valor que nao e numero', { valorCentavos: 'abc' }],
    ['valor com casas decimais', { valorCentavos: '99.00' }],
    ['valor booleano', { valorCentavos: true }],
    ['sem valor', { valorCentavos: undefined }],
    ['dia zero', { diaDoMes: 0, inicioEm: cedo }],
    ['dia 40', { diaDoMes: 40, inicioEm: cedo }],
    ['dia quebrado', { diaDoMes: 12.5, inicioEm: cedo }],
    ['sem dia', { diaDoMes: undefined }],
  ]) {
    const x = sanear([{ ...boa, id: 1, descricao: 'aluguel', ...estrago }, boa]);
    checar(`fixa com ${rotulo} fica guardada`,
      x.fixas.length === 2, x.erro || String(x.fixas.length));
    checar(`fixa com ${rotulo} nao e lancada`, x.saiu === 'internet', x.erro || x.saiu);
    // Campo presente e invalido nao e "consertado": o original se perderia.
    const guardada = x.fixas.find((r) => r.id === 1) || {};
    checar(`fixa com ${rotulo} fica como veio`,
      Object.keys(estrago).every((k) => guardada[k] === estrago[k]),
      JSON.stringify(guardada));
  }

  /* A clausula `valor <= 0` da guarda nao e redundante com a recusa do
     registrar(): ela protege a MARCA. Com valor zero e um mes anterior ao
     inicioEm, aquele mes avanca a competencia SEM chamar registrar (logo sem
     estourar), e a fixa pularia de vez um mes que nunca foi lancado. */
  const zeroAntesDoInicio = sanear([{ ...boa, id: 1, descricao: 'aluguel',
    valorCentavos: 0, diaDoMes: 5, inicioEm: '2026-10-20' }]);
  checar('fixa de valor zero nao mexe na competencia',
    zeroAntesDoInicio.fixas[0].ultimaCompetencia === null,
    String(zeroAntesDoInicio.fixas[0].ultimaCompetencia));
  checar('e nao lanca nada', zeroAntesDoInicio.saiu === '',
    zeroAntesDoInicio.erro || zeroAntesDoInicio.saiu);

  // Texto so de digitos e o mesmo numero: converte sem adivinhar.
  const emTexto = sanear([{ ...boa, valorCentavos: '9900', diaDoMes: '12' }]);
  checar('valor e dia em texto viram numero e lancam',
    emTexto.saiu === 'internet' && emTexto.fixas[0].valorCentavos === 9900
      && emTexto.fixas[0].diaDoMes === 12, emTexto.erro || JSON.stringify(emTexto.fixas));

  // Fixa e sempre gasto, venha o que vier no backup.
  const torta = sanear([{ ...boa, tipo: 'transferencia' }]);
  checar('tipo do backup e fixado em gasto',
    torta.fixas.length === 1 && torta.fixas[0].tipo === 'gasto',
    torta.erro || JSON.stringify(torta.fixas));
  const naMao = comFixa();
  naMao.D.recorrencias()[0].tipo = 'transferencia';   // sem passar pela porta
  naMao.D.materializarRecorrencias('2026-12-05');
  checar('lancamento de fixa e sempre gasto',
    naMao.D.estado().lancamentos[0].tipo === 'gasto',
    naMao.D.estado().lancamentos[0].tipo);

  // Um null em contas nao pode calar todas as fixas.
  const comNulo = criarDados(armazenamentoFalso());
  comNulo.substituir(JSON.parse(JSON.stringify({ versao: 3, lancamentos: [],
    orcamentos: [],
    contas: [null, { id: 5, nome: 'Nubank', tipo: 'corrente' }],
    recorrencias: [{ ...boa, id: 1, descricao: 'aluguel', contaId: 5 }, boa] })));
  const avisar = console.error;
  console.error = () => {};
  comNulo.materializarRecorrencias('2026-12-20');
  console.error = avisar;
  const contasDosLancados = comNulo.estado().lancamentos.map((x) => x.contaId).join();
  checar('null em contas nao impede as fixas, com e sem conta',
    contasDosLancados === '5,', contasDosLancados);

  // Fixa no cartao: cada mes cai na sua fatura (fecha 10, vence 17).
  const { D: comCartao, cartao } = cenario();
  comCartao.criarRecorrencia({ valorCentavos: 3990, categoria: 'assinaturas',
    descricao: 'streaming', diaDoMes: 12, inicioEm: '2026-10-12', contaId: cartao });
  comCartao.materializarRecorrencias('2026-12-20');
  const naFatura = comCartao.estado().lancamentos.map((x) => x.faturaEm);
  checar('fixa no cartao cai na fatura de cada mes',
    igual(naFatura, ['2026-11-17', '2026-12-17', '2027-01-17']),
    JSON.stringify(naFatura));

  /* Fixa num cartao cuja fatura daquele mes ja esta coberta: o lancamento cai
     nela do mesmo jeito e a fatura reabre com a diferenca. */
  const quitada = cenario();
  quitada.D.registrar({ tipo: 'gasto', valorCentavos: 25000, categoria: 'compras',
    descricao: 'tenis', data: '2026-12-01', contaId: quitada.cartao });
  quitada.D.pagarFatura(quitada.cartao, quitada.cc, '2026-12-17', '2026-12-15');
  checar('a fatura de dezembro comeca paga e sem nada em aberto',
    quitada.D.faturaPaga(quitada.cartao, '2026-12-17')
    && quitada.D.faturasEmAberto(quitada.cartao).length === 0,
    JSON.stringify(quitada.D.faturasEmAberto(quitada.cartao)));

  const idFixa = quitada.D.criarRecorrencia({ valorCentavos: 2500,
    categoria: 'assinaturas', descricao: 'netflix', diaDoMes: 5,
    inicioEm: '2026-12-01', contaId: quitada.cartao });
  const criadosNaPaga = quitada.D.materializarRecorrencias('2026-12-20');
  /* `|| {}`: sem a guarda, uma regressao que nao lance nada aqui relata a
     primeira falha e depois aborta a suite inteira num TypeError. */
  const netflix = quitada.D.obterLancamento(criadosNaPaga[0]) || {};
  checar('conta fixa cai no cartao mesmo com a fatura coberta',
    criadosNaPaga.length === 1
    && String(netflix.contaId) === String(quitada.cartao)
    && netflix.faturaEm === '2026-12-17',
    `${netflix.contaId} / ${netflix.faturaEm}`);
  const reaberta = quitada.D.faturasEmAberto(quitada.cartao);
  checar('e a fatura reabre com o valor da fixa',
    !quitada.D.faturaPaga(quitada.cartao, '2026-12-17')
    && reaberta.length === 1 && reaberta[0].restante === 2500,
    JSON.stringify(reaberta));
  checar('a competencia anda igual',
    quitada.D.obterRecorrencia(idFixa).ultimaCompetencia === '2026-12',
    String(quitada.D.obterRecorrencia(idFixa).ultimaCompetencia));
  // 25000 do tenis + 2500 da fixa; o pagamento e transferencia e nao soma.
  checar('o gasto continua contando no mes',
    quitada.D.total('gasto', '2026-12-01', '2026-12-31') === 27500,
    String(quitada.D.total('gasto', '2026-12-01', '2026-12-31')));

  // E o mes seguinte sai UMA vez e no cartao.
  const criadosDepois = quitada.D.materializarRecorrencias('2027-01-20');
  const janeiro = quitada.D.obterLancamento(criadosDepois[0]) || {};
  checar('o mes seguinte sai uma vez so', criadosDepois.length === 1,
    String(criadosDepois.length));
  checar('e vai para o cartao, na fatura dele',
    String(janeiro.contaId) === String(quitada.cartao)
    && janeiro.faturaEm === '2027-01-17',
    `${janeiro.contaId} / ${janeiro.faturaEm}`);
  checar('rodar de novo depois disso nao cria nada',
    quitada.D.materializarRecorrencias('2027-01-20').length === 0);

  // `ate` vem do nosso codigo: forma errada e erro de programacao, e grita.
  for (const ate of [undefined, '2026-12', '20/12/2026', new Date()]) {
    let recusou = false;
    try { comFixa().D.materializarRecorrencias(ate); }
    catch (e) { recusou = /AAAA-MM-DD/.test(e.message); }
    checar(`ate ${String(ate).slice(0, 15)} e recusado`, recusou);
  }

  // Fixa lancada sozinha nao pode empurrar para tras o que a pessoa digita.
  const grade = comFixa({ inicioEm: '2026-10-05' });
  grade.D.materializarRecorrencias('2026-12-20');
  grade.D.registrar({ tipo: 'gasto', valorCentavos: 2000, categoria: 'lazer',
    descricao: 'cinema', data: '2026-12-01' });
  const ordem = grade.D.categoriasMaisUsadas('2026-01-01', '2026-12-31');
  checar('conta fixa nao conta na grade de categorias',
    ordem[0] === 'lazer', ordem.slice(0, 3).join());

  const semAtiva = sanear([{ ...boa, ativa: undefined }]);
  checar('fixa sem o campo ativa continua valendo',
    semAtiva.saiu === 'internet', semAtiva.erro || semAtiva.saiu);
  const parada = sanear([{ ...boa, ativa: false }]);
  checar('fixa pausada no backup continua pausada',
    parada.fixas.length === 1 && parada.saiu === '', parada.erro || parada.saiu);

  // A mesma porta vale para o que ja esta no aparelho.
  const doAparelho = criarDados(armazenamentoFalso({ [CHAVE]: JSON.stringify({
    versao: 3, lancamentos: [], contas: [], orcamentos: [],
    recorrencias: [null, boa] }) }));
  let erroCarga = '';
  try { doAparelho.materializarRecorrencias('2026-12-20'); }
  catch (e) { erroCarga = e.message; }
  checar('dado ja gravado tambem e saneado ao abrir',
    doAparelho.estado().lancamentos.length === 1, erroCarga);
}

function testarEditar() {
  grupo('corrigir lancamento');
  const { D, cc, cartao } = cenario();   // cartao fecha 10 / vence 17

  const [id] = D.registrar({ tipo: 'gasto', valorCentavos: 5000,
    categoria: 'mercado', descricao: 'feira', data: '2026-03-05', contaId: cc });

  // Campos simples.
  D.editar(id, { valorCentavos: 7000, categoria: 'alimentacao', descricao: 'feira grande' });
  let l = D.obterLancamento(id);
  checar('muda valor', l.valorCentavos === 7000);
  checar('muda categoria', l.categoria === 'alimentacao');
  checar('muda descricao', l.descricao === 'feira grande');
  checar('nao mexe no que nao foi passado', l.data === '2026-03-05');
  checar('devolve o lancamento', D.editar(id, { descricao: 'z' }).descricao === 'z');

  // Chave ausente vs chave com null: a divergencia do Python.
  D.editar(id, {});
  checar('objeto vazio nao mexe em nada', D.obterLancamento(id).contaId !== null);
  D.editar(id, { contaId: null });
  checar('contaId null limpa a conta', D.obterLancamento(id).contaId === null);
  checar('sem conta, faturaEm fica null', D.obterLancamento(id).faturaEm === null);

  // Mudar para cartao calcula a fatura. Dia 5 < fechamento 10 -> fatura de marco.
  D.editar(id, { contaId: cartao });
  checar('conta vira cartao e ganha fatura',
    D.obterLancamento(id).faturaEm === '2026-03-17', D.obterLancamento(id).faturaEm);

  // Mudar a data dentro do cartao muda de fatura: 15 >= fechamento 10 -> abril.
  D.editar(id, { data: '2026-03-15' });
  checar('mudar a data recalcula a fatura',
    D.obterLancamento(id).faturaEm === '2026-04-17', D.obterLancamento(id).faturaEm);

  // Voltar para conta corrente zera a fatura.
  D.editar(id, { contaId: cc });
  checar('sair do cartao zera a fatura', D.obterLancamento(id).faturaEm === null);

  // Foco de revisao 3: valor invalido e recusado, nao gravado.
  for (const mau of [0, -1, 10.5, '100', null]) {
    let erro = false;
    try { D.editar(id, { valorCentavos: mau }); } catch (e) { erro = true; }
    checar('recusa valor ' + JSON.stringify(mau), erro);
  }
  checar('valor recusado nao foi gravado', D.obterLancamento(id).valorCentavos === 7000);

  let contaRuim = false;
  try { D.editar(id, { contaId: 9999 }); } catch (e) { contaRuim = true; }
  checar('recusa conta inexistente', contaRuim);
  let semId = false;
  try { D.editar(9999, { descricao: 'x' }); } catch (e) { semId = true; }
  checar('recusa lancamento inexistente', semId);

  // Recusa 1: transferencia e pagamento de fatura nao sao editaveis.
  const t = D.transferir({ valorCentavos: 1000, origemId: cc, destinoId: cartao,
    data: '2026-03-20' });
  let recusouT = false;
  try { D.editar(t, { descricao: 'outra coisa' }); } catch (e) { recusouT = true; }
  checar('recusa editar transferencia', recusouT);

  const { D: D2, cc: cc2, cartao: ct2 } = cenario();
  D2.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: '2026-03-05', contaId: ct2 });
  const fatura = D2.faturasEmAberto(ct2)[0].faturaEm;
  const pag = D2.pagarFatura(ct2, cc2, fatura, '2026-04-17');
  let recusouP = false;
  try { D2.editar(pag, { valorCentavos: 100 }); } catch (e) { recusouP = true; }
  checar('recusa editar pagamento de fatura', recusouP);
  checar('mudar o valor do pagamento nao reabre a fatura', D2.faturaPaga(ct2, fatura) === true);

  // Recusa 2: parcela so aceita descricao e categoria.
  const parcelas = D.registrar({ tipo: 'gasto', valorCentavos: 120000,
    categoria: 'compras', descricao: 'geladeira', data: '2026-03-05',
    contaId: cartao, parcelas: 12 });
  const p = parcelas[0];
  D.editar(p, { descricao: 'geladeira nova', categoria: 'moradia' });
  checar('parcela aceita descricao', D.obterLancamento(p).descricao === 'geladeira nova');
  checar('parcela aceita categoria', D.obterLancamento(p).categoria === 'moradia');
  for (const campo of [{ valorCentavos: 100 }, { data: '2026-04-05' }, { contaId: cc }]) {
    let erro = false;
    try { D.editar(p, campo); } catch (e) { erro = true; }
    checar('parcela recusa ' + Object.keys(campo)[0], erro);
  }
  checar('a soma do parcelamento continua inteira',
    soma(parcelas.map((x) => D.obterLancamento(x).valorCentavos)) === 120000);

  // Persiste.
  const arm = armazenamentoFalso();
  const A = criarDados(arm);
  const [um] = A.registrar({ tipo: 'gasto', valorCentavos: 100, categoria: 'outros',
    descricao: 'antes', data: '2026-12-01' });
  A.editar(um, { descricao: 'depois' });
  checar('edicao sobrevive ao recarregar',
    criarDados(arm).obterLancamento(um).descricao === 'depois');
}

/* O que o grupo acima nao consegue reprovar: cada caso aqui mira uma guarda. */
function testarEditarGuardas() {
  grupo('corrigir lancamento: guardas');
  const { D, cc, cartao } = cenario();
  const recusa = (id, campos) => {
    try { D.editar(id, campos); return false; } catch (e) { return true; }
  };

  const [id] = D.registrar({ tipo: 'gasto', valorCentavos: 5000,
    categoria: 'mercado', descricao: 'feira', data: '2026-03-05', contaId: cartao });
  const antes = JSON.stringify(D.obterLancamento(id));

  // Um campo bom junto de um ruim: nada pode ser gravado.
  checar('recusa conjunto com conta ruim',
    recusa(id, { valorCentavos: 9000, descricao: 'meio', contaId: 9999 }));
  // Um lancamento novo por caso: um null gravado por engano faria o proximo
  // estourar por outro motivo, e ele passaria sem a guarda.
  for (const data of [null, '', '05/03/2026']) {
    const [novo] = D.registrar({ tipo: 'gasto', valorCentavos: 100,
      categoria: 'outros', data: '2026-03-05', contaId: cartao });
    checar('recusa data ' + JSON.stringify(data), recusa(novo, { data }));
  }
  recusa(id, { descricao: 'meio', data: null });
  checar('recusa nao deixa o lancamento pela metade',
    JSON.stringify(D.obterLancamento(id)) === antes, JSON.stringify(D.obterLancamento(id)));

  // Partindo do cartao, onde ha fatura para zerar.
  D.editar(id, { contaId: null });
  checar('tirar a conta de um gasto no cartao zera a fatura',
    D.obterLancamento(id).faturaEm === null, D.obterLancamento(id).faturaEm);

  D.editar(id, { categoria: null, descricao: null });
  checar('null em categoria volta ao padrao', D.obterLancamento(id).categoria === 'outros');
  checar('null em descricao volta ao padrao',
    D.obterLancamento(id).descricao === 'sem descrição');

  // Data e conta recalculariam a fatura do pagamento: so a recusa impede.
  D.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: '2026-03-05', contaId: cartao });
  const pag = D.pagarFatura(cartao, cc, '2026-03-17', '2026-03-17');
  recusa(pag, { data: '2026-03-18' });
  recusa(pag, { contaId: cc });
  checar('mexer na data ou conta do pagamento nao desfaz a quitacao',
    D.faturaPaga(cartao, '2026-03-17') === true);
}

/* Fatura coberta: so o que tira dinheiro dela fica travado. */
function testarEditarFaturaPaga() {
  grupo('corrigir lancamento: fatura paga');

  // Fatura de marco coberta, com uma compra so. Cada caso monta a sua.
  function coberta() {
    const c = cenario();
    const gastar = (data, contaId) => c.D.registrar({ tipo: 'gasto',
      valorCentavos: 10000, categoria: 'compras', descricao: 'tenis', data,
      contaId })[0];
    const id = gastar('2026-03-05', c.cartao);
    c.D.pagarFatura(c.cartao, c.cc, '2026-03-17', '2026-03-17');
    const paga = () => c.D.faturaPaga(c.cartao, '2026-03-17');
    const restante = () => c.D.restanteDaFatura(c.cartao, '2026-03-17');
    const recusa = (alvo, campos) => {
      try { c.D.editar(alvo, campos); return ''; } catch (e) { return e.message; }
    };
    return { ...c, id, gastar, paga, restante, recusa };
  }
  const desfazer = /apague o pagamento/;

  const deFora = coberta();
  const solto = deFora.gastar('2026-03-05', deFora.cc);
  checar('mover compra para dentro de fatura coberta reabre a fatura',
    deFora.recusa(solto, { contaId: deFora.cartao }) === ''
    && !deFora.paga() && deFora.restante() === 10000, deFora.restante());

  const deAbril = coberta();
  const abril = deAbril.gastar('2026-03-15', deAbril.cartao);
  checar('mudar a data para dentro de fatura coberta tambem reabre',
    deAbril.recusa(abril, { data: '2026-03-05' }) === ''
    && !deAbril.paga() && deAbril.restante() === 10000, deAbril.restante());

  const subir = coberta();
  checar('aumentar o valor de compra em fatura coberta reabre a fatura',
    subir.recusa(subir.id, { valorCentavos: 90000 }) === ''
    && !subir.paga() && subir.restante() === 80000, subir.restante());

  const tirar = coberta();
  /* Mesmo fechamento e vencimento: a fatura nova teria a MESMA data, e so a
     troca de conta denuncia que o dinheiro saiu daqui. */
  const gemeo = tirar.D.criarConta({ nome: 'Master', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  const antes = JSON.stringify(tirar.D.obterLancamento(tirar.id));
  for (const [rotulo, campos] of [
    ['para conta corrente', { contaId: tirar.cc }],
    ['para sem conta', { contaId: null }],
    ['para outro cartao de mesmo vencimento', { contaId: gemeo }],
    ['mudando a data para outro vencimento', { data: '2026-03-15' }],
  ]) {
    const motivo = tirar.recusa(tirar.id, { descricao: 'meio', ...campos });
    checar(`tirar compra de fatura coberta e recusado: ${rotulo}`,
      desfazer.test(motivo), motivo || 'aceitou');
  }
  checar('tirar recusado nao grava nada',
    JSON.stringify(tirar.D.obterLancamento(tirar.id)) === antes && tirar.paga(),
    JSON.stringify(tirar.D.obterLancamento(tirar.id)));

  const baixar = coberta();
  const motivo = baixar.recusa(baixar.id, { valorCentavos: 9999 });
  checar('baixar o valor de compra em fatura coberta e recusado',
    desfazer.test(motivo)
    && baixar.D.obterLancamento(baixar.id).valorCentavos === 10000,
    motivo || 'aceitou');

  const manter = coberta();
  checar('fatura coberta: o que nao tira dinheiro passa',
    manter.recusa(manter.id, { valorCentavos: 10000, data: '2026-03-04',
      contaId: manter.cartao }) === '' && manter.paga());
  checar('fatura paga: aceita descricao e categoria',
    manter.recusa(manter.id, { descricao: 'tenis azul', categoria: 'lazer' }) === ''
    && manter.D.obterLancamento(manter.id).descricao === 'tenis azul');

  // Receita no cartao nao soma na fatura, entao nao ha o que travar.
  const [estorno] = manter.D.registrar({ tipo: 'receita', valorCentavos: 500,
    categoria: 'outros', data: '2026-03-05', contaId: manter.cartao });
  checar('receita no ciclo pago continua editavel',
    manter.recusa(estorno, { valorCentavos: 400 }) === '');

  // Transferencia comum tem faturaEm null, igual ao gasto fora do cartao.
  const naCorrente = manter.gastar('2026-03-05', manter.cc);
  manter.D.transferir({ valorCentavos: 100, origemId: manter.cartao,
    destinoId: manter.cc, data: '2026-03-20' });
  checar('transferencia sem fatura nao trava gasto da conta',
    manter.recusa(naCorrente, { valorCentavos: 200 }) === '');

  /* O que protege e o dinheiro pago, nao o rotulo "coberta": uma compra nova
     reabre a fatura, e encolher a antiga deixaria o pago maior que o devido. */
  function reaberta() {
    const c = coberta();
    c.gastar('2026-03-06', c.cartao);          // total 20000, pago 10000
    return c;
  }
  // A sequencia da sonda: paga 500, chega 100, tenta tirar da compra de 500.
  for (const [rotulo, campos] of [
    ['baixando o valor', () => ({ valorCentavos: 10000 })],
    ['mudando a data para outro vencimento', () => ({ data: '2026-03-15' })],
    ['mudando a conta', (c) => ({ contaId: c.cc })],
  ]) {
    const c = cenario();
    const comprar = (valorCentavos, data) => c.D.registrar({ tipo: 'gasto',
      valorCentavos, categoria: 'mercado', data, contaId: c.cartao })[0];
    const grande = comprar(50000, '2026-03-05');
    c.D.pagarFatura(c.cartao, c.cc, '2026-03-17', '2026-03-17');
    comprar(10000, '2026-03-06');
    const antesDaSonda = JSON.stringify(c.D.obterLancamento(grande));
    let motivo = '';
    try { c.D.editar(grande, campos(c)); } catch (e) { motivo = e.message; }
    checar(`fatura reaberta: o pago nao passa do devido, ${rotulo}`,
      desfazer.test(motivo)
      && JSON.stringify(c.D.obterLancamento(grande)) === antesDaSonda,
      motivo || 'aceitou');
  }

  const folga = reaberta();                    // 20000 devidos, 10000 pagos
  checar('com folga, baixar o valor passa',
    folga.recusa(folga.id, { valorCentavos: 100 }) === ''
    && folga.restante() === 100, folga.restante());
  const justo = reaberta();
  checar('com folga, tirar a compra passa',
    justo.recusa(justo.id, { contaId: justo.cc }) === '' && justo.paga(),
    justo.restante());

  const parcial = cenario();
  const [meia] = parcial.D.registrar({ tipo: 'gasto', valorCentavos: 10000,
    categoria: 'mercado', data: '2026-03-05', contaId: parcial.cartao });
  parcial.D.pagarFatura(parcial.cartao, parcial.cc, '2026-03-17', '2026-03-17', 4000);
  const tentar = (campos) => {
    try { parcial.D.editar(meia, campos); return ''; } catch (e) { return e.message; }
  };
  checar('paga em parte: baixar abaixo do pago e recusado',
    desfazer.test(tentar({ valorCentavos: 3999 })));
  checar('paga em parte: baixar ate o pago passa',
    tentar({ valorCentavos: 4000 }) === ''
    && parcial.D.faturaPaga(parcial.cartao, '2026-03-17'));

  /* Pagar a mais e permitido, entao uma fatura pode ja estar com sobra. O que
     nao diminui o devido continua passando, senao nem a descricao gravaria. */
  const sobra = cenario();
  const [pouco] = sobra.D.registrar({ tipo: 'gasto', valorCentavos: 10000,
    categoria: 'mercado', data: '2026-03-05', contaId: sobra.cartao });
  sobra.D.pagarFatura(sobra.cartao, sobra.cc, '2026-03-17', '2026-03-17', 15000);
  /* Devolve o motivo, e nao um booleano: qualquer outro erro de validacao
     passaria por guarda do dinheiro funcionando. */
  const passa = (campos) => {
    try { sobra.D.editar(pouco, campos); return ''; } catch (e) { return e.message; }
  };
  const naDescricao = passa({ descricao: 'feira' });
  checar('paga a mais: descricao grava', naDescricao === '', naDescricao);
  const aoSubir = passa({ valorCentavos: 11000 });
  checar('paga a mais: subir o valor passa', aoSubir === '', aoSubir);
  const aoBaixar = passa({ valorCentavos: 9000 });
  checar('paga a mais: baixar e recusado', desfazer.test(aoBaixar),
    aoBaixar || 'aceitou');
}

// ---------------------------------------------------------------------------

/* Duas abas são dois criarDados sobre o MESMO armazenamento. */
function testarDuasAbas() {
  grupo('duas abas');
  const gasto = (valorCentavos, data) => ({ tipo: 'gasto', valorCentavos,
    categoria: 'mercado', data: data || '2026-12-01' });
  const valores = (lista) => lista.map((l) => l.valorCentavos);
  const gravado = (arm) => JSON.parse(arm._bruto()[CHAVE]);
  const mensagem = (fn) => {
    try { fn(); return 'não jogou'; } catch (e) { return e.message; }
  };
  const contar = (arm, metodo) => {
    const original = arm[metodo];
    const conta = { vezes: 0 };
    arm[metodo] = (...args) => { conta.vezes++; return original(...args); };
    return conta;
  };

  // 1. a segunda aba não apaga o lançamento da primeira
  const arm = armazenamentoFalso();
  const A = criarDados(arm); const B = criarDados(arm);
  A.registrar({ tipo: 'gasto', valorCentavos: 1000, categoria: 'mercado', data: '2026-12-01' });
  B.registrar({ tipo: 'gasto', valorCentavos: 2000, categoria: 'transporte', data: '2026-12-02' });
  const C = criarDados(arm);
  checar('as duas abas lançam e nada some', C.estado().lancamentos.length === 2,
    String(C.estado().lancamentos.length));
  checar('a soma bate', soma(C.estado().lancamentos.map((l) => l.valorCentavos)) === 3000);

  // 2. ids não colidem entre abas  (proximoId é "maior + 1")
  const ids = C.estado().lancamentos.map((l) => l.id);
  checar('ids não colidem', ids[0] !== ids[1], JSON.stringify(ids));

  // 3. a aba velha não ressuscita o que a outra apagou
  const arm3 = armazenamentoFalso();
  const [apagado] = criarDados(arm3).registrar(gasto(1000));
  const A3 = criarDados(arm3); const B3 = criarDados(arm3);
  B3.apagarId(apagado);
  A3.registrar(gasto(2000));
  checar('aba velha não ressuscita o apagado',
    igual(valores(gravado(arm3).lancamentos), [2000]),
    JSON.stringify(valores(gravado(arm3).lancamentos)));

  // 4. mesma fatura duas vezes: a aba velha é recusada
  const arm4 = armazenamentoFalso();
  const S = criarDados(arm4);
  const cc = S.criarConta({ nome: 'Nubank', tipo: 'corrente', saldoInicialCentavos: 100000 });
  const cartao = S.criarConta({
    nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17,
  });
  S.registrar({ ...gasto(5000, '2026-03-05'), contaId: cartao });
  const A4 = criarDados(arm4); const B4 = criarDados(arm4);
  A4.pagarFatura(cartao, cc, '2026-03-17', '2026-03-17');
  const recusa = mensagem(() => B4.pagarFatura(cartao, cc, '2026-03-17', '2026-03-17'));
  checar('a aba velha não paga a mesma fatura de novo',
    recusa === 'a fatura de 2026-03-17 já foi paga', recusa);
  const pagamentos = gravado(arm4).lancamentos.filter((l) => l.tipo === 'transferencia');
  checar('fica um pagamento só', pagamentos.length === 1, String(pagamentos.length));

  // A recusa não pode deixar o contador de profundidade preso: se deixasse,
  // a aba pararia de reler e de gravar até ser recarregada.
  B4.registrar(gasto(700));
  checar('depois de uma recusa a aba segue relendo e gravando',
    gravado(arm4).lancamentos.length === 3,
    String(gravado(arm4).lancamentos.length));

  // 5. reentrância: pagarFatura chama transferir e mesmo assim grava uma vez
  S.recarregar();
  S.registrar({ ...gasto(3000, '2026-04-05'), contaId: cartao });
  const A5 = criarDados(arm4);
  const gravacoes = contar(arm4, 'setItem');
  const leituras = contar(arm4, 'getItem');
  A5.pagarFatura(cartao, cc, '2026-04-17', '2026-04-17');
  checar('pagar a fatura grava uma vez só', gravacoes.vezes === 1, String(gravacoes.vezes));
  checar('pagar a fatura relê uma vez só', leituras.vezes === 1, String(leituras.vezes));

  // 6 e 7. releitura que não presta: fica o que está na memória
  const semReleitura = (rotulo, getItem) => {
    const a = armazenamentoFalso();
    criarDados(a).registrar(gasto(1000));
    const aba = criarDados(a);
    a.getItem = getItem;
    // O aviso no console é esperado; calado para a saída da bateria ficar limpa.
    const erro = console.error;
    console.error = () => {};
    try { aba.registrar(gasto(2000)); }
    finally { console.error = erro; }
    checar(rotulo + ': a memória é mantida',
      igual(valores(aba.estado().lancamentos), [1000, 2000]),
      JSON.stringify(valores(aba.estado().lancamentos)));
    checar(rotulo + ': não grava um acervo vazio por cima',
      igual(valores(gravado(a).lancamentos), [1000, 2000]),
      JSON.stringify(valores(gravado(a).lancamentos)));
  };
  semReleitura('releitura ilegível', () => 'xxx');
  semReleitura('releitura que lança', () => { throw new Error('bloqueado'); });
  // JSON válido que não é acervo: migrar() devolveria o vazio.
  semReleitura('releitura sem lançamentos', () => '{}');
  semReleitura('chave que sumiu', () => null);
  semReleitura('chave vazia', () => '');

  /* "Sumiu" é ter estado lá. A abertura já está coberta acima; aqui, as outras
     duas maneiras de a aba saber disso: gravando ela mesma, ou relendo o que a
     outra gravou. */
  const chaveApagada = (rotulo, preparar) => {
    const a = armazenamentoFalso();
    const aba = criarDados(a);
    preparar(aba, a);
    a.removeItem(CHAVE);
    aba.registrar(gasto(2000));
    checar(rotulo + ' e depois sumiu: a memória é mantida e regravada',
      igual(valores(gravado(a).lancamentos), [1000, 2000]),
      JSON.stringify(valores(gravado(a).lancamentos)));
  };
  chaveApagada('chave gravada pela própria aba', (aba) => aba.registrar(gasto(1000)));
  chaveApagada('chave relida da outra aba', (aba, a) => {
    criarDados(a).registrar(gasto(1000));
    aba.recarregar();
  });

  // Instalação nova não tem o que manter: segue no vazio, sem estourar.
  const novata = criarDados(armazenamentoFalso()).recarregar();
  checar('aparelho novo: chave ausente continua sendo acervo vazio',
    !!novata && novata.lancamentos.length === 0 && novata.contas.length === 0,
    JSON.stringify(novata));

  // 8. gravação recusada: a operação seguinte não relê
  const arm8 = armazenamentoFalso();
  const aba8 = criarDados(arm8);
  const gravar = arm8.setItem;
  arm8.setItem = () => { arm8.setItem = gravar; throw new Error('cota cheia'); };
  aba8.registrar(gasto(1000));
  aba8.recarregar();
  checar('gravação recusada: recarregar não joga fora o lançamento preso',
    igual(valores(aba8.estado().lancamentos), [1000]),
    JSON.stringify(valores(aba8.estado().lancamentos)));
  aba8.registrar(gasto(2000));
  checar('gravação recusada: o lançamento preso continua na memória',
    igual(valores(aba8.estado().lancamentos), [1000, 2000]),
    JSON.stringify(valores(aba8.estado().lancamentos)));
  checar('gravação recusada: a seguinte grava os dois',
    !!arm8._bruto()[CHAVE]
    && igual(valores(gravado(arm8).lancamentos), [1000, 2000]), arm8._bruto()[CHAVE]);
  criarDados(arm8).registrar(gasto(3000));
  aba8.registrar(gasto(4000));
  checar('gravação que volta a dar certo religa a releitura',
    gravado(arm8).lancamentos.length === 4, String(gravado(arm8).lancamentos.length));

  // recarregar(): é o que o ouvinte de storage vai chamar
  const arm9 = armazenamentoFalso();
  const A9 = criarDados(arm9); const B9 = criarDados(arm9);
  B9.registrar(gasto(1000));
  const gravacoes9 = contar(arm9, 'setItem');
  const novo = A9.recarregar();
  checar('recarregar devolve o que a outra aba gravou',
    !!novo && novo === A9.estado() && novo.lancamentos.length === 1,
    JSON.stringify(novo));
  checar('recarregar não grava nada', gravacoes9.vezes === 0, String(gravacoes9.vezes));

  // Conta fixa atrasada: o registrar de dentro do laço não pode reler, senão a
  // marca de competência vai parar num objeto que já foi descartado.
  const arm10 = armazenamentoFalso();
  const A10 = criarDados(arm10);
  A10.criarRecorrencia({ valorCentavos: 900, diaDoMes: 5, inicioEm: '2026-01-01' });
  A10.materializarRecorrencias('2026-03-20');
  checar('fixa atrasada lança os três meses',
    gravado(arm10).lancamentos.length === 3, String(gravado(arm10).lancamentos.length));
  checar('fixa atrasada: a marca anda',
    gravado(arm10).recorrencias[0].ultimaCompetencia === '2026-03',
    String(gravado(arm10).recorrencias[0].ultimaCompetencia));
  // Roda em toda abertura do app: sem pendência, não pode gravar.
  const gravacoes10 = contar(arm10, 'setItem');
  criarDados(arm10).materializarRecorrencias('2026-03-20');
  checar('fixa sem pendência não grava', gravacoes10.vezes === 0,
    String(gravacoes10.vezes));

  // Daqui para baixo, o resto do acervo. A aba que abre primeiro é a velha.
  const duas = (preparar) => {
    const a = armazenamentoFalso();
    const feito = preparar ? preparar(criarDados(a)) : undefined;
    return { a, velha: criarDados(a), outra: criarDados(a), feito };
  };
  const conta = (nome) => ({ nome, tipo: 'corrente' });
  const fixa = (descricao) => ({ descricao, valorCentavos: 900, diaDoMes: 5,
    inicioEm: '2026-01-01' });
  const nomes = (lista, campo) => lista.map((x) => x[campo]);

  const d1 = duas();
  d1.outra.criarConta(conta('Nubank'));
  d1.velha.criarConta(conta('Inter'));
  checar('conta criada na outra aba sobrevive',
    igual(nomes(gravado(d1.a).contas, 'nome'), ['Nubank', 'Inter']),
    JSON.stringify(nomes(gravado(d1.a).contas, 'nome')));

  const d2 = duas();
  d2.outra.criarRecorrencia(fixa('aluguel'));
  d2.velha.criarRecorrencia(fixa('internet'));
  checar('conta fixa criada na outra aba sobrevive',
    igual(nomes(gravado(d2.a).recorrencias, 'descricao'), ['aluguel', 'internet']),
    JSON.stringify(nomes(gravado(d2.a).recorrencias, 'descricao')));

  // Orçamento não tem id: a chave é a categoria.
  const d3 = duas();
  d3.outra.definirOrcamento('mercado', 1000);
  d3.velha.definirOrcamento('lazer', 2000);
  checar('orçamento definido na outra aba sobrevive',
    igual(nomes(gravado(d3.a).orcamentos, 'categoria'), ['mercado', 'lazer']),
    JSON.stringify(gravado(d3.a).orcamentos));

  const d4 = duas((D) => D.registrar(gasto(1000)));
  d4.outra.limpar();
  d4.velha.registrar(gasto(2000));
  checar('Apagar tudo ganha da aba velha',
    igual(valores(gravado(d4.a).lancamentos), [2000]),
    JSON.stringify(valores(gravado(d4.a).lancamentos)));

  const backup = { versao: 3, contas: [], orcamentos: [], recorrencias: [],
    lancamentos: [{ id: 50, tipo: 'gasto', valorCentavos: 7000,
      categoria: 'mercado', descricao: 'do backup', data: '2026-11-01' }] };
  const importar = (aba) => aba.substituir(JSON.parse(JSON.stringify(backup)));

  const d5 = duas((D) => D.registrar(gasto(1000)));
  importar(d5.outra);
  d5.velha.registrar(gasto(2000));
  checar('Importar backup ganha da aba velha',
    igual(valores(gravado(d5.a).lancamentos), [7000, 2000]),
    JSON.stringify(valores(gravado(d5.a).lancamentos)));

  const d6 = duas((D) => D.registrar(gasto(1000))[0]);
  importar(d6.outra);
  const sumiu = mensagem(() => d6.velha.editar(d6.feito, { valorCentavos: 9999 }));
  checar('editar lançamento que a outra aba fez sumir falha limpo',
    sumiu === `lançamento ${d6.feito} não existe`
    && igual(valores(gravado(d6.a).lancamentos), [7000]),
    sumiu + ' ' + JSON.stringify(valores(gravado(d6.a).lancamentos)));

  /* Quem só apaga, arquiva ou pausa também escreve o acervo inteiro. Cada um,
     chamado na aba velha, tem de preservar o que a outra gravou. */
  const preservaOutra = (nome, preparar, operar, surtiu) => {
    const d = duas(preparar);
    d.outra.registrar(gasto(4321));
    operar(d.velha, d.feito);
    const g = gravado(d.a);
    const v = valores(g.lancamentos);
    checar(nome + ' na aba velha não apaga o da outra', v.includes(4321),
      JSON.stringify(v));
    // Procurar o alvo antes da releitura mexeria num objeto descartado.
    checar(nome + ' na aba velha surte efeito', surtiu(g, d.feito),
      JSON.stringify(g));
  };
  const porId = (lista, id) => lista.find((x) => x.id === id);
  preservaOutra('arquivarConta', (D) => D.criarConta(conta('Nubank')),
    (D, id) => D.arquivarConta(id),
    (g, id) => porId(g.contas, id).arquivada === true);
  preservaOutra('apagarId', (D) => D.registrar(gasto(1000))[0],
    (D, id) => D.apagarId(id),
    (g, id) => !porId(g.lancamentos, id));
  preservaOutra('apagarGrupo', (D) => {
    D.registrar({ ...gasto(1000), parcelas: 2 });
    return D.estado().lancamentos[0].parcelaGrupo;
  }, (D, g) => D.apagarGrupo(g),
  (g, grupoId) => g.lancamentos.every((l) => l.parcelaGrupo !== grupoId));
  preservaOutra('pausarRecorrencia', (D) => D.criarRecorrencia(fixa('aluguel')),
    (D, id) => D.pausarRecorrencia(id),
    (g, id) => porId(g.recorrencias, id).ativa === false);
  preservaOutra('removerRecorrencia', (D) => D.criarRecorrencia(fixa('aluguel')),
    (D, id) => D.removerRecorrencia(id),
    (g, id) => !porId(g.recorrencias, id));
  preservaOutra('removerOrcamento', (D) => D.definirOrcamento('mercado', 1000),
    (D) => D.removerOrcamento('mercado'),
    (g) => g.orcamentos.every((o) => o.categoria !== 'mercado'));

  /* recarregar() é público (o ouvinte de `storage` o chama): no meio de uma
     transação ele não pode trocar o acervo debaixo de quem está gravando. O
     valueOf é o jeito de entrar com código no meio de uma. */
  const d8 = duas();
  let trocou = null;
  d8.velha.definirOrcamento('mercado', { valueOf: () => {
    const antes = d8.velha.estado();
    d8.outra.registrar(gasto(4321));
    trocou = d8.velha.recarregar() !== antes;
    return 1000;
  } });
  checar('recarregar no meio de uma transação não troca o acervo',
    trocou === false, String(trocou));

  // apagarUltimo tira o último que EXISTE, não o último que a aba viu.
  const d7 = duas((D) => D.registrar(gasto(1000)));
  d7.outra.registrar(gasto(4321));
  d7.velha.apagarUltimo();
  checar('apagarUltimo na aba velha tira o lançado na outra',
    igual(valores(gravado(d7.a).lancamentos), [1000]),
    JSON.stringify(valores(gravado(d7.a).lancamentos)));

  // Sem o que mudar, não grava: gravação à toa acordaria a outra aba.
  const vazia = armazenamentoFalso();
  const V = criarDados(vazia);
  const gravacoesV = contar(vazia, 'setItem');
  V.arquivarConta(99); V.apagarId(99); V.apagarUltimo(); V.apagarGrupo('nada');
  V.pausarRecorrencia(99); V.removerRecorrencia(99); V.removerOrcamento('nada');
  checar('operação sem o que mudar não grava', gravacoesV.vezes === 0,
    String(gravacoesV.vezes));
}

// ---------------------------------------------------------------------------

function main() {
  console.log('='.repeat(60));
  console.log('  finance-bot · camada de dados do PWA');
  console.log('='.repeat(60));

  testarMigracao();
  testarMigracaoV3();
  testarSaneamentoDoAcervo();
  testarContas();
  testarCartaoEParcelas();
  testarSaldoETransferencia();
  testarFatura();
  testarQuitacaoPorValor();
  testarApagar();
  testarOrcamento();
  testarCategoriasMaisUsadas();
  testarPersistencia();
  testarRecorrenciasCrud();
  testarMaterializar();
  testarEditar();
  testarEditarGuardas();
  testarEditarFaturaPaga();
  testarDuasAbas();

  console.log('\n' + '='.repeat(60));
  if (falhas.length) {
    console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
    process.exit(1);
  }
  console.log(`  Tudo passou. (${passou} checagens)`);
}

main();
