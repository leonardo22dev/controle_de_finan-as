/* Fluxo ponta a ponta do PWA: a frase digitada vira lançamento.
 *
 *     node tests/test_pwa_fluxo.js
 *
 * Carrega o app.js DE VERDADE (com um DOM mínimo de mentira) e chama o mesmo
 * `processar()` que o botão de enviar chama. É o caminho que o dedo do usuário
 * percorre — testar só as camadas de baixo deixaria passar erro de amarração.
 */

const fs = require('fs');
const path = require('path');
const { criarDomFalso, montarArvore } = require('./dom-falso');

const PWA = path.join(__dirname, '..', 'pwa');

function armazenamentoFalso() {
  const mapa = new Map();
  return {
    getItem: (k) => (mapa.has(k) ? mapa.get(k) : null),
    setItem: (k, v) => mapa.set(k, String(v)),
    removeItem: (k) => mapa.delete(k),
  };
}

function carregarApp() {
  const fonte = ['regras.js', 'dados.js', 'parser.js']
    .map((a) => fs.readFileSync(path.join(PWA, a), 'utf8'))
    .join('\n;\n')
    // No navegador `window.Parser = …` cria uma global, então o app.js usa
    // `Parser` solto. Aqui o window é um objeto comum, então declaramos.
    + '\n;const Parser = window.Parser;\n'
    + fs.readFileSync(path.join(PWA, 'app.js'), 'utf8')
    + '\n;return { processar, registrar, verSaldo, verFaturas, verOrcamento, D,'
    + ' abrirFolha, fecharFolha, moverMes, ehMesCorrente, renderizar, iso, isoHoje };';

  const dom = criarDomFalso();

  /* Monta o index.html DE VERDADE na árvore, e só então dispara o
     DOMContentLoaded. Sem isso os ouvintes do app nunca seriam registrados e
     os testes de toque passariam sem exercitar nada. Com isso, o que está
     sendo testado é a amarração real entre o HTML publicado e o JS. */
  const html = fs.readFileSync(path.join(PWA, 'index.html'), 'utf8');
  const corpo = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  montarArvore(corpo, dom.raiz);

  const ouvintesJanela = {};
  const janela = {
    localStorage: armazenamentoFalso(),
    addEventListener: (tipo, fn) => {
      (ouvintesJanela[tipo] = ouvintesJanela[tipo] || []).push(fn);
    },
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent: 'node', standalone: false },
  };

  // eslint-disable-next-line no-new-func
  const api = new Function('window', 'document', 'navigator', 'alert', 'confirm',
    'localStorage', 'setTimeout', fonte)(
    janela, dom.document, janela.navigator, () => {}, () => true,
    janela.localStorage, () => {},
  );

  // Dispara o DOMContentLoaded, que é onde o app registra tudo.
  dom.raiz.dispatchEvent('DOMContentLoaded');

  return { ...api, dom, janela };
}

let passou = 0;
const falhas = [];
const grupo = (n) => console.log('\n[' + n + ']');

function checar(nome, ok, detalhe) {
  if (ok) { passou++; console.log('  ok   ' + nome); }
  else { falhas.push(nome); console.log('  FALHA ' + nome + ' ' + (detalhe === undefined ? '' : detalhe)); }
}

/* Texto sem marcação, para procurar o que o usuário de fato leria. */
const limpo = (html) => String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------

function testarAmarracaoViva() {
  grupo('a amarracao do DOM esta viva');
  const a = carregarApp();

  // Se estes falharem, todo teste de toque abaixo passaria sem exercitar nada:
  // significaria que o DOMContentLoaded nao registrou os ouvintes do app.
  checar('index.html entrou na arvore', a.dom.porId('folha') !== null);
  checar('folha comeca escondida', a.dom.porId('folha').hidden === true);

  a.dom.clicar('fab');
  checar('clicar no + abre a folha', a.dom.porId('folha').hidden === false);

  a.dom.clicar('veu');
  checar('clicar no veu fecha a folha', a.dom.porId('folha').hidden === true);

  a.dom.clicar('nav-transacoes');
  checar('clicar em Transacoes troca de tela',
    a.dom.porId('tela-inicio').hidden === true);
  a.dom.clicar('nav-inicio');
  checar('clicar em Inicio volta', a.dom.porId('tela-inicio').hidden === false);

  // O menu e onde ficam contas e orcamentos.
  a.dom.clicar('menu-btn');
  checar('menu abre', a.dom.porId('menu').hidden === false);
  a.dom.clicar('nova-conta');
  checar('Nova conta abre a folha de formulario',
    a.dom.porId('folha-form').hidden === false);
  checar('formulario de conta foi montado',
    a.dom.porId('conta-nome') !== null);
}


function testarGrade() {
  grupo('grade de categorias');
  const a = carregarApp();
  a.abrirFolha();

  checar('grade foi montada', a.dom.porId('grade-categorias').filhos.length === 11,
    String(a.dom.porId('grade-categorias').filhos.length));
  checar('comeca no passo da grade', a.dom.porId('passo-grade').hidden === false);
  checar('passo do valor escondido', a.dom.porId('passo-valor').hidden === true);

  // Sem historico, a ordem e a fixa: mercado primeiro.
  checar('primeiro tile e mercado sem historico',
    a.dom.porId('grade-categorias').filhos[0].id === 'tile-mercado',
    a.dom.porId('grade-categorias').filhos[0].id);
  checar('todas as 11 categorias tem tile',
    a.D.ORDEM_PADRAO.every((c) => a.dom.porId('tile-' + c) !== null));

  a.dom.clicar('tile-mercado');
  checar('tocar na categoria troca de passo',
    a.dom.porId('passo-valor').hidden === false
    && a.dom.porId('passo-grade').hidden === true);

  // Fechar a folha volta para a grade, senao a proxima abertura cai no valor.
  a.fecharFolha();
  a.abrirFolha();
  checar('reabrir comeca na grade', a.dom.porId('passo-grade').hidden === false);

  // A ordem segue o uso: tres de lazer poem lazer na frente na proxima abertura.
  const b = carregarApp();
  const cc = b.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  for (let i = 0; i < 3; i++) {
    b.D.registrar({ tipo: 'gasto', valorCentavos: 1000, categoria: 'lazer',
      descricao: 'x', data: b.isoHoje(), contaId: cc });
  }
  b.abrirFolha();
  checar('uso reordena a grade na abertura',
    b.dom.porId('grade-categorias').filhos[0].id === 'tile-lazer',
    b.dom.porId('grade-categorias').filhos[0].id);
}


function testarGastoSimples() {
  grupo('digitar um gasto');
  const { processar, D } = carregarApp();

  const r = limpo(processar('gastei 45,90 no mercado').join(' '));
  checar('confirma o valor', r.includes('R$ 45,90'), r);
  checar('confirma a categoria', r.includes('Mercado'), r);
  checar('gravou no armazenamento',
    D.estado().lancamentos.length === 1, String(D.estado().lancamentos.length));
  checar('gravou em centavos inteiros',
    D.estado().lancamentos[0].valorCentavos === 4590,
    String(D.estado().lancamentos[0].valorCentavos));
}

function testarCartaoSemConta() {
  grupo('cartão sem conta cadastrada');
  const { processar, D } = carregarApp();

  // Quem nunca criou conta e escreve "no cartão" precisa ser avisado — em
  // silêncio, a pessoa acharia que lançou no cartão.
  const r = limpo(processar('gastei 200 no cartao').join(' '));
  checar('registra mesmo assim', D.estado().lancamentos.length === 1);
  checar('avisa que não há conta', /nenhuma conta cadastrada/i.test(r), r);
  checar('lançamento fica sem conta',
    D.estado().lancamentos[0].contaId === null);
}

function testarParcelamentoNoCartao() {
  grupo('parcelar no cartão');
  const { processar, D } = carregarApp();
  const cartao = D.criarConta({
    nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17,
  });

  const r = limpo(processar('comprei geladeira 2400 em 12x no cartao').join(' '));

  checar('criou 12 parcelas', D.estado().lancamentos.length === 12,
    String(D.estado().lancamentos.length));
  checar('todas no cartão',
    D.estado().lancamentos.every((l) => l.contaId === cartao));
  checar('resposta diz 12x', r.includes('12x'), r);
  checar('resposta mostra o valor da parcela', r.includes('R$ 200,00'), r);
  checar('resposta cita a conta', r.includes('Visa'), r);
  checar('categoria certa (eletrodoméstico é compras)',
    D.estado().lancamentos[0].categoria === 'compras',
    D.estado().lancamentos[0].categoria);
  checar('descrição limpa', D.estado().lancamentos[0].descricao === 'geladeira',
    JSON.stringify(D.estado().lancamentos[0].descricao));

  const faturas = D.estado().lancamentos.map((l) => l.faturaEm);
  checar('12 faturas distintas', new Set(faturas).size === 12,
    String(new Set(faturas).size));
  checar('soma das parcelas bate com o total',
    D.estado().lancamentos.reduce((s, l) => s + l.valorCentavos, 0) === 240000);
  checar('nenhuma parcela sem fatura', faturas.every((f) => f !== null));

  // O mês da compra conta só a primeira parcela.
  const hoje = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const ini = `${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-01`;
  const fim = `${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-31`;
  checar('mês atual conta uma parcela só', D.total('gasto', ini, fim) === 20000,
    String(D.total('gasto', ini, fim)));
}

function testarConsultas() {
  grupo('perguntar saldo, fatura e orçamento');
  const { processar, D } = carregarApp();
  const cc = D.criarConta({
    nome: 'Nubank', tipo: 'corrente', saldoInicialCentavos: 250000,
  });
  D.criarConta({ nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17 });

  processar('comprei tenis 300 no cartao');

  let r = limpo(processar('qual meu saldo?').join(' '));
  checar('saldo lista a conta', r.includes('Nubank'), r);
  checar('saldo mostra o valor', r.includes('R$ 2.500,00'), r);
  checar('saldo mostra a dívida do cartão', r.includes('R$ 300,00'), r);
  checar('saldo separa o disponível', /Dispon[ií]vel/i.test(r), r);

  r = limpo(processar('como esta minha fatura?').join(' '));
  checar('fatura mostra o cartão', r.includes('Visa'), r);
  checar('fatura mostra o total', r.includes('R$ 300,00'), r);
  checar('fatura mostra o vencimento', /vence \d+ de \w+/i.test(r), r);

  r = limpo(processar('como esta meu orcamento?').join(' '));
  checar('sem orçamento o app explica', /n[ãa]o definiu nenhum/i.test(r), r);

  D.definirOrcamento('mercado', 10000);
  r = limpo(processar('como esta meu orcamento?').join(' '));
  checar('com orçamento mostra a categoria', r.includes('Mercado'), r);
}

function testarAlertaOrcamento() {
  grupo('aviso de orçamento na confirmação');
  const { processar, D } = carregarApp();
  D.definirOrcamento('mercado', 10000);   // R$ 100

  let r = limpo(processar('gastei 50 no mercado').join(' '));
  checar('50% não avisa', !/or[çc]amento/i.test(r), r);

  r = limpo(processar('gastei 35 no mercado').join(' '));
  checar('85% avisa', /or[çc]amento/i.test(r), r);
  checar('avisa quanto resta', r.includes('R$ 15,00'), r);

  r = limpo(processar('gastei 40 no mercado').join(' '));
  checar('estouro avisa', /estourou/i.test(r), r);
}

function testarApagarParcelamento() {
  grupo('apagar o último quando é parcelamento');
  const { processar, D } = carregarApp();
  D.criarConta({ nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17 });

  processar('comprei sofa 1200 em 6x no cartao');
  checar('seis parcelas criadas', D.estado().lancamentos.length === 6,
    String(D.estado().lancamentos.length));

  const r = limpo(processar('apaga o ultimo').join(' '));
  checar('apaga o parcelamento inteiro', D.estado().lancamentos.length === 0,
    String(D.estado().lancamentos.length));
  checar('resposta explica que foram 6', r.includes('6 parcelas'), r);
}

function testarNaoRegrediu() {
  grupo('o que já funcionava continua');
  const { processar, D } = carregarApp();

  processar('gastei 30 no almoco e 15 no uber');
  checar('dois lançamentos numa frase', D.estado().lancamentos.length === 2,
    String(D.estado().lancamentos.length));

  processar('recebi 3000 de salario');
  checar('receita entra', D.estado().lancamentos.some((l) => l.tipo === 'receita'));

  const r = limpo(processar('quanto gastei esse mes?').join(' '));
  checar('consulta responde com total', /R\$ 45,00/.test(r), r);

  const ajuda = limpo(processar('oi').join(' '));
  checar('saudação responde ajuda', /Oi!/.test(ajuda), ajuda);

  const nada = limpo(processar('blablabla').join(' '));
  checar('frase sem valor não vira lançamento',
    D.estado().lancamentos.length === 3, String(D.estado().lancamentos.length));
  checar('frase sem valor explica', /Escreva como/.test(nada), nada);
}

// ---------------------------------------------------------------------------

function main() {
  console.log('='.repeat(60));
  console.log('  finance-bot · fluxo do PWA (app.js real)');
  console.log('='.repeat(60));

  testarAmarracaoViva();
  testarGrade();
  testarGastoSimples();
  testarCartaoSemConta();
  testarParcelamentoNoCartao();
  testarConsultas();
  testarAlertaOrcamento();
  testarApagarParcelamento();
  testarNaoRegrediu();

  console.log('\n' + '='.repeat(60));
  if (falhas.length) {
    console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
    process.exit(1);
  }
  console.log(`  Tudo passou. (${passou} checagens)`);
}

main();
