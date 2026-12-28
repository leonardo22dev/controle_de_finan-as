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
const { criarDomFalso } = require('./dom-falso');

const PWA = path.join(__dirname, '..', 'pwa');

function armazenamentoFalso() {
  const mapa = new Map();
  return {
    getItem: (k) => (mapa.has(k) ? mapa.get(k) : null),
    setItem: (k, v) => mapa.set(k, String(v)),
    removeItem: (k) => mapa.delete(k),
  };
}

/* Relógio parado em 'AAAA-MM-DD'. A pergunta retroativa depende de o dia já ter
   chegado: com o relógio de verdade o teste mudaria de resultado conforme o
   dia em que roda. */
function relogio(hoje) {
  const [a, m, d] = hoje.split('-').map(Number);
  return class extends Date {
    constructor(...args) {
      if (args.length) super(...args); else super(a, m - 1, d, 12);
    }
  };
}

/* `armazenamento` repetido entre duas cargas é o mesmo aparelho reabrindo o
   app. `confirmar` recebe o texto do confirm() e devolve a resposta.
   `storage` é o navigator.storage de mentira; omitido, a API não existe —
   como num Safari antigo. `instalado` é o app aberto pela tela de início.
   `temporizador` troca o setTimeout, que por padrão é mudo. */
function carregarApp({ hoje, confirmar = () => true,
  armazenamento = armazenamentoFalso(), storage, instalado = false,
  userAgent = 'node', temporizador = () => {} } = {}) {
  const fonte = ['regras.js', 'dados.js', 'parser.js', 'icones.js']
    .map((a) => fs.readFileSync(path.join(PWA, a), 'utf8'))
    .join('\n;\n')
    // No navegador `window.Parser = …` cria uma global, então o app.js usa
    // `Parser` solto. Aqui o window é um objeto comum, então declaramos.
    + '\n;const Parser = window.Parser;\nconst Icones = window.Icones;\n'
    + 'const Regras = window.Regras;\n'
    + fs.readFileSync(path.join(PWA, 'app.js'), 'utf8')
    + '\n;return { processar, registrar, verSaldo, verFaturas, verOrcamento, D,'
    + ' abrirFolha, fecharFolha, moverMes, ehMesCorrente, renderizar, iso, isoHoje,'
    + ' centavosComDigito, centavosSemDigito, contaLembrada, lembrarConta,'
    + ' lancarRapido, diaCompleto, pedirPersistencia, saudeDoArmazenamento,'
    + ' temLancamentos, Icones };';

  const dom = criarDomFalso();
  /* O que o app mostrou em alert(). O caminho da importação avisa por aí, e
     "Arquivo inválido" com o acervo já gravado é o defeito que mais importa
     flagrar aqui. */
  const avisos = [];

  /* FileReader de mentira: o de verdade é assíncrono, mas aqui a leitura
     resolve na hora para o teste poder afirmar logo depois do clique. O
     arquivo é `{ texto }`, só o que importar() usa. */
  class LeitorFalso {
    readAsText(arquivo) {
      this.result = arquivo.texto;
      if (this.onload) this.onload({ target: this });
    }
  }

  /* Monta o index.html DE VERDADE na árvore, e só então dispara o
     DOMContentLoaded. Sem isso os ouvintes do app nunca seriam registrados e
     os testes de toque passariam sem exercitar nada. Com isso, o que está
     sendo testado é a amarração real entre o HTML publicado e o JS. */
  const html = fs.readFileSync(path.join(PWA, 'index.html'), 'utf8');
  const corpo = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>'));
  dom.montarArvore(corpo, dom.raiz);

  const ouvintesJanela = {};
  const janela = {
    localStorage: armazenamento,
    addEventListener: (tipo, fn) => {
      (ouvintesJanela[tipo] = ouvintesJanela[tipo] || []).push(fn);
    },
    matchMedia: () => ({ matches: false }),
    navigator: { userAgent, standalone: instalado },
  };
  // Antes da carga, para o espião pegar o que a carga chamar.
  if (storage) janela.navigator.storage = storage;

  // eslint-disable-next-line no-new-func
  const api = new Function('window', 'document', 'navigator', 'alert', 'confirm',
    'localStorage', 'setTimeout', 'Date', 'FileReader', fonte)(
    janela, dom.document, janela.navigator, (m) => avisos.push(String(m)), confirmar,
    janela.localStorage, temporizador, hoje ? relogio(hoje) : Date, LeitorFalso,
  );

  // Dispara o DOMContentLoaded, que é onde o app registra tudo.
  dom.raiz.dispatchEvent('DOMContentLoaded');

  /* O evento que o navegador manda quando o app pode ser instalado. */
  const disparar = (tipo, evento) => (ouvintesJanela[tipo] || []).forEach((fn) => fn(evento));

  return { ...api, dom, janela, avisos, disparar };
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


function testarEntradaDeValor() {
  grupo('entrada de valor por digito');
  const { centavosComDigito: mais, centavosSemDigito: menos } = carregarApp();

  // Da direita para a esquerda, como maquininha: 4,5,9,0 -> R$ 45,90
  let v = 0;
  for (const d of [4, 5, 9, 0]) v = mais(v, d);
  checar('acumula em centavos', v === 4590, String(v));
  checar('primeiro digito vira centavo', mais(0, 5) === 5, String(mais(0, 5)));
  checar('zero a esquerda nao cresce', mais(0, 0) === 0, String(mais(0, 0)));
  checar('apagar remove o ultimo digito', menos(4590) === 459, String(menos(4590)));
  checar('apagar no zero continua zero', menos(0) === 0, String(menos(0)));

  // Foco de revisao 2: digito demais nao pode estourar a formatacao.
  let grande = 0;
  for (let i = 0; i < 15; i++) grande = mais(grande, 9);
  checar('para no teto em vez de estourar', grande <= 99999999999, String(grande));
  checar('continua inteiro', Number.isInteger(grande), String(grande));
  checar('teto ainda formata', brlDeTeste(grande).startsWith('R$ '), brlDeTeste(grande));
}

function brlDeTeste(centavos) {
  const milhar = String(Math.floor(centavos / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `R$ ${milhar},${String(centavos % 100).padStart(2, '0')}`;
}


function testarTeclado() {
  grupo('teclado do valor');
  const a = carregarApp();
  a.abrirFolha();
  a.dom.clicar('tile-mercado');

  checar('visor existe', a.dom.porId('valor-visor') !== null);
  checar('visor comeca zerado',
    a.dom.porId('valor-visor').textContent.includes('0,00'),
    a.dom.porId('valor-visor').textContent);
  checar('Lancar nasce travado', a.dom.porId('btn-lancar').disabled === true);
  checar('cabecalho mostra a categoria',
    a.dom.porId('passo-valor').innerHTML.includes('Mercado'));

  for (const t of ['4', '5']) a.dom.clicar('tecla-' + t);
  checar('visor acumula',
    a.dom.porId('valor-visor').textContent.includes('0,45'),
    a.dom.porId('valor-visor').textContent);
  checar('Lancar destrava com valor',
    a.dom.porId('btn-lancar').disabled === false);

  a.dom.clicar('tecla-apagar');
  checar('apagar volta um digito',
    a.dom.porId('valor-visor').textContent.includes('0,04'),
    a.dom.porId('valor-visor').textContent);

  a.dom.clicar('tecla-C');
  checar('C zera', a.dom.porId('valor-visor').textContent.includes('0,00'),
    a.dom.porId('valor-visor').textContent);
  checar('C trava o Lancar de novo',
    a.dom.porId('btn-lancar').disabled === true);

  // Foco de revisao 3: o valor nao vaza entre categorias.
  for (const t of ['9', '9', '9']) a.dom.clicar('tecla-' + t);
  checar('valor digitado antes de voltar',
    a.dom.porId('valor-visor').textContent.includes('9,99'),
    a.dom.porId('valor-visor').textContent);
  a.dom.clicar('btn-voltar');
  checar('voltar mostra a grade de novo',
    a.dom.porId('passo-grade').hidden === false);
  a.dom.clicar('tile-lazer');
  checar('categoria nova comeca do zero',
    a.dom.porId('valor-visor').textContent.includes('0,00'),
    a.dom.porId('valor-visor').textContent);
  checar('e com o Lancar travado',
    a.dom.porId('btn-lancar').disabled === true);
}


function testarContaLembrada() {
  grupo('conta lembrada');
  const a = carregarApp();

  checar('sem nada lembrado devolve null', a.contaLembrada() === null,
    String(a.contaLembrada()));

  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  a.lembrarConta(cc);
  checar('lembra a conta escolhida', a.contaLembrada() === cc,
    String(a.contaLembrada()));

  // Foco de revisao 4: conta arquivada nao pode continuar sendo a lembrada.
  a.D.arquivarConta(cc);
  checar('conta arquivada deixa de ser lembrada', a.contaLembrada() === null,
    String(a.contaLembrada()));

  // Conta apagada do armazenamento tambem nao.
  const b = carregarApp();
  b.lembrarConta(99999);
  checar('conta inexistente nao e lembrada', b.contaLembrada() === null,
    String(b.contaLembrada()));
}


function testarFileiraDeContas() {
  grupo('fileira de contas no passo do valor');

  // Sem conta cadastrada a fileira nao aparece — a maioria comeca assim.
  const vazio = carregarApp();
  vazio.abrirFolha();
  vazio.dom.clicar('tile-mercado');
  checar('fileira some quando nao ha conta',
    vazio.dom.porId('fileira-contas') === null);

  const a = carregarApp();
  const n1 = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  const n2 = a.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  a.abrirFolha();
  a.dom.clicar('tile-mercado');

  checar('fileira aparece com conta', a.dom.porId('fileira-contas') !== null);
  checar('um chip por conta',
    a.dom.porId('fileira-contas').filhos.length === 2,
    String(a.dom.porId('fileira-contas').filhos.length));
  // O padrao e a primeira conta que NAO e cartao: pre-selecionar o cartao
  // jogaria gasto na fatura de quem so tocou na categoria.
  checar('a conta comum vem marcada por padrao',
    a.dom.porId('chip-conta-' + n1).classList.contains('ativo'));
  checar('o cartao nao vem marcado',
    !a.dom.porId('chip-conta-' + n2).classList.contains('ativo'));

  // So de cartao cadastrado, ai sim ele e o padrao — nao ha alternativa.
  const soCartao = carregarApp();
  const unico = soCartao.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  soCartao.abrirFolha();
  soCartao.dom.clicar('tile-mercado');
  checar('so com cartao, ele e o padrao',
    soCartao.dom.porId('chip-conta-' + unico).classList.contains('ativo'));

  // Tocar troca a marcacao, sem sair do passo.
  a.dom.clicar('chip-conta-' + n2);
  checar('tocar marca a conta tocada',
    a.dom.porId('chip-conta-' + n2).classList.contains('ativo'));
  checar('e desmarca a anterior',
    !a.dom.porId('chip-conta-' + n1).classList.contains('ativo'));
  checar('continua no passo do valor',
    a.dom.porId('passo-valor').hidden === false);

  // A escolha vira a lembrada e volta marcada na proxima abertura.
  a.lembrarConta(n2);
  a.fecharFolha();
  a.abrirFolha();
  a.dom.clicar('tile-lazer');
  checar('a conta lembrada volta marcada',
    a.dom.porId('chip-conta-' + n2).classList.contains('ativo'));

  // Conta arquivada sai da fileira.
  a.D.arquivarConta(n2);
  a.fecharFolha();
  a.abrirFolha();
  a.dom.clicar('tile-lazer');
  checar('conta arquivada sai da fileira',
    a.dom.porId('chip-conta-' + n2) === null);
  checar('e a que sobrou fica marcada',
    a.dom.porId('chip-conta-' + n1).classList.contains('ativo'));
}


function testarLancarRapido() {
  grupo('lancar pela grade');
  const a = carregarApp();
  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente',
    saldoInicialCentavos: 100000 });

  const r = limpo(a.lancarRapido('mercado', 4590, cc));
  checar('grava um lancamento', a.D.estado().lancamentos.length === 1,
    String(a.D.estado().lancamentos.length));
  const l = a.D.estado().lancamentos[0];
  checar('grava em centavos', l.valorCentavos === 4590, String(l.valorCentavos));
  checar('categoria escolhida', l.categoria === 'mercado', l.categoria);
  checar('descricao e o nome da categoria', l.descricao === 'mercado', l.descricao);
  checar('data e hoje', l.data === a.isoHoje(), l.data);
  checar('vai para a conta escolhida', l.contaId === cc, String(l.contaId));
  checar('confirmacao mostra o valor', r.includes('R$ 45,90'), r);
  checar('confirmacao igual a da frase digitada', r.includes('Mercado'), r);
  checar('baixa o saldo da conta', a.D.saldoConta(cc) === 100000 - 4590,
    String(a.D.saldoConta(cc)));

  // Mesmo caminho do texto: o aviso de orcamento aparece aqui tambem.
  a.D.definirOrcamento('lazer', 10000);
  checar('avisa estouro de orcamento',
    /estourou/i.test(limpo(a.lancarRapido('lazer', 15000, cc))));

  // Sem conta cadastrada o lancamento nasce sem conta, e isso e valido.
  const b = carregarApp();
  b.lancarRapido('mercado', 1000, null);
  checar('sem conta continua valendo',
    b.D.estado().lancamentos[0].contaId === null);
}


function testarLancarPelaGradeNaTela() {
  grupo('lancar pela grade, pela tela');
  const a = carregarApp();
  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente',
    saldoInicialCentavos: 100000 });

  a.abrirFolha();
  a.dom.clicar('tile-mercado');
  for (const d of ['4', '5', '0', '0']) a.dom.clicar('tecla-' + d);
  a.dom.clicar('btn-lancar');

  checar('gravou pela tela', a.D.estado().lancamentos.length === 1,
    String(a.D.estado().lancamentos.length));
  checar('gravou o valor digitado',
    a.D.estado().lancamentos[0].valorCentavos === 4500,
    String(a.D.estado().lancamentos[0].valorCentavos));
  checar('voltou para a grade', a.dom.porId('passo-grade').hidden === false);
  const bolhas = a.dom.porId('folha-resposta').filhos;
  checar('mostrou a confirmacao na folha',
    bolhas.length === 1 && bolhas[0].innerHTML.includes('45,00'),
    bolhas.length ? bolhas[0].innerHTML.slice(0, 120) : 'nenhuma bolha');
  checar('lembrou a conta usada', a.contaLembrada() === cc,
    String(a.contaLembrada()));

  // Foco de revisao 1: toque repetido nao duplica.
  const t = carregarApp();
  t.abrirFolha();
  t.dom.clicar('tile-mercado');
  for (const d of ['4', '5', '0', '0']) t.dom.clicar('tecla-' + d);
  t.dom.clicar('btn-lancar');
  t.dom.clicar('btn-lancar');       // segundo toque, logo em seguida
  checar('toque repetido nao duplica', t.D.estado().lancamentos.length === 1,
    String(t.D.estado().lancamentos.length));

  // Foco de revisao 5: a confirmacao nao pode sumir porque a pessoa estava
  // olhando outro mes.
  const m = carregarApp();
  m.moverMes(-1);
  checar('estava olhando outro mes', m.ehMesCorrente() === false);
  m.abrirFolha();
  m.dom.clicar('tile-mercado');
  m.dom.clicar('tecla-5');
  m.dom.clicar('btn-lancar');
  checar('volta ao mes corrente depois de lancar', m.ehMesCorrente() === true);

  // Lancar travado nao grava.
  const z = carregarApp();
  z.abrirFolha();
  z.dom.clicar('tile-mercado');
  z.dom.clicar('btn-lancar');       // valor zero, botao travado
  checar('botao travado nao grava', z.D.estado().lancamentos.length === 0,
    String(z.D.estado().lancamentos.length));
}


function testarAchadosDaRevisao() {
  grupo('achados da revisao final');

  /* 1. Id de conta e RECICLADO depois de "Apagar tudo" (proximoId e max+1).
     A conta lembrada validava so existencia e "arquivada", nao identidade —
     entao o id 1 lembrado voltava apontando para outra conta, e se essa outra
     fosse o cartao, o gasto entrava na fatura sem ninguem pedir. */
  const a = carregarApp();
  const n1 = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  a.lembrarConta(n1);
  checar('lembrou a conta', a.contaLembrada() === n1, String(a.contaLembrada()));

  a.D.limpar();                                   // menu -> Apagar tudo
  const visa = a.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  const itau = a.D.criarConta({ nome: 'Itau', tipo: 'corrente' });
  checar('o id foi mesmo reciclado', visa === n1, `${visa} vs ${n1}`);
  checar('conta reciclada nao continua sendo a lembrada',
    a.contaLembrada() === null, String(a.contaLembrada()));

  a.abrirFolha();
  a.dom.clicar('tile-mercado');
  checar('o cartao nao vem marcado depois de apagar tudo',
    !a.dom.porId('chip-conta-' + visa).classList.contains('ativo'));
  checar('a conta comum e que vem marcada',
    a.dom.porId('chip-conta-' + itau).classList.contains('ativo'));

  /* Importar backup de outro aparelho tem o mesmo risco: la o id 1 pode ser
     outra conta. */
  const b = carregarApp();
  const b1 = b.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  b.lembrarConta(b1);
  b.D.substituir({ versao: 2, contas: [{ id: b1, nome: 'Cartao de Outro',
    tipo: 'cartao', saldoInicialCentavos: 0, diaFechamento: 10,
    diaVencimento: 17, arquivada: false }], lancamentos: [], orcamentos: [] });
  checar('backup importado nao herda a conta lembrada',
    b.contaLembrada() === null, String(b.contaLembrada()));

  /* 2. A confirmacao precisa ficar visivel. `bolha()` rola a caixa, mas se
     rolar enquanto o passo esta escondido o navegador nao calcula altura e a
     rolagem nao acontece — a partir do 4o lancamento seguido a confirmacao
     nova fica abaixo da area visivel. */
  const c = carregarApp();
  c.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  c.abrirFolha();
  c.dom.clicar('tile-mercado');
  for (const d of ['5', '0', '0']) c.dom.clicar('tecla-' + d);
  c.dom.clicar('btn-lancar');
  const resposta = c.dom.porId('folha-resposta');
  checar('a caixa de resposta tem conteudo', resposta.scrollHeight > 0,
    String(resposta.scrollHeight));
  checar('rolou ate a bolha nova', resposta.scrollTop === resposta.scrollHeight,
    `${resposta.scrollTop}/${resposta.scrollHeight}`);

  /* 5. Trocar de passo esconde a subarvore que tinha o foco: quem usa teclado
     teria de tabular o documento inteiro de novo. E abrir a folha deixava o
     foco fora de um role="dialog" aria-modal="true". */
  const f = carregarApp();
  f.abrirFolha();
  checar('abrir a folha poe o foco dentro dela', f.dom.focado() !== null,
    'o foco ficou no body, fora do dialogo');
  f.dom.clicar('tile-mercado');
  checar('ir para o valor mantem foco alcancavel', f.dom.focado() !== null,
    'o foco se perdeu ao trocar de passo');
  f.dom.clicar('btn-voltar');
  checar('voltar mantem foco alcancavel', f.dom.focado() !== null,
    'o foco se perdeu ao voltar');

  /* 6. aria-live e aria-label no mesmo no: o rotulo substitui o conteudo no
     nome acessivel, e varios leitores anunciam "Valor do gasto" a cada tecla
     em vez do valor. */
  const g = carregarApp();
  g.abrirFolha();
  g.dom.clicar('tile-mercado');
  const visor = g.dom.porId('valor-visor');
  checar('o visor continua sendo regiao viva',
    visor.getAttribute('aria-live') === 'polite',
    String(visor.getAttribute('aria-live')));
  checar('o visor nao tem aria-label competindo com o conteudo',
    visor.getAttribute('aria-label') === null,
    String(visor.getAttribute('aria-label')));
  checar('existe rotulo do valor fora da regiao viva',
    g.dom.porId('valor-rotulo') !== null);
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

const EMOJI = /\p{Extended_Pictographic}/u;

function testarDirecaoConfianca() {
  grupo('folha na direcao Confianca');
  const a = carregarApp();
  a.abrirFolha();

  // Os tiles trocaram emoji por icone.
  const tile = a.dom.porId('tile-mercado');
  checar('tile usa svg', tile.querySelector('svg') !== null);
  const grade = a.dom.porId('grade-categorias').innerHTML;
  checar('grade sem emoji', !EMOJI.test(grade), grade.slice(0, 80));
  const enviar = a.dom.porId('btn-enviar');
  checar('botao de enviar usa o icone',
    enviar !== null && enviar.innerHTML.includes('<svg'));

  a.dom.clicar('tile-mercado');
  checar('o valor vive num painel escuro', a.dom.porId('painel-valor') !== null);
  checar('o visor esta dentro do painel',
    a.dom.porId('painel-valor').querySelector('#valor-visor') !== null);
  checar('voltar usa o icone',
    a.dom.porId('btn-voltar').querySelector('svg') !== null);

  // Valor comprido encolhe em vez de quebrar dentro do painel.
  const visor = () => a.dom.porId('valor-visor');
  const teclar = (s) => { for (const d of s) a.dom.clicar('tecla-' + d); };
  teclar('4500');
  checar('valor comum fica no tamanho cheio',
    !visor().classList.contains('longo') && !visor().classList.contains('enorme'));
  teclar('0000');     // R$ 450.000,00
  checar('valor longo encolhe', visor().classList.contains('longo'),
    visor().textContent);
  teclar('000');      // R$ 450.000.000,00
  checar('valor enorme encolhe mais', visor().classList.contains('enorme')
    && !visor().classList.contains('longo'), visor().textContent);
  a.dom.clicar('tecla-C');
  checar('C volta ao tamanho cheio',
    !visor().classList.contains('longo') && !visor().classList.contains('enorme'));

  // A confirmacao usa selo de icone, nao emoji.
  teclar('4500');
  a.dom.clicar('btn-lancar');
  const bolha = a.dom.porId('folha-resposta').filhos[0];
  checar('confirmacao sem emoji',
    !EMOJI.test(bolha.innerHTML), bolha.innerHTML.slice(0, 90));
  checar('confirmacao traz o selo da categoria',
    bolha.innerHTML.includes('class="selo"') && bolha.innerHTML.includes('<svg'));
  checar('confirmacao ainda mostra o valor', bolha.innerHTML.includes('45,00'));

  // No balao, "R$" nunca fica numa linha e o numero na outra.
  checar('valor nao se parte no balao', bolha.innerHTML.includes('R$\u00a045,00'),
    bolha.innerHTML.slice(0, 200));

  // Saldo, faturas e orcamento tambem — vazios e cheios.
  const vazio = carregarApp();
  const b = carregarApp();
  b.D.criarConta({ nome: 'Nubank', tipo: 'corrente', saldoInicialCentavos: 100000 });
  b.D.criarConta({ nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17 });
  b.D.definirOrcamento('mercado', 10000);
  b.D.definirOrcamento('lazer', 10000);
  b.D.definirOrcamento('saude', 10000);
  const alertas = b.processar('gastei 85 no mercado').join('')
    + b.processar('gastei 150 no cinema no cartao').join('');
  // O mesmo estouro tem a mesma cor na confirmação e na lista.
  const um = carregarApp();
  um.D.definirOrcamento('mercado', 10000);
  const perto = um.processar('gastei 85 no mercado').join('');
  checar('aviso de 80% sai como alerta',
    perto.includes('class="sub alerta"') && !perto.includes('sub estourou'));
  const estouro = um.processar('gastei 50 no mercado').join('');
  checar('estouro na confirmacao sai como estourou',
    estouro.includes('class="sub estourou"') && !estouro.includes('sub alerta'), limpo(estouro));
  checar('e a lista usa a mesma classe',
    um.verOrcamento().includes('class="sub estourou"'));

  checar('aviso de orcamento sem emoji', !EMOJI.test(alertas), limpo(alertas));
  checar('aviso diz o estado por escrito', /Aten[çc][ãa]o/.test(alertas), limpo(alertas));
  for (const r of [b.verSaldo(), b.verFaturas(), b.verOrcamento(),
    vazio.verSaldo(), vazio.verFaturas(), vazio.verOrcamento()]) {
    checar('resposta sem emoji', !EMOJI.test(r), limpo(r).slice(0, 90));
  }
  checar('saldo usa icone de tipo de conta', b.verSaldo().includes('<svg'));
  checar('fatura usa o selo', b.verFaturas().includes('class="selo"'));
  const orc = limpo(b.verOrcamento());
  checar('orcamento diz o estado por escrito',
    /estourado/.test(orc) && /perto do limite/.test(orc) && /dentro do limite/.test(orc), orc);

  // As frases de ajuda nao citam mais o caractere do menu.
  const semConta = carregarApp().processar('gastei 200 no cartao').join('');
  checar('ajuda nao cita o glifo do menu',
    ![semConta, vazio.verSaldo(), vazio.verFaturas(), vazio.verOrcamento()]
      .some((r) => r.includes('⋯')));

  // Apagar e conversa fiada.
  const apagado = b.processar('apaga o ultimo').join('');
  checar('apagar usa o selo sem emoji',
    !EMOJI.test(apagado) && apagado.includes('class="selo"'), limpo(apagado));
  for (const frase of ['oi', 'blablabla']) {
    checar(`"${frase}" responde sem emoji`, !EMOJI.test(b.processar(frase).join('')));
  }

  // Extrato: despesa, receita e transferencia com icone.
  const c = carregarApp();
  c.processar('gastei 45 no mercado');
  c.processar('recebi 3000 de salario');
  c.renderizar();
  const extrato = c.dom.porId('transacoes-conteudo').innerHTML;
  checar('extrato usa icones sem emoji',
    (extrato.match(/<svg/g) || []).length === 2 && !EMOJI.test(extrato),
    extrato.slice(0, 120));
}

function testarPagarCom() {
  grupo('pagar fatura: o seletor nao corta o que importa');
  const a = carregarApp();
  const cc = a.D.criarConta({ nome: 'Conta corrente Itau', tipo: 'corrente',
    saldoInicialCentavos: 841500 });
  const din = a.D.criarConta({ nome: 'Carteira', tipo: 'dinheiro',
    saldoInicialCentavos: 5000 });
  a.D.criarConta({ nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17 });
  a.processar('gastei 450 no cartao');
  a.renderizar();
  a.dom.porId('faturas-conteudo').querySelector('.btn-pagar').click();

  const corpo = a.dom.porId('folha-form-corpo').innerHTML;
  const opcoes = corpo.match(/<option[^>]*>[^<]*<\/option>/g) || [];
  checar('a opcao traz so o nome da conta',
    opcoes.length === 2 && opcoes.every((o) => !o.includes('R$')), opcoes.join(''));
  // O nome inteiro e o saldo ficam numa linha que quebra, fora do controle.
  const linha = () => a.dom.porId('pagar-saldo');
  const primeira = Number(corpo.match(/<option value="(\d+)"/)[1]);
  const outra = primeira === cc ? din : cc;
  const esperado = (id) => (id === cc
    ? ['Conta corrente Itau', '8.415,00'] : ['Carteira', '50,00']);
  checar('mostra nome e saldo da conta marcada',
    linha() !== null && esperado(primeira).every((t) => corpo.includes(t)));
  a.dom.digitar('pagar-origem', outra);
  checar('trocar a conta atualiza o saldo',
    esperado(outra).every((t) => linha().textContent.includes(t)),
    linha() && linha().textContent);
}

function testarFaturaParcialNaTela() {
  grupo('fatura parcialmente paga: a tela diz quanto falta');
  const a = carregarApp({ hoje: '2026-03-12' });
  const cc = a.D.criarConta({ nome: 'Itau', tipo: 'corrente',
    saldoInicialCentavos: 100000 });
  const visa = a.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  a.D.registrar({ tipo: 'gasto', valorCentavos: 50000, categoria: 'compras',
    descricao: 'geladeira', data: '2026-03-05', contaId: visa });
  const cartaoNaTela = () => {
    a.renderizar();
    return limpo(a.dom.porId('faturas-conteudo').innerHTML);
  };

  // Sem pagamento, "faltam R$ 500 de R$ 500" seria ruído.
  const antes = cartaoNaTela();
  const respostaAntes = limpo(a.verFaturas());
  checar('o cartão de fatura sem pagamento mostra só o total',
    antes.includes('R$ 500,00') && !antes.includes('faltam')
    && respostaAntes.includes('R$ 500,00') && !respostaAntes.includes('faltam'),
    `${antes} | ${respostaAntes}`);

  a.D.pagarFatura(visa, cc, '2026-03-17', '2026-03-12', 20000);

  const depois = cartaoNaTela();
  checar('o cartão de fatura parcialmente paga diz quanto falta',
    depois.includes('R$ 500,00') && depois.includes('faltam R$ 300,00'), depois);
  const resposta = limpo(a.verFaturas());
  checar('a pergunta pela fatura também diz quanto falta',
    resposta.includes('R$ 500,00') && resposta.includes('faltam R$ 300,00'),
    resposta);
}

/* Cartão com uma fatura de R$ 500 e duas contas de onde pagar. `abrir` passa
   pelo botão Pagar de verdade. */
function cenarioDePagamento(armazenamento = armazenamentoFalso()) {
  const a = carregarApp({ hoje: '2026-03-12', armazenamento });
  const cc = a.D.criarConta({ nome: 'Itau', tipo: 'corrente',
    saldoInicialCentavos: 100000 });
  const din = a.D.criarConta({ nome: 'Carteira', tipo: 'dinheiro',
    saldoInicialCentavos: 100000 });
  const visa = a.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  a.D.registrar({ tipo: 'gasto', valorCentavos: 50000, categoria: 'compras',
    descricao: 'geladeira', data: '2026-03-05', contaId: visa });
  return { a, cc, din, visa, venc: '2026-03-17' };
}

function abrirPagamento(a) {
  a.renderizar();
  a.dom.porId('faturas-conteudo').querySelector('.btn-pagar').click();
}

const campoPagar = (a) => (a.dom.porId('pagar-valor') || {}).value;
const botaoPagar = (a) => limpo((a.dom.porId('pagar-confirmar') || {}).textContent || '');
const erroDoPagamento = (a) => String((a.dom.porId('pagar-erro') || {}).textContent || '');

function testarValorDaFatura() {
  grupo('pagar fatura: o campo de valor manda no botao');

  let c = cenarioDePagamento();
  abrirPagamento(c.a);
  checar('o campo vem preenchido com o restante', campoPagar(c.a) === '500,00',
    String(campoPagar(c.a)));
  c.a.dom.clicar('pagar-confirmar');
  checar('pagar sem mexer no campo quita a fatura',
    c.a.D.faturaPaga(c.visa, c.venc) && c.a.D.pagoDaFatura(c.visa, c.venc) === 50000
    && c.a.dom.porId('folha-form').hidden === true,
    String(c.a.D.pagoDaFatura(c.visa, c.venc)));

  c = cenarioDePagamento();
  c.a.D.pagarFatura(c.visa, c.cc, c.venc, '2026-03-12', 20000);
  abrirPagamento(c.a);
  const prosa = limpo(c.a.dom.porId('folha-form-corpo').innerHTML);
  checar('fatura parcialmente paga: campo, botao e texto dizem o restante',
    campoPagar(c.a) === '300,00' && botaoPagar(c.a) === 'Pagar R$ 300,00'
    && /faltam R\$ 300,00 de R\$ 500,00/.test(prosa),
    `${campoPagar(c.a)} | ${botaoPagar(c.a)} | ${prosa}`);
  c.a.dom.digitar('pagar-valor', '120,50');
  checar('o botao diz quanto vai sair: o texto acompanha o campo',
    botaoPagar(c.a) === 'Pagar R$ 120,50', botaoPagar(c.a));
  c.a.dom.digitar('pagar-valor', '');
  checar('campo sem valor: o botao nao promete cifra nenhuma',
    botaoPagar(c.a) === 'Pagar', botaoPagar(c.a));
  c.a.dom.digitar('pagar-valor', '100,00');
  c.a.dom.clicar('pagar-confirmar');
  const abertas = c.a.D.faturasEmAberto(c.visa);
  checar('pagar menos que o restante deixa a fatura em aberto com a diferenca',
    abertas.length === 1 && abertas[0].restante === 20000
    && c.a.D.pagoDaFatura(c.visa, c.venc) === 30000, JSON.stringify(abertas));

  // Vazio e lixo entram junto: sem a recusa, "nenhum valor" pagaria o restante.
  for (const ruim of ['0', '', 'abc']) {
    c = cenarioDePagamento();
    abrirPagamento(c.a);
    c.a.dom.digitar('pagar-valor', ruim);
    c.a.dom.clicar('pagar-confirmar');
    checar(`valor "${ruim}" e recusado com mensagem e a folha nao fecha`,
      /valor maior que zero/.test(erroDoPagamento(c.a))
      && c.a.dom.porId('folha-form').hidden === false
      && c.a.D.pagoDaFatura(c.visa, c.venc) === 0,
      `${erroDoPagamento(c.a)} | pago ${c.a.D.pagoDaFatura(c.visa, c.venc)}`);
  }

  testarFaturaQueMudaComAFolhaAberta();
}

/* A outra aba é outra carga sobre o mesmo armazenamento. O `storage` não é
   disparado de propósito: a aba congelada não o recebe, e a folha tem de
   perceber a mudança sozinha na hora de pagar. */
function testarFaturaQueMudaComAFolhaAberta() {
  grupo('pagar fatura: a cifra mudou com a folha aberta');
  const duas = () => {
    const armazenamento = armazenamentoFalso();
    const c = cenarioDePagamento(armazenamento);
    abrirPagamento(c.a);
    return { ...c, outra: carregarApp({ hoje: '2026-03-12', armazenamento }) };
  };
  const comprar = (d) => d.outra.D.registrar({ tipo: 'gasto', valorCentavos: 15000,
    categoria: 'lazer', descricao: 'show', data: '2026-03-06', contaId: d.visa });
  const pago = (d) => { d.a.D.recarregar(); return d.a.D.pagoDaFatura(d.visa, d.venc); };

  let d = duas();
  d.a.dom.digitar('pagar-origem', d.din);
  comprar(d);
  d.a.dom.clicar('pagar-confirmar');
  checar('compra na outra aba: o primeiro toque nao paga',
    pago(d) === 0 && d.a.dom.porId('folha-form').hidden === false, String(pago(d)));
  /* So a frase: o innerHTML inteiro tambem tem o rotulo do botao, que ja
     satisfazia a checagem sozinho. */
  const frase = limpo((d.a.dom.porId('folha-form-corpo').innerHTML
    .match(/<p class="form-dica">Fatura do [\s\S]*?<\/p>/) || [''])[0]);
  checar('a folha e redesenhada com a cifra nova',
    campoPagar(d.a) === '650,00' && botaoPagar(d.a) === 'Pagar R$ 650,00'
    && frase.includes('R$ 650,00'),
    `${campoPagar(d.a)} | ${botaoPagar(d.a)} | ${frase}`);
  checar('e diz por que nao pagou', /mudou/.test(erroDoPagamento(d.a))
    && d.a.dom.porId('pagar-erro').hidden === false, erroDoPagamento(d.a));
  checar('a conta escolhida e o saldo dela continuam',
    String(d.a.dom.porId('pagar-origem').value) === String(d.din)
    && String(d.a.dom.porId('pagar-saldo').textContent).includes('Carteira'),
    String(d.a.dom.porId('pagar-saldo').textContent));
  d.a.dom.clicar('pagar-confirmar');
  checar('o segundo toque paga a cifra nova, da conta escolhida',
    pago(d) === 65000 && d.a.D.saldoConta(d.din) === 35000, String(pago(d)));

  d = duas();
  d.a.dom.digitar('pagar-valor', '100,00');
  comprar(d);
  d.a.dom.clicar('pagar-confirmar');
  checar('valor que a pessoa digitou sobrevive ao redesenho, sem pagar',
    pago(d) === 0 && campoPagar(d.a) === '100,00'
    && botaoPagar(d.a) === 'Pagar R$ 100,00',
    `${campoPagar(d.a)} | ${botaoPagar(d.a)}`);
  d.a.dom.clicar('pagar-confirmar');
  checar('e o segundo toque paga o digitado', pago(d) === 10000, String(pago(d)));

  d = duas();
  d.outra.D.pagarFatura(d.visa, d.cc, d.venc, '2026-03-12', 20000);
  d.a.dom.clicar('pagar-confirmar');
  checar('pagamento parcial na outra aba: redesenha com o que sobrou',
    pago(d) === 20000 && campoPagar(d.a) === '300,00'
    && botaoPagar(d.a) === 'Pagar R$ 300,00', `${pago(d)} | ${campoPagar(d.a)}`);

  d = duas();
  d.outra.D.pagarFatura(d.visa, d.cc, d.venc, '2026-03-12');
  d.a.dom.clicar('pagar-confirmar');
  checar('quitada na outra aba: diz que ja foi paga e nao paga de novo',
    pago(d) === 50000 && /já foi paga/.test(erroDoPagamento(d.a)), erroDoPagamento(d.a));
}

/* Cartao cujo id tem aspas, como um backup editado a mao traz. O saneamento
   nao mexe em id que serve, entao o atributo do botao Pagar e o unico lugar
   onde ele pode ser cortado — e cortado o botao paga OUTRO cartao, ou nenhum.
   Testa pelo comportamento: o pagamento tem de cair na fatura certa. */
function testarPagarFaturaDeIdTorto() {
  grupo('pagar fatura de cartao com aspas no id');
  const a = carregarApp({ hoje: '2026-12-20' });
  const gasto = { id: 1, tipo: 'gasto', valorCentavos: 25000, categoria: 'compras',
    descricao: 'tenis', data: '2026-12-01', contaId: 'c"9', contaDestinoId: null,
    faturaEm: '2026-12-17', parcelaGrupo: null, parcelaNum: null,
    parcelaTotal: null, recorrenciaId: null };
  a.D.substituir({ versao: 3, orcamentos: [], recorrencias: [],
    contas: [
      { id: 1, nome: 'Conta', tipo: 'corrente', saldoInicialCentavos: 500000,
        arquivada: false },
      { id: 'c"9', nome: 'Visa', tipo: 'cartao', saldoInicialCentavos: 0,
        diaFechamento: 10, diaVencimento: 17, arquivada: false }],
    lancamentos: [gasto] });
  a.renderizar();

  const botao = a.dom.porId('faturas-conteudo').querySelector('.btn-pagar');
  checar('o botao Pagar leva o id do cartao inteiro',
    botao !== null && botao.dataset.cartao === 'c"9',
    botao ? JSON.stringify(botao.dataset) : 'sem botao');

  let erro = '';
  if (botao) { try { botao.click(); } catch (e) { erro = e.message; } }
  checar('o toque no Pagar abre a folha do cartao certo', erro === ''
    && limpo(corpoDaFolha(a).innerHTML).includes('Visa'),
    erro || limpo(corpoDaFolha(a).innerHTML).slice(0, 120));

  erro = '';
  try { a.dom.clicar('pagar-confirmar'); } catch (e) { erro = e.message; }
  checar('e o pagamento cai na fatura certa', erro === ''
    && a.D.faturaPaga('c"9', '2026-12-17'),
    erro || (a.dom.porId('pagar-erro') || {}).textContent
    || JSON.stringify(a.D.estado().lancamentos.slice(1)));
  checar('a fatura sai da lista de abertas',
    a.D.faturasEmAberto('c"9').length === 0,
    JSON.stringify(a.D.faturasEmAberto('c"9')));

  /* A fatura tambem vai num atributo, e tambem vem do backup: o saneamento so
     garante que `faturaEm` e TEXTO, nao que o texto e uma data. Uma aspa nela
     corta o data-fatura do mesmo jeito. */
  const b = carregarApp({ hoje: '2026-12-20' });
  b.D.substituir({ versao: 3, orcamentos: [], recorrencias: [],
    contas: [
      { id: 1, nome: 'Conta', tipo: 'corrente', saldoInicialCentavos: 500000,
        arquivada: false },
      { id: 2, nome: 'Visa', tipo: 'cartao', saldoInicialCentavos: 0,
        diaFechamento: 10, diaVencimento: 17, arquivada: false }],
    lancamentos: [{ ...gasto, contaId: 2, faturaEm: '2026-12-17"x' }] });
  b.renderizar();

  const comAspas = b.dom.porId('faturas-conteudo').querySelector('.btn-pagar');
  checar('o botao Pagar leva a fatura inteira, aspas e tudo',
    comAspas !== null && comAspas.dataset.fatura === '2026-12-17"x',
    comAspas ? JSON.stringify(comAspas.dataset) : 'sem botao');
  let erroB = '';
  if (comAspas) {
    try { comAspas.click(); b.dom.clicar('pagar-confirmar'); }
    catch (e) { erroB = e.message; }
  }
  checar('e o pagamento cai nessa fatura, nao noutra', erroB === ''
    && b.D.faturaPaga(2, '2026-12-17"x'),
    erroB || (b.dom.porId('pagar-erro') || {}).textContent
    || JSON.stringify(b.D.faturasEmAberto(2)));
}

/* ---------------------------------------------- id com aspas, leva 3 -----
 *
 * Tres sites da MESMA classe: id que o usuario controla interpolado cru num
 * atributo, aspa fecha o atributo cedo, a leitura devolve o pedaco e a acao
 * cai na linha errada. Os testes abaixo sao de COMPORTAMENTO de proposito:
 * conferir o HTML do atributo passa verde com o defeito no lugar quando a
 * fixture nao tem aspa, e foi assim que este ramo ja produziu assercao cega.
 * Aqui a pergunta e sempre "onde o dinheiro caiu".
 */

/* MEDIDO antes do conserto, com as contas `1"x` (Primeira) e `1` (Segunda):
   o atributo virava data-conta="1", Number("1") dava 1, e o gasto saia da
   SEGUNDA — a bolha dizia "· Segunda" e nao havia erro nenhum na tela.
   Com `a"b` e `a` o estrago era outro: Number("a") dava NaN e o lancamento
   morria em "conta NaN nao existe", sem debitar ninguem. Os dois formatos
   estao cobertos porque so o primeiro move dinheiro para a conta errada. */
function testarChipDeContaComAspas() {
  grupo('chip de conta com aspas no id');

  const duas = (ids) => ([
    { id: ids[0], nome: 'Primeira', tipo: 'corrente',
      saldoInicialCentavos: 100000, arquivada: false },
    { id: ids[1], nome: 'Segunda', tipo: 'corrente',
      saldoInicialCentavos: 100000, arquivada: false },
  ]);
  const montar = (contas) => {
    const a = carregarApp({ hoje: '2026-12-20' });
    a.D.substituir({ versao: 3, lancamentos: [], orcamentos: [],
      recorrencias: [], contas });
    a.renderizar();
    a.abrirFolha();
    a.dom.clicar('tile-mercado');
    return a;
  };
  // Toca no chip e digita 10,00 no teclado, como o dedo faz.
  const lancarDezNoChip = (a, qual) => {
    const chips = a.dom.porId('fileira-contas').filhos;
    chips[qual].click();
    for (const d of ['1', '0', '0', '0']) a.dom.clicar('tecla-' + d);
    a.dom.porId('btn-lancar').click();
  };

  // Prefixo numerico: a truncagem produz um id que existe de verdade.
  const a = montar(duas(['1"x', 1]));
  const chips = a.dom.porId('fileira-contas').filhos;
  checar('o chip leva o id da conta inteiro',
    chips[0].dataset.conta === '1"x', JSON.stringify(chips[0].dataset.conta));
  checar('e cada chip tem id proprio na arvore',
    chips[0].id !== chips[1].id,
    chips.map((c) => c.id).join(' == '));

  lancarDezNoChip(a, 0);
  const l = a.D.estado().lancamentos;
  checar('o gasto fica preso a conta tocada',
    l.length === 1 && l[0].contaId === '1"x',
    JSON.stringify(l.map((x) => x.contaId)));
  checar('a conta tocada e debitada',
    a.D.saldoConta('1"x') === 99000, String(a.D.saldoConta('1"x')));
  checar('e o saldo da vizinha nao muda',
    a.D.saldoConta(1) === 100000, String(a.D.saldoConta(1)));

  // Prefixo nao numerico: o mesmo site, o outro estrago.
  const b = montar(duas(['a"b', 'a']));
  lancarDezNoChip(b, 0);
  checar('id de aspas sem prefixo numerico tambem debita a propria conta',
    b.D.saldoConta('a"b') === 99000,
    String(b.D.saldoConta('a"b')) + ' / bolha: '
    + (b.dom.porId('folha-resposta').filhos || [])
      .map((f) => limpo(f.innerHTML)).join(' | '));
  checar('e tambem deixa a vizinha quieta',
    b.D.saldoConta('a') === 100000, String(b.D.saldoConta('a')));
}

/* MEDIDO antes do conserto, com as contas `a"b` (ComAspas) e `a` (Vizinha):
   o data-conta virava "a", D.obterConta achava a VIZINHA, o confirm perguntava
   "Arquivar \"Vizinha\"?" para quem tocou na linha da ComAspas, e era a
   Vizinha que ia para o arquivo. Sem aspas na tela, sem erro. */
function testarArquivarContaComAspas() {
  grupo('arquivar conta com aspas no id');

  const perguntas = [];
  const a = carregarApp({ hoje: '2026-12-20',
    confirmar: (m) => { perguntas.push(String(m)); return true; } });
  a.D.substituir({ versao: 3, lancamentos: [], orcamentos: [], recorrencias: [],
    contas: [
      { id: 'a"b', nome: 'ComAspas', tipo: 'corrente',
        saldoInicialCentavos: 0, arquivada: false },
      { id: 'a', nome: 'Vizinha', tipo: 'corrente',
        saldoInicialCentavos: 0, arquivada: false }] });
  a.renderizar();
  a.dom.clicar('menu-btn');
  a.dom.clicar('nova-conta');

  const botoes = corpoDaFolha(a).querySelectorAll('.btn-arquivar');
  checar('o botao de arquivar leva o id inteiro',
    botoes.length === 2 && botoes[0].dataset.conta === 'a"b',
    JSON.stringify(botoes.map((x) => x.dataset.conta)));

  botoes[0].click();   // clique de verdade, pelo dom-falso
  const achar = (id) => a.D.estado().contas.find((c) => String(c.id) === String(id));
  checar('o confirm nomeia a conta da propria linha',
    perguntas.length === 1 && perguntas[0].includes('ComAspas'),
    JSON.stringify(perguntas));
  checar('arquivar a de aspas arquiva ela mesma',
    achar('a"b').arquivada === true, JSON.stringify(achar('a"b')));
  checar('e NAO arquiva a vizinha',
    achar('a').arquivada === false, JSON.stringify(achar('a')));
}

/* MEDIDO antes do conserto. Com a origem `o"1` sozinha: o value virava "o",
   Number("o") dava NaN, a folha mostrava "conta NaN nao existe" e o cartao
   ficava impagavel — e a linha do saldo sumia ao escolher a origem.
   Com `3"x` (AOrigem) e uma conta `3` (BVizinha): a fatura FECHAVA, mas os
   R$ 250,00 saiam da BVizinha, calados. Por isso a prova e a fatura fechando
   e o saldo das duas contas, nunca o HTML do <option>. */
function testarPagarComOrigemDeIdTorto() {
  grupo('pagar fatura com conta de origem de id com aspas');

  const compra = { id: 1, tipo: 'gasto', valorCentavos: 25000,
    categoria: 'compras', descricao: 'tenis', data: '2026-12-01', contaId: 9,
    contaDestinoId: null, faturaEm: '2026-12-17', parcelaGrupo: null,
    parcelaNum: null, parcelaTotal: null, recorrenciaId: null };
  const visa = { id: 9, nome: 'Visa', tipo: 'cartao', saldoInicialCentavos: 0,
    diaFechamento: 10, diaVencimento: 17, arquivada: false };
  const montar = (origens) => {
    const a = carregarApp({ hoje: '2026-12-20' });
    a.D.substituir({ versao: 3, orcamentos: [], recorrencias: [],
      contas: [...origens, visa], lancamentos: [compra] });
    a.renderizar();
    a.dom.porId('faturas-conteudo').querySelector('.btn-pagar').click();
    return a;
  };

  const a = montar([{ id: 'o"1', nome: 'Origem', tipo: 'corrente',
    saldoInicialCentavos: 500000, arquivada: false }]);
  const opcoes = a.dom.porId('pagar-origem').querySelectorAll('option');
  checar('a opcao de origem leva o id inteiro',
    opcoes.length === 1 && opcoes[0].value === 'o"1',
    JSON.stringify(opcoes.map((o) => o.value)));

  // Escolher a origem dispara o change, que reescreve a linha do saldo.
  a.dom.digitar('pagar-origem', opcoes[0].value);
  checar('a linha do saldo sobrevive a escolha da origem',
    String(a.dom.porId('pagar-saldo').textContent).includes('Origem'),
    JSON.stringify(String(a.dom.porId('pagar-saldo').textContent)));

  a.dom.clicar('pagar-confirmar');
  checar('o cartao continua pagavel: a fatura fecha',
    a.D.faturaPaga(9, '2026-12-17') === true,
    String((a.dom.porId('pagar-erro') || {}).textContent || ''));
  checar('a fatura sai da lista de abertas',
    a.D.faturasEmAberto(9).length === 0,
    JSON.stringify(a.D.faturasEmAberto(9)));
  checar('e o dinheiro sai da conta de origem',
    a.D.saldoConta('o"1') === 475000, String(a.D.saldoConta('o"1')));

  /* Prefixo numerico: aqui a fatura fechava mesmo com o defeito, e por isso
     "a fatura fecha" sozinho nao bastaria. O que denuncia e de QUAL conta o
     dinheiro saiu. */
  const b = montar([
    { id: '3"x', nome: 'AOrigem', tipo: 'corrente',
      saldoInicialCentavos: 500000, arquivada: false },
    { id: 3, nome: 'BVizinha', tipo: 'corrente',
      saldoInicialCentavos: 500000, arquivada: false }]);
  b.dom.clicar('pagar-confirmar');
  checar('com vizinha de id truncavel, paga pela origem escolhida',
    b.D.saldoConta('3"x') === 475000, String(b.D.saldoConta('3"x')));
  checar('e a vizinha nao paga a fatura de ninguem',
    b.D.saldoConta(3) === 500000, String(b.D.saldoConta(3)));
}

function testarInicioConfianca() {
  grupo('tela de Inicio na direcao Confianca');
  const a = carregarApp();
  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente', saldoInicialCentavos: 250000 });
  const visa = a.D.criarConta({ nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17 });
  a.D.criarConta({ nome: 'Carteira', tipo: 'dinheiro', saldoInicialCentavos: 5000 });
  a.D.criarConta({ nome: 'Reserva', tipo: 'poupanca', saldoInicialCentavos: 1000 });
  a.D.registrar({ tipo: 'gasto', valorCentavos: 30000, categoria: 'compras',
    descricao: 'tenis', data: a.isoHoje(), contaId: visa });
  a.D.registrar({ tipo: 'gasto', valorCentavos: 1000, categoria: 'mercado',
    descricao: 'pao', data: a.isoHoje(), contaId: cc });
  a.D.definirOrcamento('mercado', 10000);
  a.renderizar();

  for (const id of ['contas-conteudo', 'faturas-conteudo', 'orcamento-conteudo',
    'recentes-conteudo', 'categorias-conteudo']) {
    checar(`${id} sem emoji`,
      !/\p{Extended_Pictographic}/u.test(a.dom.porId(id).innerHTML),
      a.dom.porId(id).innerHTML.slice(0, 80));
  }
  // O icone tem de ser o do tipo DAQUELA conta: a linha e lida inteira, nome e
  // desenho juntos. Procurar os desenhos soltos deixaria passar dois trocados.
  const marcas = { corrente: 'M3 9l9-5 9 5Z', cartao: 'M7 15h3', dinheiro: 'r="2.4"' };
  const linhas = a.dom.porId('contas-conteudo').innerHTML
    .split('class="conta-linha"').slice(1);
  checar('uma linha por conta', linhas.length === 4, String(linhas.length));
  for (const [conta, tipo] of [['Nubank', 'corrente'], ['Visa', 'cartao'],
    ['Carteira', 'dinheiro'], ['Reserva', 'corrente']]) {
    const linha = linhas.find((l) => l.includes(`class="conta-nome">${conta}<`)) || '';
    const desenhados = Object.keys(marcas).filter((m) => linha.includes(marcas[m]));
    checar(`${conta} leva o icone de ${tipo}`,
      desenhados.length === 1 && desenhados[0] === tipo, JSON.stringify(desenhados));
  }
  // O que o app.js escreve na tela de Inicio; o HTML fixo e o CSS sao
  // conferidos em test_pwa_shell.js.
  for (const id of ['saldo-valor', 'pill-receitas', 'pill-despesas',
    'contas-conteudo', 'faturas-conteudo', 'orcamento-conteudo',
    'categorias-conteudo', 'recentes-conteudo']) {
    const no = a.dom.porId(id);
    const escrito = String(no.innerHTML) + String(no.textContent);
    checar(`${id} nao leva o painel escuro`,
      escrito !== '' && !escrito.includes('painel-valor'));
  }
}

function testarTransacoesConfianca() {
  grupo('tela de Transacoes na direcao Confianca');
  const a = carregarApp();
  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  a.D.registrar({ tipo: 'gasto', valorCentavos: 4590, categoria: 'mercado',
    descricao: 'feira', data: a.isoHoje(), contaId: cc });
  a.D.registrar({ tipo: 'receita', valorCentavos: 300000, categoria: 'salario',
    descricao: 'salario', data: a.isoHoje(), contaId: cc });
  a.D.transferir({ valorCentavos: 10000, origemId: cc,
    destinoId: a.D.criarConta({ nome: 'Carteira', tipo: 'dinheiro' }), data: a.isoHoje() });
  a.renderizar();

  const html = a.dom.porId('transacoes-conteudo').innerHTML;
  checar('transacoes sem emoji', !/\p{Extended_Pictographic}/u.test(html), html.slice(0, 90));
  // Receita e transferência são os dois casos que o mapa de 13 não cobria.
  // O desenho é comparado INTEIRO e dentro da linha dele: os primeiros 40
  // caracteres são o cabeçalho <svg>, igual em todos os ícones.
  const linhas = html.split('class="lanc"').slice(1);
  const linhaDe = (desc) =>
    linhas.find((l) => l.includes(`class="lanc-desc">${desc}<`)) || '';
  checar('gasto tem icone', linhaDe('feira').includes(a.Icones.svg('mercado')));
  checar('receita tem icone proprio',
    linhaDe('salario').includes(a.Icones.svg('salario')));
  const transf = linhas.find((l) => l.includes('Transferência')) || '';
  checar('transferencia tem icone proprio',
    transf.includes(a.Icones.svg('transferencia')));

  // O cabeçalho de dia só existe nesta tela: um por dia, antes dos itens dele.
  // Dias 1 e 2 do mês corrente estão sempre no mês visível, seja hoje qual for.
  const b = carregarApp();
  const mes = b.isoHoje().slice(0, 8);
  for (const [descricao, dia] of [['um', '02'], ['dois', '01'], ['tres', '01']]) {
    b.D.registrar({ tipo: 'gasto', valorCentavos: 100, categoria: 'mercado',
      descricao, data: mes + dia });
  }
  b.renderizar();
  const tela = b.dom.porId('transacoes-conteudo').innerHTML;
  const roteiro = (tela.match(/class="dia-rotulo">[^<]*|class="lanc"/g) || [])
    .map((t) => (t === 'class="lanc"' ? 'item' : 'dia'));
  checar('um cabecalho por dia, antes dos itens dele',
    roteiro.join() === 'dia,item,dia,item,item', roteiro.join());

  // O texto do cabeçalho é conferido à parte, direto na função: assim não
  // depende do mês visível (ontem, no dia 1º, fica fora dele).
  const ontem = new Date();
  ontem.setDate(ontem.getDate() - 1);
  checar('o dia de hoje se chama Hoje',
    b.diaCompleto(b.isoHoje()) === 'Hoje', b.diaCompleto(b.isoHoje()));
  checar('o dia anterior se chama Ontem',
    b.diaCompleto(b.iso(ontem)) === 'Ontem', b.diaCompleto(b.iso(ontem)));
}

function testarCromoConfianca() {
  grupo('menu, cabecalho e navegacao depois da troca');
  const a = carregarApp();

  const icos = a.dom.document.querySelectorAll('.ico');
  checar('ha um lugar de icone por botao do cromo', icos.length === 15, String(icos.length));
  const vazios = icos.filter((el) => !el.innerHTML.startsWith('<svg'))
    .map((el) => el.dataset.icone);
  checar('o app desenha todos eles', icos.length > 0 && vazios.length === 0,
    JSON.stringify(vazios));

  a.dom.clicar('menu-btn');
  checar('menu abre', a.dom.porId('menu').hidden === false);
  a.dom.clicar('nova-conta');
  checar('item do menu ainda funciona', a.dom.porId('folha-form').hidden === false);
  checar('botao de icone tem nome acessivel',
    a.dom.porId('menu-btn').getAttribute('aria-label') !== null);

  a.dom.clicar('nav-transacoes');
  checar('a navegacao troca de tela', a.dom.porId('tela-transacoes').hidden === false
    && a.dom.porId('tela-inicio').hidden === true);
  a.dom.clicar('nav-inicio');
  checar('e volta', a.dom.porId('tela-inicio').hidden === false);

  const antes = a.dom.porId('mes-nome').textContent;
  a.dom.clicar('mes-ant');
  checar('a seta volta um mes', a.dom.porId('mes-nome').textContent !== antes);
  a.dom.clicar('mes-prox');
  checar('a outra seta avanca', a.dom.porId('mes-nome').textContent === antes);
}

function abrirFixas(a) {
  a.dom.clicar('menu-btn');
  a.dom.clicar('contas-fixas');
}

function preencherFixa(a, { descricao = 'aluguel', valor = '1.500,00', dia = '5' } = {}) {
  abrirFixas(a);
  a.dom.digitar('fixa-descricao', descricao);
  a.dom.digitar('fixa-valor', valor);
  a.dom.digitar('fixa-dia', dia);
  a.dom.clicar('fixa-criar');
}

const corpoDaFolha = (a) => a.dom.porId('folha-form-corpo');

function testarContasFixas() {
  grupo('tela de contas fixas');
  const a = carregarApp();

  a.dom.clicar('menu-btn');
  a.dom.clicar('contas-fixas');
  checar('o menu abre a folha de fixas', a.dom.porId('folha-form').hidden === false);
  checar('o menu fecha ao abrir', a.dom.porId('menu').hidden === true);
  checar('formulario montado', a.dom.porId('fixa-descricao') !== null
    && a.dom.porId('fixa-valor') !== null
    && a.dom.porId('fixa-dia') !== null
    && a.dom.porId('fixa-categoria') !== null);
  // Erro que aparece sem recarregar a tela precisa ser anunciado, como o da
  // folha de edicao ja e.
  checar('o erro da fixa e anunciado por leitor de tela',
    a.dom.porId('fixa-erro').getAttribute('role') === 'alert',
    String(a.dom.porId('fixa-erro').getAttribute('role')));

  // Criar pela interface, nao pela camada de dados.
  a.dom.digitar('fixa-descricao', 'aluguel');
  a.dom.digitar('fixa-valor', '1.500,00');
  a.dom.digitar('fixa-dia', '5');
  a.dom.digitar('fixa-categoria', 'moradia');
  a.dom.clicar('fixa-criar');

  const fixas = a.D.recorrencias();
  checar('a fixa foi criada', fixas.length === 1, String(fixas.length));
  checar('valor lido em centavos', fixas[0].valorCentavos === 150000,
    String(fixas[0].valorCentavos));
  checar('dia lido', fixas[0].diaDoMes === 5);
  checar('categoria lida', fixas[0].categoria === 'moradia');
  checar('sem conta escolhida fica null', fixas[0].contaId === null,
    String(fixas[0].contaId));

  // A lista mostra o que existe, com os dois botoes.
  abrirFixas(a);
  const corpo = limpo(a.dom.porId('folha-form-corpo').innerHTML);
  checar('a lista mostra a fixa', corpo.includes('aluguel'), corpo.slice(0, 200));
  checar('a lista mostra o valor', corpo.includes('1.500,00'), corpo.slice(0, 200));
  checar('a lista mostra o dia', /dia 5/i.test(corpo), corpo.slice(0, 200));
  /* Quem abre esta tela quase sempre quer administrar o que ja existe, nao
     cadastrar mais uma: a lista vem antes do formulario. */
  const htmlDaTela = corpoDaFolha(a).innerHTML;
  checar('a lista vem antes do formulario de criar',
    htmlDaTela.includes('Suas contas fixas')
    && htmlDaTela.indexOf('Suas contas fixas') < htmlDaTela.indexOf('Nova conta fixa'),
    `${htmlDaTela.indexOf('Suas contas fixas')} < ${htmlDaTela.indexOf('Nova conta fixa')}`);
  const pausar = corpoDaFolha(a).querySelector('.btn-pausar-fixa');
  const remover = corpoDaFolha(a).querySelector('.btn-remover-fixa');
  checar('os dois botoes levam o id da fixa', pausar !== null && remover !== null
    && pausar.dataset.fixa === String(fixas[0].id)
    && remover.dataset.fixa === String(fixas[0].id));

  // Campo faltando nao cria e explica. Cada caso preenche todo o resto: com
  // dois campos vazios, um deles seguraria a criacao no lugar do outro.
  let perguntas = 0;
  const contar = () => { perguntas++; return true; };
  for (const [caso, campos, mensagem] of [
    ['sem descricao', { descricao: '   ' }, /descri/i],
    ['sem valor', { valor: '' }, /valor/i],
    ['valor zero', { valor: '0' }, /valor/i],
    ['sem dia', { dia: '' }, /dia/i],
    ['dia 99', { dia: '99' }, /dia/i],
    ['dia quebrado', { dia: '5.5' }, /dia/i],
  ]) {
    // No dia 30 de abril qualquer dia válido ou grande demais já "chegou":
    // sem a checagem da tela, a pergunta sairia.
    const b = carregarApp({ hoje: '2026-04-30', confirmar: contar });
    preencherFixa(b, campos);
    const erro = b.dom.porId('fixa-erro');
    checar(`${caso} nao cria`, b.D.recorrencias().length === 0);
    checar(`${caso}: o erro aparece e diz o campo`,
      erro.hidden === false && mensagem.test(erro.textContent), erro.textContent);
  }
  checar('formulario invalido nao faz pergunta nenhuma', perguntas === 0,
    String(perguntas));

  const c = carregarApp();
  const conta = c.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  abrirFixas(c);
  c.dom.digitar('fixa-descricao', 'luz');
  c.dom.digitar('fixa-valor', '100');
  c.dom.digitar('fixa-dia', '1');
  c.dom.digitar('fixa-conta', String(conta));
  c.dom.clicar('fixa-criar');
  checar('a conta escolhida e guardada como numero',
    c.D.recorrencias()[0].contaId === conta, String(c.D.recorrencias()[0].contaId));
}

function testarContaDeIdTorto() {
  grupo('conta vinda torta de um backup');
  const a = carregarApp({ hoje: '2026-03-15' });
  a.D.substituir({ versao: 3, lancamentos: [], orcamentos: [], recorrencias: [],
    contas: [{ id: 'a"b', nome: 'Antiga', tipo: 'corrente',
      saldoInicialCentavos: 0 }] });
  abrirFixas(a);
  // O valor que a tela montou, como o navegador o devolveria ao escolher.
  const opcao = a.dom.porId('fixa-conta').querySelectorAll('option')[1];
  checar('a opcao leva o id inteiro', opcao.value === 'a"b', opcao.value);
  a.dom.digitar('fixa-descricao', 'luz');
  a.dom.digitar('fixa-valor', '100');
  a.dom.digitar('fixa-dia', '1');
  a.dom.digitar('fixa-conta', opcao.value);
  a.dom.clicar('fixa-criar');
  checar('a fixa fica presa a conta',
    a.D.recorrencias().map((r) => r.contaId).join() === 'a"b',
    a.dom.porId('fixa-erro').textContent);
  checar('e o lancamento sai nela',
    a.D.estado().lancamentos.map((l) => l.contaId).join() === 'a"b');
}

function testarContaSemId() {
  grupo('conta de backup sem id');
  /* O terceiro membro da familia: `id: ''` vira null no saneamento, e cai na
     mesma guarda — sem isso o <option value=""> seria igual ao "sem conta" e a
     escolha da pessoa viraria "sem conta" em silencio. */
  for (const [caso, extra] of [['sem id', {}], ['id null', { id: null }],
    ['id vazio', { id: '' }]]) {
    let perguntas = 0;
    const a = carregarApp({ hoje: '2026-03-15',
      confirmar: () => { perguntas++; return true; } });
    a.D.substituir({ versao: 3, lancamentos: [], orcamentos: [], recorrencias: [],
      contas: [{ ...extra, nome: 'Antiga', tipo: 'corrente',
        saldoInicialCentavos: 0 }] });
    abrirFixas(a);
    a.dom.digitar('fixa-descricao', 'luz');
    a.dom.digitar('fixa-valor', '100');
    a.dom.digitar('fixa-dia', '1');
    a.dom.digitar('fixa-conta',
      a.dom.porId('fixa-conta').querySelectorAll('option')[1].value);
    a.dom.clicar('fixa-criar');
    // Nem com conta null: a pessoa escolheu uma conta.
    checar(`${caso}: a fixa nao e criada`, a.D.recorrencias(true).length === 0,
      JSON.stringify(a.D.recorrencias(true)));
    checar(`${caso}: nada e lancado nem perguntado`,
      a.D.estado().lancamentos.length === 0 && perguntas === 0);
    const erro = a.dom.porId('fixa-erro');
    checar(`${caso}: o erro aparece e fala da conta`,
      erro.hidden === false && /conta/i.test(erro.textContent), erro.textContent);
  }
}

function testarPerguntaRetroativa() {
  grupo('o mes corrente ja foi lancado?');

  const montar = (hoje, resposta, dia) => {
    const perguntas = [];
    const armazenamento = armazenamentoFalso();
    const a = carregarApp({ hoje, armazenamento,
      confirmar: (t) => { perguntas.push(t); return resposta; } });
    preencherFixa(a, { dia });
    // Reabrir: mesmo aparelho, outro dia.
    const reabrir = (quando) => carregarApp({ hoje: quando, armazenamento });
    return { a, perguntas, reabrir };
  };
  const datas = (a) => a.D.estado().lancamentos.map((l) => l.data).join(',');

  // false é o que confirm() devolve em Cancelar e também em Esc.
  const sim = montar('2026-03-15', false, '5');
  checar('dia que ja chegou pergunta uma vez', sim.perguntas.length === 1,
    String(sim.perguntas.length));
  checar('a pergunta nomeia a fixa e o mes',
    String(sim.perguntas[0]).includes('Lançar aluguel de março agora?'),
    sim.perguntas[0]);
  checar('e diz o que cada botao faz',
    /OK: lançar agora\./.test(sim.perguntas[0])
    && /Cancelar: já lancei à mão\./.test(sim.perguntas[0]),
    sim.perguntas[0]);
  checar('"ja lancei" nao lanca nada', datas(sim.a) === '', datas(sim.a));
  checar('"ja lancei" grava a competencia corrente',
    sim.a.D.recorrencias()[0].ultimaCompetencia === '2026-03',
    String(sim.a.D.recorrencias()[0].ultimaCompetencia));
  const abril = sim.reabrir('2026-04-06');
  checar('no mes seguinte sai so o mes novo', datas(abril) === '2026-04-05',
    datas(abril));

  const nao = montar('2026-03-15', true, '5');
  checar('"nao lancei" lanca o mes corrente uma vez', datas(nao.a) === '2026-03-05',
    datas(nao.a));
  const denovo = nao.reabrir('2026-03-16');
  checar('reabrir nao lanca de novo', datas(denovo) === '2026-03-05', datas(denovo));

  const hojeMesmo = montar('2026-03-15', false, '15');
  checar('o proprio dia ja conta como chegado', hojeMesmo.perguntas.length === 1);

  // Dia 31 num mes de 30: vence no dia 30, entao no dia 30 ja chegou.
  const curto = montar('2026-04-30', false, '31');
  checar('mes curto: dia 31 ja chegou no dia 30', curto.perguntas.length === 1);
  checar('mes curto: "ja lancei" nao lanca', datas(curto.a) === '', datas(curto.a));

  // Dia que ainda não chegou: seja qual for a resposta que o confirm() daria,
  // a fixa tem de sair no dia dela.
  for (const resposta of [true, false]) {
    const depois = montar('2026-03-05', resposta, '10');
    const r = `(resposta ${resposta})`;
    checar(`dia que nao chegou nao pergunta ${r}`, depois.perguntas.length === 0,
      String(depois.perguntas.length));
    checar(`nada e lancado antes da hora ${r}`, datas(depois.a) === '',
      datas(depois.a));
    checar(`a competencia fica em aberto ${r}`,
      depois.a.D.recorrencias()[0].ultimaCompetencia === null,
      String(depois.a.D.recorrencias()[0].ultimaCompetencia));
    const noDia = depois.reabrir('2026-03-10');
    checar(`no dia, abrir o app lanca ${r}`, datas(noDia) === '2026-03-10',
      datas(noDia));
  }
}

function testarPausarERemover() {
  grupo('pausar e remover fixa');

  let resposta = true;          // na criação: OK, lançar agora
  let pergunta = '';
  const confirmar = (t) => { pergunta = t; return resposta; };
  const armazenamento = armazenamentoFalso();
  const a = carregarApp({ hoje: '2026-03-15', armazenamento, confirmar });
  preencherFixa(a);               // sai o de março

  abrirFixas(a);
  resposta = false;
  corpoDaFolha(a).querySelector('.btn-pausar-fixa').click();
  checar('pausar sem confirmar nao pausa', a.D.recorrencias().length === 1);
  resposta = true;
  corpoDaFolha(a).querySelector('.btn-pausar-fixa').click();
  checar('pausar confirmado pausa', a.D.recorrencias().length === 0
    && a.D.recorrencias(true).length === 1);
  const corpo = limpo(corpoDaFolha(a).innerHTML);
  checar('a pausada continua listada, marcada', corpo.includes('aluguel')
    && corpo.includes('pausada'), corpo);
  checar('pausada nao tem botao de pausar nem de retomar',
    corpoDaFolha(a).querySelector('.btn-pausar-fixa') === null
    && !/retomar|reativar/i.test(corpo), corpo);

  const abril = carregarApp({ hoje: '2026-04-10', armazenamento, confirmar });
  checar('pausada nao e lancada', abril.D.estado().lancamentos.length === 1,
    String(abril.D.estado().lancamentos.length));

  resposta = false;
  abrirFixas(abril);
  corpoDaFolha(abril).querySelector('.btn-remover-fixa').click();
  checar('remover sem confirmar nao remove', abril.D.recorrencias(true).length === 1);
  checar('a confirmacao diz que os lancamentos ficam',
    /lançamentos[^.]*ficam/i.test(pergunta), pergunta);
  resposta = true;
  corpoDaFolha(abril).querySelector('.btn-remover-fixa').click();
  checar('remover confirmado remove', abril.D.recorrencias(true).length === 0);
  checar('o lancamento criado fica', abril.D.estado().lancamentos.length === 1);
  checar('a folha e remontada sem a fixa',
    !limpo(corpoDaFolha(abril).innerHTML).includes('aluguel'));

  abril.dom.clicar('apagar-tudo');
  checar('"apagar tudo" avisa que as fixas tambem somem',
    /contas fixas/i.test(pergunta), pergunta);
}

function testarFixaInutilizavel() {
  grupo('fixa vinda torta de um backup');
  const a = carregarApp();
  const base = { inicioEm: '2026-01-01', categoria: 'moradia' };
  a.D.substituir({ versao: 3, contas: [], orcamentos: [], lancamentos: [],
    recorrencias: [
      { ...base, id: 1, descricao: 'sem numeros', valorCentavos: 'abc' },
      { ...base, id: 2, descricao: 'dia torto', valorCentavos: 5000, diaDoMes: 40 },
      { id: 3, descricao: 'sem inicio', valorCentavos: 5000, diaDoMes: 5 },
      // O saneamento não mexe no id: backup editado traz texto com aspas.
      { ...base, id: 'x"y', descricao: 'id com aspas', valorCentavos: 'abc' },
    ] });
  abrirFixas(a);
  const corpo = limpo(corpoDaFolha(a).innerHTML);
  checar('as quatro aparecem', ['sem numeros', 'dia torto', 'sem inicio', 'id com aspas']
    .every((n) => corpo.includes(n)), corpo);
  checar('nada de NaN ou undefined', !/NaN|undefined|null|abc/.test(corpo), corpo);
  checar('valor ilegivel e dito', corpo.includes('valor inválido'), corpo);
  checar('dia ilegivel e dito', corpo.includes('dia inválido'), corpo);
  checar('as quatro avisam que nao estao sendo lancadas',
    (corpo.match(/não está sendo lançada/g) || []).length === 4, corpo);
  checar('dia valido da terceira continua visivel', /dia 5\b/.test(corpo), corpo);
  // Pelo id, nunca pela posição: sem dia, a ordenação compara NaN.
  const botaoRemover = (id) => corpoDaFolha(a)
    .querySelectorAll('.btn-remover-fixa').find((b) => b.dataset.fixa === id);
  botaoRemover('1').click();
  checar('da para remover', a.D.obterRecorrencia(1) === undefined
    && a.D.recorrencias(true).length === 3);

  const comAspas = botaoRemover('x"y');
  checar('o botao leva o id com aspas inteiro', comAspas !== undefined);
  if (comAspas) comAspas.click();
  checar('e a fixa de id com aspas sai num clique',
    a.D.obterRecorrencia('x"y') === undefined);

  /* Duas fixas SEM id, como um backup editado a mao as traz. Sem id proprio as
     duas respondem ao mesmo String(undefined): itemFixa desenha
     data-fixa="undefined" nas duas e o toque em remover a "internet" removia o
     "aluguel". Duas de proposito — com uma so nao ha com quem colidir. */
  const b = carregarApp({ hoje: '2026-03-15' });
  const semIdBase = { inicioEm: '2026-03-01', categoria: 'moradia',
    valorCentavos: 9900, ativa: true };
  b.D.substituir({ versao: 3, contas: [], orcamentos: [], lancamentos: [],
    recorrencias: [{ ...semIdBase, descricao: 'aluguel', diaDoMes: 5 },
      { ...semIdBase, descricao: 'internet', diaDoMes: 12 }] });
  abrirFixas(b);
  const marcas = corpoDaFolha(b).querySelectorAll('.btn-remover-fixa')
    .map((x) => x.dataset.fixa);
  checar('duas fixas sem id saem com data-fixa diferente',
    marcas.length === 2 && new Set(marcas).size === 2
    && !marcas.includes('undefined'), JSON.stringify(marcas));
  const idInternet = (b.D.recorrencias(true)
    .find((r) => r.descricao === 'internet') || {}).id;
  const daInternet = corpoDaFolha(b).querySelectorAll('.btn-remover-fixa')
    .find((x) => x.dataset.fixa === String(idInternet));
  if (daInternet) daInternet.click();
  const sobrou = b.D.recorrencias(true).map((r) => r.descricao).join();
  checar('remover a internet nao leva o aluguel junto', sobrou === 'aluguel',
    sobrou);
}

function testarMaterializarNaAbertura() {
  grupo('a fixa vira lancamento sozinha');
  const armazenamento = armazenamentoFalso();
  const a = carregarApp({ armazenamento });
  const antes = a.D.estado().lancamentos.length;

  // Uma fixa cujo dia ja passou, com a competencia anterior ja fechada:
  // abrir o app tem de criar a deste mes, e abrir de novo nao pode duplicar.
  const hoje = a.isoHoje();
  const [ano, mes] = hoje.split('-');
  a.D.criarRecorrencia({ valorCentavos: 150000, categoria: 'moradia',
    descricao: 'aluguel', diaDoMes: 1, inicioEm: `${ano}-${mes}-01` });

  // Abrir de verdade: outra carga sobre o mesmo aparelho.
  const b = carregarApp({ armazenamento });
  const depois = b.D.estado().lancamentos.length;
  checar('abrir o app materializa', depois === antes + 1, `${antes} -> ${depois}`);
  checar('o lancamento aparece na lista',
    limpo(b.dom.porId('recentes-conteudo').innerHTML).includes('aluguel'));
  const c = carregarApp({ armazenamento });
  checar('abrir de novo nao duplica',
    c.D.estado().lancamentos.length === depois,
    String(c.D.estado().lancamentos.length));
}

/* Importar um backup torto pelo caminho de verdade: o ouvinte de `#arquivo`,
   que chama importar(), que grava com substituir() e SÓ DEPOIS desenha. Se o
   desenho estoura, o acervo ruim já está no armazenamento e a pessoa fica com
   o app morto a cada abertura — por isso o teste reabre o app no fim. */
function testarImportarBackupTorto() {
  grupo('importar backup com registro nulo');

  const bom = { id: 1, tipo: 'gasto', valorCentavos: 5000, categoria: 'mercado',
    descricao: 'feira', data: '2026-12-01', contaId: 5, contaDestinoId: null,
    faturaEm: null, parcelaGrupo: null, parcelaNum: null, parcelaTotal: null,
    recorrenciaId: null };
  const conta = { id: 5, nome: 'Nubank', tipo: 'corrente',
    saldoInicialCentavos: 100000, diaFechamento: null, diaVencimento: null,
    limiteCentavos: null, arquivada: false };

  /* Abrir o app pode estourar antes de qualquer ouvinte ser registrado: devolve
     o erro em vez de deixar subir, para a falha sair nomeada. */
  function abrir(armazenamento) {
    try { return carregarApp({ hoje: '2026-12-20', armazenamento }); }
    catch (e) { return { erro: e.message }; }
  }
  const naTela = (a, id) => (a.erro ? `ESTOUROU: ${a.erro}`
    : limpo(a.dom.porId(id).innerHTML));

  for (const [forma, acervo] of [
    ['v2', { versao: 2, lancamentos: [null, bom], contas: [null, conta],
      orcamentos: [null] }],
    ['v3', { versao: 3, lancamentos: [null, bom], contas: [null, conta],
      orcamentos: [null], recorrencias: [null] }],
  ]) {
    const armazenamento = armazenamentoFalso();
    const a = abrir(armazenamento);

    // O caminho que o dedo percorre: menu, Importar, arquivo escolhido.
    a.dom.clicar('menu-btn');
    a.dom.clicar('importar');
    const campo = a.dom.porId('arquivo');
    campo.files = [{ texto: JSON.stringify(acervo) }];
    campo.dispatchEvent('change');

    checar(`${forma}: a importacao nao reclama de arquivo invalido`,
      a.avisos.length === 0, a.avisos.join(' | '));
    checar(`${forma}: o lancamento bom aparece na tela`,
      naTela(a, 'recentes-conteudo').includes('feira'),
      naTela(a, 'recentes-conteudo').slice(0, 120));
    checar(`${forma}: a conta boa aparece na tela`,
      naTela(a, 'contas-conteudo').includes('Nubank'),
      naTela(a, 'contas-conteudo').slice(0, 120));
    checar(`${forma}: nada de NaN nem undefined na tela`,
      !/NaN|undefined/.test(naTela(a, 'contas-conteudo')
        + naTela(a, 'recentes-conteudo') + naTela(a, 'categorias-conteudo')),
      naTela(a, 'contas-conteudo').slice(0, 120));

    // E o aparelho continua abrindo depois — o modo de falha do atalho da v3.
    const b = abrir(armazenamento);
    checar(`${forma}: o app abre de novo com o que foi importado`,
      naTela(b, 'recentes-conteudo').includes('feira'),
      naTela(b, 'recentes-conteudo').slice(0, 120));
    checar(`${forma}: e o + continua abrindo`, !b.erro
      && (b.dom.clicar('fab'), b.dom.porId('folha').hidden === false),
      b.erro || 'folha fechada');
  }

  /* `faturaEm` que nao e texto num gasto de cartao: a mesma assinatura, agora
     pelo campo da fatura. renderFaturas() ordena por localeCompare nele e o
     desenho e desprotegido de proposito, entao sem saneamento o aviso vira
     "Arquivo invalido" com o acervo JA gravado — e toda abertura seguinte
     morre antes de qualquer ouvinte, nem Exportar sobra.
     Duas compras de proposito: um sort de um elemento so nunca chama o
     comparador, e este teste passaria com o defeito no lugar. */
  const cartao = { id: 9, nome: 'Cartao', tipo: 'cartao', saldoInicialCentavos: 0,
    diaFechamento: 10, diaVencimento: 17, limiteCentavos: null, arquivada: false };
  const disco = armazenamentoFalso();
  const comFatura = abrir(disco);
  comFatura.dom.clicar('menu-btn');
  comFatura.dom.clicar('importar');
  const campoFatura = comFatura.dom.porId('arquivo');
  campoFatura.files = [{ texto: JSON.stringify({ versao: 3, orcamentos: [],
    recorrencias: [], contas: [cartao],
    lancamentos: [{ ...bom, id: 1, contaId: 9, descricao: 'tenis', faturaEm: {} },
      { ...bom, id: 2, contaId: 9, descricao: 'livro', faturaEm: [] }] }) }];
  campoFatura.dispatchEvent('change');

  checar('faturaEm torto: a importacao nao reclama de arquivo invalido',
    comFatura.avisos.length === 0, comFatura.avisos.join(' | '));
  checar('faturaEm torto: as duas compras aparecem na tela',
    naTela(comFatura, 'recentes-conteudo').includes('tenis')
    && naTela(comFatura, 'recentes-conteudo').includes('livro'),
    naTela(comFatura, 'recentes-conteudo').slice(0, 160));
  const reaberto = abrir(disco);
  checar('faturaEm torto: e o aparelho abre de novo com o que foi importado',
    naTela(reaberto, 'recentes-conteudo').includes('tenis'),
    naTela(reaberto, 'recentes-conteudo').slice(0, 160));
}

/* Qual dos dois apagar. O anti-objetivo da spec tem duas oracoes — "destroi a
   confianca no numero E a pessoa nao tem como saber qual dos dois apagar" — e
   esta e a segunda: quem paga adiantado, lanca a mao e cadastra a fixa no mesmo
   mes fica com duas linhas identicas no dia do vencimento. A marca e a linha da
   folha dizem qual delas o app criou sozinho. */
function testarMarcaDaContaFixa() {
  grupo('o lancamento diz que veio de conta fixa');
  const a = carregarApp({ hoje: '2026-12-20' });
  a.D.criarRecorrencia({ valorCentavos: 150000, categoria: 'moradia',
    descricao: 'aluguel', diaDoMes: 5, inicioEm: '2026-12-01' });
  // O mesmo aluguel, digitado a mao: o par que precisa ser distinguido.
  a.D.registrar({ tipo: 'gasto', valorCentavos: 150000, categoria: 'moradia',
    descricao: 'aluguel', data: '2026-12-05' });
  a.renderizar();

  const guardados = a.D.estado().lancamentos;
  const idFixa = guardados.find((l) => l.recorrenciaId) || {};
  const idMao = guardados.find((l) => !l.recorrenciaId) || {};
  checar('o mes tem as duas linhas, uma de cada origem',
    idFixa.id !== undefined && idMao.id !== undefined,
    JSON.stringify(guardados.map((l) => l.recorrenciaId)));

  const linha = (id) => a.dom.document.querySelectorAll('.lanc')
    .find((x) => x.dataset.id === String(id));
  checar('a linha da fixa traz a marca',
    /fixa/i.test(todoTexto(linha(idFixa.id))), todoTexto(linha(idFixa.id)));
  checar('e a digitada a mao nao traz',
    !/fixa/i.test(todoTexto(linha(idMao.id))), todoTexto(linha(idMao.id)));

  // E a folha repete em palavras, onde fica o botao de apagar.
  linha(idFixa.id).click();
  checar('a folha da fixa diz de onde o lancamento veio',
    /conta fixa/i.test(limpo(corpoDaFolha(a).innerHTML)),
    limpo(corpoDaFolha(a).innerHTML).slice(0, 140));
  checar('e continua sendo editavel e apagavel',
    a.dom.porId('edit-salvar') !== null && a.dom.porId('edit-apagar') !== null);
  linha(idMao.id).click();
  checar('a folha da digitada a mao nao diz isso',
    !/conta fixa/i.test(limpo(corpoDaFolha(a).innerHTML)),
    limpo(corpoDaFolha(a).innerHTML).slice(0, 140));
}

/* A primeira linha de renderizar() ESCREVE (materializa as fixas) e roda antes
   de qualquer ouvinte ser registrado: uma excecao ali apagava o app inteiro, e
   nem exportar sobrava. As rotas conhecidas estao fechadas por dentro — por
   isso o teste cutuca o acervo vivo, que e o unico jeito de chegar la hoje. O
   valor da rede nao esta na rota conhecida, e sim em sobreviver a proxima. */
function testarRedesenhoSobreviveAMaterializacao() {
  grupo('uma falha ao materializar nao apaga a tela');
  const a = carregarApp({ hoje: '2026-12-20' });
  a.D.registrar({ tipo: 'gasto', valorCentavos: 5000, categoria: 'mercado',
    descricao: 'feira', data: '2026-12-10' });
  // Registro que estoura FORA do try de cada fixa: recorrencias() filtra por
  // `r.ativa` antes do laco.
  a.D.estado().recorrencias.push(null);

  const aviso = console.error;
  console.error = () => {};
  let erro = '';
  try { a.renderizar(); } catch (e) { erro = e.message; } finally { console.error = aviso; }

  checar('o redesenho nao estoura', erro === '', erro);
  checar('e a tela continua mostrando o historico',
    limpo(a.dom.porId('recentes-conteudo').innerHTML).includes('feira'),
    erro || limpo(a.dom.porId('recentes-conteudo').innerHTML).slice(0, 80));
}

function testarFolhaDeEdicao() {
  grupo('tocar num lancamento abre a edicao');
  const a = carregarApp();
  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  const [id] = a.D.registrar({ tipo: 'gasto', valorCentavos: 5000,
    categoria: 'mercado', descricao: 'feira', data: a.isoHoje(), contaId: cc });
  a.renderizar();

  const linha = a.dom.document.querySelector('.lanc');
  checar('a linha existe na tela', linha !== null);
  linha.click();   // click() sobe a arvore E respeita stopPropagation; dispatchEvent nao.
  checar('tocar abre a folha de edicao', a.dom.porId('folha-form').hidden === false);
  checar('o lancamento NAO foi apagado', a.D.obterLancamento(id) !== undefined);
  checar('os campos vem preenchidos',
    a.dom.porId('edit-descricao').value === 'feira'
    && a.dom.porId('edit-categoria').value === 'mercado',
    a.dom.porId('edit-descricao').value);

  // Salvar pela interface.
  a.dom.digitar('edit-descricao', 'feira do mes');
  a.dom.digitar('edit-valor', '70,00');
  a.dom.clicar('edit-salvar');
  checar('salvar grava a descricao', a.D.obterLancamento(id).descricao === 'feira do mes');
  checar('salvar grava o valor', a.D.obterLancamento(id).valorCentavos === 7000,
    String(a.D.obterLancamento(id).valorCentavos));
  checar('a folha fecha ao salvar', a.dom.porId('folha-form').hidden === true);
  checar('a tela refletiu a mudanca',
    limpo(a.dom.porId('recentes-conteudo').innerHTML).includes('feira do mes'));

  // Apagar vive no rodape da folha (o confirm do harness devolve sempre true).
  const b = carregarApp();
  const [idB] = b.D.registrar({ tipo: 'gasto', valorCentavos: 100,
    categoria: 'outros', descricao: 'erro', data: b.isoHoje() });
  b.renderizar();
  b.dom.document.querySelector('.lanc').click();
  checar('o botao apagar existe na folha', b.dom.porId('edit-apagar') !== null);
  b.dom.clicar('edit-apagar');
  checar('apagar pela folha apaga', b.D.obterLancamento(idB) === undefined);
  checar('a folha fecha ao apagar', b.dom.porId('folha-form').hidden === true);

  // A REGRA DO PARCELAMENTO NAO PODE SE PERDER: ou vai o grupo inteiro, ou nada.
  const c = carregarApp();
  const ct = c.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  const parcelas = c.D.registrar({ tipo: 'gasto', valorCentavos: 120000,
    categoria: 'compras', descricao: 'geladeira', data: c.isoHoje(),
    contaId: ct, parcelas: 12 });
  c.renderizar();
  c.dom.document.querySelector('.lanc').click();
  checar('parcela: valor travado', c.dom.porId('edit-valor').disabled === true);
  checar('parcela: data travada', c.dom.porId('edit-data').disabled === true);
  checar('parcela: conta travada', c.dom.porId('edit-conta').disabled === true);
  checar('parcela: descricao livre', !c.dom.porId('edit-descricao').disabled);
  c.dom.clicar('edit-apagar');
  checar('apagar uma parcela leva o grupo inteiro',
    parcelas.every((p) => c.D.obterLancamento(p) === undefined));

  // Transferencia: sem edicao, mas com apagar.
  const confirmacoes = [];
  const d = carregarApp({ confirmar: (t) => { confirmacoes.push(String(t)); return true; } });
  const o = d.D.criarConta({ nome: 'A', tipo: 'corrente' });
  const t = d.D.criarConta({ nome: 'B', tipo: 'poupanca' });
  const idT = d.D.transferir({ valorCentavos: 1000, origemId: o, destinoId: t,
    data: d.isoHoje() });
  d.renderizar();
  d.dom.document.querySelector('.lanc').click();
  checar('transferencia abre a folha', d.dom.porId('folha-form').hidden === false);
  checar('transferencia nao tem salvar', d.dom.porId('edit-salvar') === null);
  checar('transferencia tem apagar', d.dom.porId('edit-apagar') !== null);
  checar('a folha explica por que',
    /não se corrige/i.test(limpo(d.dom.porId('folha-form-corpo').innerHTML)));
  d.dom.clicar('edit-apagar');
  checar('transferencia pode ser apagada', d.D.obterLancamento(idT) === undefined);
  // ROTULOS nao tem chave 'transferencia': sem o caso proprio, a pergunta saia
  // com o slug cru.
  checar('a confirmacao de apagar nao mostra o slug cru',
    /Transferência/.test(confirmacoes.join(' '))
    && !/· transferencia/.test(confirmacoes.join(' ')),
    confirmacoes.join(' '));

  // Foco de revisao 4: apagar um pagamento de fatura reabre a fatura, e a
  // folha precisa avisar antes de confirmar.
  const e = carregarApp();
  const ccE = e.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  const ctE = e.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  e.D.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: '2026-03-05', contaId: ctE });
  const fat = e.D.faturasEmAberto(ctE)[0].faturaEm;
  e.D.pagarFatura(ctE, ccE, fat, e.isoHoje());
  e.renderizar();
  const linhaPag = [...e.dom.document.querySelectorAll('.lanc')]
    .find((x) => todoTexto(x).includes('fatura'));
  checar('o pagamento aparece na lista', linhaPag !== undefined);
  linhaPag.click();
  checar('a folha avisa que a fatura volta a ficar aberta',
    /volta a ficar em aberto/i.test(limpo(e.dom.porId('folha-form-corpo').innerHTML)));
  e.dom.clicar('edit-apagar');
  checar('apagar o pagamento reabre a fatura', e.D.faturaPaga(ctE, fat) === false);

  // Nao regrediu: o botao Pagar continua sendo Pagar, nao edicao.
  const f = carregarApp({ hoje: '2026-03-08' });
  const ctF = f.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  f.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  f.D.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: f.isoHoje(), contaId: ctF });
  f.renderizar();
  const pagar = f.dom.document.querySelector('.btn-pagar');
  checar('o botao Pagar existe', pagar !== null);
  if (pagar) pagar.click();
  /* O que isto prende e a AMARRACAO do botao Pagar: clique nele abre a folha
     de pagamento. Nao prende guarda nenhuma contra a folha de edicao, porque o
     Pagar nao fica dentro de uma `.lanc` e o ouvinte da linha nem o encontra. */
  checar('o botao Pagar ainda abre o pagamento',
    f.dom.porId('pagar-confirmar') !== null
    && f.dom.porId('folha-form-titulo').textContent === 'Pagar fatura',
    f.dom.porId('folha-form-titulo').textContent);
}

/* Abre a folha pela linha que mostra esta descricao. */
function abrirLinha(a, texto) {
  const linha = a.dom.document.querySelectorAll('.lanc')
    .find((x) => todoTexto(x).includes(texto));
  if (!linha) throw new Error(`não achei a linha "${texto}"`);
  linha.click();
}
const todoTexto = (el) => [el.textContent, ...el.filhos.map(todoTexto)].join(' ');

/* Anota o que a folha manda para o editar, sem mudar o que ele faz. */
function espiarEditar(a) {
  const chamadas = [];
  const original = a.D.editar;
  a.D.editar = (id, campos) => {
    chamadas.push(Object.keys(campos).sort().join(','));
    return original(id, campos);
  };
  return chamadas;
}

const copia = (a, id) => JSON.stringify(a.D.obterLancamento(id));
const erroDaFolha = (a) => {
  const el = a.dom.porId('edit-erro');
  return el && !el.hidden ? el.textContent : '';
};

function testarSalvarSoOQueMudou() {
  grupo('a folha manda so o que a pessoa mudou');
  const a = carregarApp({ hoje: '2026-03-20' });
  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  const ct = a.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  const [id] = a.D.registrar({ tipo: 'gasto', valorCentavos: 123456,
    categoria: 'lazer', descricao: 'TV 55" da sala & suporte', data: '2026-03-19',
    contaId: cc });
  a.renderizar();
  const chamadas = espiarEditar(a);

  abrirLinha(a, 'TV 55');
  checar('aspas na descricao chegam inteiras ao campo',
    a.dom.porId('edit-descricao').value === 'TV 55" da sala & suporte',
    a.dom.porId('edit-descricao').value);
  checar('valor vem em reais com virgula',
    a.dom.porId('edit-valor').value === '1234,56', a.dom.porId('edit-valor').value);
  checar('data vem preenchida', a.dom.porId('edit-data').value === '2026-03-19');
  checar('conta vem marcada', a.dom.porId('edit-conta').value === String(cc),
    a.dom.porId('edit-conta').value);
  a.dom.digitar('edit-categoria', 'compras');
  a.dom.clicar('edit-salvar');
  checar('mudar a categoria manda so a categoria', chamadas[0] === 'categoria',
    chamadas[0]);

  abrirLinha(a, 'TV 55');
  a.dom.digitar('edit-conta', String(ct));
  a.dom.clicar('edit-salvar');
  checar('trocar para o cartao grava o id da conta como numero',
    a.D.obterLancamento(id).contaId === ct);
  checar('e a compra entra na fatura',
    a.D.obterLancamento(id).faturaEm === '2026-04-17',
    String(a.D.obterLancamento(id).faturaEm));

  abrirLinha(a, 'TV 55');
  a.dom.digitar('edit-conta', '');
  a.dom.digitar('edit-data', '2026-03-02');
  a.dom.clicar('edit-salvar');
  checar('"sem conta" limpa a conta', a.D.obterLancamento(id).contaId === null);
  checar('a data nova e gravada', a.D.obterLancamento(id).data === '2026-03-02');
}

function testarRecusasNaFolha() {
  grupo('recusa diz o motivo e nao grava nada');
  const a = carregarApp({ hoje: '2026-03-20' });
  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  const ct = a.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  a.D.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: '2026-03-05', contaId: ct });
  a.D.pagarFatura(ct, cc, '2026-03-17', '2026-03-17');
  const [id] = a.D.registrar({ tipo: 'gasto', valorCentavos: 3000,
    categoria: 'mercado', descricao: 'feira', data: '2026-03-15', contaId: ct });
  a.renderizar();

  abrirLinha(a, 'feira');
  a.dom.digitar('edit-descricao', 'outra coisa');
  a.dom.digitar('edit-data', '2026-03-04');    // cai na fatura ja paga
  a.dom.clicar('edit-salvar');
  checar('mover para fatura paga agora reabre',
    a.D.obterLancamento(id).faturaEm === '2026-03-17'
    && a.D.restanteDaFatura(ct, '2026-03-17') === 3000, erroDaFolha(a));

  abrirLinha(a, 'outra coisa');
  const depois = copia(a, id);
  for (const ruim of ['0', '', 'abc']) {
    a.dom.digitar('edit-valor', ruim);
    a.dom.clicar('edit-salvar');
    checar(`valor "${ruim}" e recusado em portugues`,
      /valor maior que zero/.test(erroDaFolha(a))
      && copia(a, id) === depois, erroDaFolha(a));
  }
}

function testarFaturaPagaNaFolha() {
  grupo('compra de fatura ja paga: data e conta travadas, valor so sobe');
  const a = carregarApp({ hoje: '2026-03-20' });
  const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  const ct = a.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  const [id] = a.D.registrar({ tipo: 'gasto', valorCentavos: 20000,
    categoria: 'compras', descricao: 'tenis', data: '2026-03-05', contaId: ct });
  a.D.pagarFatura(ct, cc, '2026-03-17', '2026-03-17');
  a.renderizar();
  const chamadas = espiarEditar(a);

  abrirLinha(a, 'tenis');
  checar('fatura paga: data e conta travados, valor nao',
    a.dom.porId('edit-data').disabled === true
    && a.dom.porId('edit-conta').disabled === true
    && a.dom.porId('edit-valor').disabled !== true);
  checar('a folha diz que a fatura ja foi paga',
    /fatura já foi paga.*apague o pagamento/.test(
      limpo(a.dom.porId('folha-form-corpo').innerHTML).replace(/\s+/g, ' ')));
  a.dom.digitar('edit-descricao', 'tenis azul');
  a.dom.digitar('edit-categoria', 'lazer');
  a.dom.clicar('edit-salvar');
  checar('fatura paga: descricao e categoria gravam',
    a.D.obterLancamento(id).descricao === 'tenis azul'
    && a.D.obterLancamento(id).categoria === 'lazer', erroDaFolha(a));
  checar('e so essas duas chaves saem da folha',
    chamadas[0] === 'categoria,descricao', chamadas[0]);

  abrirLinha(a, 'tenis azul');
  const antes = copia(a, id);
  a.dom.digitar('edit-valor', '199,99');
  a.dom.clicar('edit-salvar');
  checar('fatura paga: baixar o valor e recusado',
    /apague o pagamento/.test(erroDaFolha(a)) && copia(a, id) === antes,
    erroDaFolha(a));
  checar('a folha continua aberta na recusa',
    a.dom.porId('folha-form').hidden === false);

  // Data e conta estao travadas na folha; a recusa de verdade e a do editar.
  const motivo = (campos) => {
    try { a.D.editar(id, campos); return ''; } catch (e) { return e.message; }
  };
  checar('fatura paga: mudar para outro vencimento e recusado',
    /apague o pagamento/.test(motivo({ data: '2026-03-15' }))
    && copia(a, id) === antes, copia(a, id));
  checar('fatura paga: mudar a conta e recusado',
    /apague o pagamento/.test(motivo({ contaId: cc }))
    && copia(a, id) === antes, copia(a, id));

  a.dom.digitar('edit-valor', '250,00');
  a.dom.clicar('edit-salvar');
  checar('fatura paga: aumentar o valor agora reabre',
    a.D.obterLancamento(id).valorCentavos === 25000
    && a.D.restanteDaFatura(ct, '2026-03-17') === 5000, erroDaFolha(a));
}

function testarParcelaNaFolha() {
  grupo('parcela: salvar e cancelar');
  let resposta = false;
  const perguntas = [];
  const a = carregarApp({ hoje: '2026-03-05',
    confirmar: (t) => { perguntas.push(t); return resposta; } });
  const ct = a.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  const ids = a.D.registrar({ tipo: 'gasto', valorCentavos: 120000,
    categoria: 'compras', descricao: 'geladeira', data: '2026-03-05',
    contaId: ct, parcelas: 12 });
  a.renderizar();
  const chamadas = espiarEditar(a);

  abrirLinha(a, 'geladeira');
  checar('a folha diz por que esta travado',
    /parcela/i.test(limpo(a.dom.porId('folha-form-corpo').innerHTML)));
  a.dom.digitar('edit-descricao', 'geladeira nova');
  a.dom.digitar('edit-categoria', 'moradia');
  // Campo travado nao e lido, mesmo que o valor dele mude por fora.
  a.dom.porId('edit-valor').value = '1,00';
  a.dom.clicar('edit-salvar');
  checar('parcela grava descricao e categoria',
    a.D.obterLancamento(ids[0]).descricao === 'geladeira nova'
    && a.D.obterLancamento(ids[0]).categoria === 'moradia', erroDaFolha(a));
  checar('sem mandar as outras chaves', chamadas[0] === 'categoria,descricao',
    chamadas[0]);

  abrirLinha(a, 'geladeira nova');
  a.dom.clicar('edit-apagar');
  checar('a pergunta fala do parcelamento inteiro',
    /parcelamento inteiro.*12 parcelas/.test(perguntas[0] || ''), perguntas[0]);
  checar('cancelar nao apaga', a.D.estado().lancamentos.length === 12);
  checar('cancelar deixa a folha aberta', a.dom.porId('folha-form').hidden === false);

  // No navegador o dedo pode cair no icone, e o alvo do evento e o svg.
  resposta = true;
  a.dom.porId('edit-apagar').querySelector('svg').click();
  checar('tocar no icone do botao tambem apaga', a.D.estado().lancamentos.length === 0);
  checar('e a folha fecha ao apagar o parcelamento',
    a.dom.porId('folha-form').hidden === true);
}

function testarCategoriasDaFolha() {
  grupo('as categorias acompanham o tipo');
  const a = carregarApp({ hoje: '2026-03-20' });
  a.D.registrar({ tipo: 'receita', valorCentavos: 300000, categoria: 'salario',
    descricao: 'holerite', data: '2026-03-05' });
  // Categoria que a lista nao conhece (backup): salvar nao pode troca-la.
  const [id] = a.D.registrar({ tipo: 'gasto', valorCentavos: 500,
    categoria: 'pets', descricao: 'racao', data: '2026-03-06' });
  a.renderizar();

  abrirLinha(a, 'holerite');
  const opcoes = a.dom.porId('edit-categoria').querySelectorAll('option')
    .map((o) => o.getAttribute('value'));
  checar('receita oferece categorias de receita',
    opcoes.includes('freelance') && !opcoes.includes('mercado'), String(opcoes));
  checar('com a atual marcada', a.dom.porId('edit-categoria').value === 'salario');

  abrirLinha(a, 'racao');
  checar('categoria desconhecida continua marcada',
    a.dom.porId('edit-categoria').value === 'pets',
    a.dom.porId('edit-categoria').value);
  a.dom.clicar('edit-salvar');
  // Recusado, a folha ficaria aberta com a categoria igualmente intacta.
  checar('salvar sem mexer fecha a folha', a.dom.porId('folha-form').hidden === true,
    erroDaFolha(a));
  checar('e preserva a categoria', a.D.obterLancamento(id).categoria === 'pets');
}

function testarContaSemIdNaEdicao() {
  grupo('editar para uma conta de backup sem id');
  /* O terceiro membro da familia: `id: ''` vira null no saneamento, e cai na
     mesma guarda — sem isso o <option value=""> seria igual ao "sem conta" e a
     escolha da pessoa viraria "sem conta" em silencio. */
  for (const [caso, extra] of [['sem id', {}], ['id null', { id: null }],
    ['id vazio', { id: '' }]]) {
    const a = carregarApp({ hoje: '2026-03-20' });
    a.D.substituir({ versao: 3, orcamentos: [], recorrencias: [],
      contas: [{ ...extra, nome: 'Antiga', tipo: 'corrente',
        saldoInicialCentavos: 0 }],
      lancamentos: [{ id: 1, tipo: 'gasto', valorCentavos: 500,
        categoria: 'outros', descricao: 'torto', data: '2026-03-06',
        contaId: null }] });
    a.renderizar();
    const antes = copia(a, 1);

    abrirLinha(a, 'torto');
    a.dom.digitar('edit-descricao', 'outra');
    a.dom.digitar('edit-conta',
      a.dom.porId('edit-conta').querySelectorAll('option')[1].value);
    a.dom.clicar('edit-salvar');
    checar(`${caso}: o erro fala da conta`, /conta veio com defeito/.test(erroDaFolha(a)),
      erroDaFolha(a));
    checar(`${caso}: nada e gravado e a folha fica`,
      copia(a, 1) === antes && a.dom.porId('folha-form').hidden === false, copia(a, 1));
  }
}

function testarIdComAspasNaLinha() {
  grupo('lancamento de id com aspas abre e apaga');
  const a = carregarApp({ hoje: '2026-03-20' });
  // O saneamento não mexe no id: backup editado traz texto com aspas.
  a.D.substituir({ versao: 3, contas: [], orcamentos: [], recorrencias: [],
    lancamentos: [{ id: 'x"y', tipo: 'gasto', valorCentavos: 500,
      categoria: 'outros', descricao: 'torto', data: '2026-03-06', contaId: null }] });
  a.renderizar();

  abrirLinha(a, 'torto');
  checar('tocar na linha abre a folha com o lancamento',
    a.dom.porId('edit-descricao') !== null
    && a.dom.porId('edit-descricao').value === 'torto');
  const apagar = a.dom.porId('edit-apagar');
  if (apagar) apagar.click();
  checar('e o Apagar do rodape o remove', a.D.estado().lancamentos.length === 0,
    String(a.D.estado().lancamentos.length));
}

function testarTransferencia() {
  grupo('transferir entre contas');

  // Com menos de duas contas, o botao nao aparece.
  const vazio = carregarApp();
  vazio.abrirFolha();
  checar('sem contas o botao fica escondido',
    vazio.dom.porId('btn-transferir').hidden === true);
  vazio.D.criarConta({ nome: 'So uma', tipo: 'corrente' });
  vazio.fecharFolha();
  vazio.abrirFolha();
  checar('com uma conta ainda fica escondido',
    vazio.dom.porId('btn-transferir').hidden === true);

  const a = carregarApp();
  const o = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente',
    saldoInicialCentavos: 100000 });
  const d = a.D.criarConta({ nome: 'Caixa', tipo: 'poupanca' });
  a.abrirFolha();
  checar('com duas contas o botao aparece',
    a.dom.porId('btn-transferir').hidden === false);

  a.D.arquivarConta(d);
  a.fecharFolha();
  a.abrirFolha();
  checar('arquivada uma das duas, o botao volta a sumir',
    a.dom.porId('btn-transferir').hidden === true);
  a.D.estado().contas.find((x) => x.id === d).arquivada = false;
  a.fecharFolha();
  a.abrirFolha();

  a.dom.clicar('btn-transferir');
  checar('a folha do + fecha e o veu continua',
    a.dom.porId('folha').hidden === true && a.dom.porId('veu').hidden === false);
  checar('abre a folha de transferencia', a.dom.porId('folha-form').hidden === false);
  checar('tem origem e destino', a.dom.porId('transf-origem') !== null
    && a.dom.porId('transf-destino') !== null);
  checar('o erro da transferencia e anunciado por leitor de tela',
    a.dom.porId('transf-erro').getAttribute('role') === 'alert',
    String(a.dom.porId('transf-erro').getAttribute('role')));

  a.dom.digitar('transf-origem', String(o));
  a.dom.digitar('transf-destino', String(d));
  a.dom.digitar('transf-valor', '250,00');
  a.dom.clicar('transf-confirmar');

  const t = a.D.estado().lancamentos.find((l) => l.tipo === 'transferencia');
  checar('a transferencia foi criada', t !== undefined);
  checar('valor em centavos', t && t.valorCentavos === 25000, t && String(t.valorCentavos));
  checar('origem e destino gravados',
    t && String(t.contaId) === String(o) && String(t.contaDestinoId) === String(d));
  checar('os ids vao como estao na conta, nao como texto do select',
    t && t.contaId === o && t.contaDestinoId === d);
  checar('a data e a de hoje', t && t.data === a.isoHoje(), t && t.data);
  checar('saldo da origem caiu', a.D.saldoConta(o) === 75000, String(a.D.saldoConta(o)));
  checar('saldo do destino subiu', a.D.saldoConta(d) === 25000, String(a.D.saldoConta(d)));
  checar('a folha fecha', a.dom.porId('folha-form').hidden === true);
  checar('aparece na lista',
    limpo(a.dom.porId('recentes-conteudo').innerHTML).toLowerCase().includes('transfer'));

  // Nao polui o resumo: transferencia nao e gasto nem receita.
  const [i, f] = ['2000-01-01', '2100-01-01'];
  checar('nao conta como gasto', a.D.total('gasto', i, f) === 0,
    String(a.D.total('gasto', i, f)));
  checar('nao conta como receita', a.D.total('receita', i, f) === 0);

  // Mesma conta dos dois lados e recusado, com erro na tela.
  const b = carregarApp();
  const b1 = b.D.criarConta({ nome: 'A', tipo: 'corrente' });
  b.D.criarConta({ nome: 'B', tipo: 'poupanca' });
  b.abrirFolha();
  b.dom.clicar('btn-transferir');
  b.dom.digitar('transf-origem', String(b1));
  b.dom.digitar('transf-destino', String(b1));
  b.dom.digitar('transf-valor', '10');
  b.dom.clicar('transf-confirmar');
  checar('mesma conta nao transfere',
    b.D.estado().lancamentos.filter((l) => l.tipo === 'transferencia').length === 0);
  checar('o erro aparece', b.dom.porId('transf-erro').hidden === false);
  checar('o erro diz o motivo',
    /mesma conta/.test(b.dom.porId('transf-erro').textContent),
    b.dom.porId('transf-erro').textContent);

  // Valor vazio nao transfere. O destino volta a ser outra conta: com a mesma
  // dos dois lados, a recusa viria por isso e o valor nem seria testado.
  b.dom.digitar('transf-destino',
    String(b.D.contas().find((x) => x.id !== b1).id));
  b.dom.digitar('transf-valor', '');
  b.dom.clicar('transf-confirmar');
  checar('valor vazio nao transfere',
    b.D.estado().lancamentos.filter((l) => l.tipo === 'transferencia').length === 0);
  checar('o erro do valor e dito em portugues',
    /maior que zero/.test(b.dom.porId('transf-erro').textContent),
    b.dom.porId('transf-erro').textContent);

  // O mesmo leitor de valor das outras folhas, com milhar e descricao.
  b.dom.digitar('transf-valor', '1.000,50');
  b.dom.digitar('transf-descricao', '  reserva  ');
  b.dom.clicar('transf-confirmar');
  const tb = b.D.estado().lancamentos.find((l) => l.tipo === 'transferencia');
  checar('valor com milhar vira centavos', tb && tb.valorCentavos === 100050,
    tb && String(tb.valorCentavos));
  checar('a descricao vai aparada', tb && tb.descricao === 'reserva',
    tb && tb.descricao);

  // Foco de revisao 5: transferir PARA um cartao nao pode quitar fatura.
  const c = carregarApp();
  const ccC = c.D.criarConta({ nome: 'Nubank', tipo: 'corrente',
    saldoInicialCentavos: 100000 });
  const ctC = c.D.criarConta({ nome: 'Amex', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  c.D.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: '2026-03-05', contaId: ctC });
  const fatC = c.D.faturasEmAberto(ctC)[0].faturaEm;
  c.abrirFolha();
  c.dom.clicar('btn-transferir');
  const aviso = () => c.dom.porId('transf-aviso');
  checar('a origem padrao nao e o cartao',
    c.dom.porId('transf-origem').value === String(ccC));
  checar('destino cartao ja abre com o aviso',
    c.dom.porId('transf-destino').value === String(ctC)
    && aviso() !== null && aviso().hidden === false);
  c.dom.digitar('transf-destino', String(ccC));
  checar('destino que nao e cartao esconde o aviso', aviso().hidden === true);
  c.dom.digitar('transf-origem', String(ccC));
  c.dom.digitar('transf-destino', String(ctC));
  checar('voltar ao cartao mostra o aviso', aviso().hidden === false);
  c.dom.digitar('transf-valor', '200,00');
  c.dom.clicar('transf-confirmar');
  checar('a transferencia para o cartao foi criada',
    c.D.estado().lancamentos.some((l) => l.tipo === 'transferencia'));
  checar('transferir para cartao NAO quita a fatura',
    c.D.faturaPaga(ctC, fatC) === false);
  checar('a fatura continua em aberto',
    c.D.faturasEmAberto(ctC).some((x) => x.faturaEm === fatC));
}

function testarContasTortasNaTransferencia() {
  grupo('transferir com contas tortas do backup');

  /* O caminho e o do importar: o app ja esta aberto quando o backup entra.
     substituir() grava o null como veio. */
  const a = carregarApp();
  a.D.substituir({ versao: 3, lancamentos: [], orcamentos: [], recorrencias: [],
    contas: [null,
      { id: 1, nome: 'A', tipo: 'corrente', saldoInicialCentavos: 0 },
      { id: 2, nome: 'B', tipo: 'poupanca', saldoInicialCentavos: 0 }] });
  let erro = '';
  try { a.dom.clicar('fab'); } catch (e) { erro = e.message; }
  checar('com conta null o + abre sem estourar', erro === ''
    && a.dom.porId('folha').hidden === false, erro);
  checar('e a grade e montada',
    a.dom.porId('grade-categorias').filhos.length === 11);
  checar('duas contas usaveis: o botao aparece',
    a.dom.porId('btn-transferir').hidden === false);
  try { a.dom.clicar('btn-transferir'); } catch (e) { erro = e.message; }
  checar('e a folha de transferencia abre', erro === ''
    && a.dom.porId('transf-origem') !== null, erro);

  const b = carregarApp();
  b.D.substituir({ versao: 3, lancamentos: [], orcamentos: [], recorrencias: [],
    contas: [null, { id: 1, nome: 'A', tipo: 'corrente' },
      { nome: 'Sem id', tipo: 'corrente' }] });
  erro = '';
  try { b.dom.clicar('fab'); } catch (e) { erro = e.message; }
  checar('null e conta sem id nao contam como conta usavel', erro === ''
    && b.dom.porId('btn-transferir').hidden === true, erro);

  // Id com aspas: o atributo nao pode cortar o value da opcao.
  const c = carregarApp();
  c.D.substituir({ versao: 3, lancamentos: [], orcamentos: [], recorrencias: [],
    contas: [
      { id: 'x"1', nome: 'A', tipo: 'corrente', saldoInicialCentavos: 0 },
      { id: 'y"2', nome: 'B', tipo: 'poupanca', saldoInicialCentavos: 0 }] });
  c.abrirFolha();
  c.dom.clicar('btn-transferir');
  c.dom.digitar('transf-valor', '10');
  c.dom.clicar('transf-confirmar');
  const t = c.D.estado().lancamentos[0];
  checar('conta de id com aspas transfere',
    t !== undefined && t.contaId === 'x"1' && t.contaDestinoId === 'y"2',
    t ? `${t.contaId} ${t.contaDestinoId}` : c.dom.porId('transf-erro').textContent);
}

// ---------------------------------------------------------------------------

/* navigator.storage de mentira. Cada campo vira um método; campo omitido é
   método ausente. Um Error no lugar do valor faz a promessa rejeitar. */
function storageFalso(respostas) {
  const api = { chamadas: [] };
  for (const [metodo, valor] of Object.entries(respostas)) {
    api[metodo] = () => {
      api.chamadas.push(metodo);
      return valor instanceof Error ? Promise.reject(valor) : Promise.resolve(valor);
    };
  }
  return api;
}

/* setImmediate é o do node, não o setTimeout mudo que o app recebe: deixa as
   promessas soltas do app terminarem antes da checagem. */
const assentar = () => new Promise((r) => setImmediate(r));

/* Rejeição vira valor, para aparecer como FALHA com nome e não como pilha. */
const colher = (promessa) => promessa.catch((e) => 'estourou: ' + e.message);

/* Abre a folha pelo mesmo toque do dedo e devolve o que a pessoa lê nela. */
async function folhaDeArmazenamento(a) {
  a.dom.clicar('menu-btn');
  a.dom.clicar('armazenamento');
  await assentar();
  return limpo(a.dom.porId('saude-armazenamento').innerHTML);
}

async function testarPersistencia() {
  grupo('pedir persistencia ao navegador');

  let semApi = null;
  let detalhe = '';
  try { semApi = carregarApp(); } catch (e) { detalhe = e.message; }
  checar('sem Storage API o app carrega mesmo assim', semApi !== null, detalhe);
  if (!semApi) return;
  let r = await colher(semApi.pedirPersistencia());
  checar('sem Storage API persist devolve false', r === false, String(r));

  // A carga não toca na Storage API: nada ali usa a resposta, e persist() abre
  // diálogo no Firefox de quem ainda não tem nada a proteger. O assentar() pega
  // também a chamada feita depois de um await.
  const naCarga = storageFalso({ persisted: false, persist: true, estimate: {} });
  const c = carregarApp({ storage: naCarga });
  await assentar();
  checar('a carga nao faz chamada nenhuma a Storage API',
    naCarga.chamadas.length === 0, naCarga.chamadas.join());

  naCarga.chamadas.length = 0;
  await folhaDeArmazenamento(c);
  checar('abrir a folha nao pede persistencia',
    naCarga.chamadas.length > 0 && !naCarga.chamadas.includes('persist'),
    naCarga.chamadas.join());

  naCarga.chamadas.length = 0;
  c.dom.clicar('proteger-dados');
  await assentar();
  checar('tocar no botao pede persistencia uma vez',
    naCarga.chamadas.filter((x) => x === 'persist').length === 1,
    naCarga.chamadas.join());

  const jaTem = storageFalso({ persisted: true, persist: false });
  r = await colher(carregarApp({ storage: jaTem }).pedirPersistencia());
  checar('quem ja e persistido nao pede de novo',
    r === true && !jaTem.chamadas.includes('persist'), r + ' ' + jaTem.chamadas.join());

  r = await colher(carregarApp({
    storage: storageFalso({ persisted: new Error('x'), persist: true }),
  }).pedirPersistencia());
  checar('persisted que rejeita nao impede o pedido', r === true, String(r));

  r = await colher(carregarApp({ storage: storageFalso({ persist: true }) })
    .pedirPersistencia());
  checar('persist concedido devolve true', r === true, String(r));

  r = await colher(carregarApp({ storage: storageFalso({ persist: false }) })
    .pedirPersistencia());
  checar('persist recusado devolve false', r === false, String(r));

  r = await colher(carregarApp({
    storage: storageFalso({ persist: new Error('negado') }),
  }).pedirPersistencia());
  checar('persist que rejeita devolve false em vez de estourar', r === false, String(r));

}

async function testarSaudeDoArmazenamento() {
  grupo('saude do armazenamento');
  /* Acento de propósito: em bytes dá mais que em caracteres, e o tamanho
     precisa ser o primeiro. Grande o bastante para não arredondar em 1 KB. */
  const encher = (a) => {
    const conta = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
    for (let i = 0; i < 20; i++) {
      a.D.registrar({ tipo: 'gasto', valorCentavos: 100, categoria: 'lazer',
        descricao: 'ção'.repeat(100), data: a.isoHoje(), contaId: conta });
    }
    return a;
  };
  const gravado = (guarda) => Buffer.byteLength(guarda.getItem('financebot.dados.v1'));

  let guarda = armazenamentoFalso();
  let s = await colher(encher(carregarApp({ armazenamento: guarda }))
    .saudeDoArmazenamento());
  checar('sem Storage API a saude diz nao persistido e mede o acervo assim mesmo',
    s.persistido === false && s.tamanho === gravado(guarda), JSON.stringify(s));

  s = await colher(carregarApp({ storage: storageFalso({ persisted: true }) })
    .saudeDoArmazenamento());
  checar('com a API a saude repassa persistido', s.persistido === true, JSON.stringify(s));

  s = await colher(carregarApp({ storage: storageFalso({ persisted: new Error('x') }) })
    .saudeDoArmazenamento());
  checar('persisted que rejeita vira nao persistido', s.persistido === false,
    JSON.stringify(s));

  grupo('folha de armazenamento');
  const abrir = async (respostas, opcoes = {}) => {
    const a = carregarApp({ ...opcoes,
      ...(respostas ? { storage: storageFalso(respostas) } : {}) });
    const texto = await folhaDeArmazenamento(a);
    return { a, texto };
  };

  let { a, texto } = await abrir({ persisted: true, persist: true });
  checar('o item do menu abre a folha e fecha o menu',
    a.dom.porId('folha-form').hidden === false && a.dom.porId('menu').hidden === true);
  checar('persistido a folha diz do que protege: falta de espaco',
    texto.startsWith('Protegido contra falta de espaço.'), texto);
  checar('persistido nao oferece o botao de proteger',
    texto !== '' && a.dom.porId('proteger-dados') === null);
  checar('persistido no navegador ainda avisa dos 7 dias e manda exportar antes',
    /Aberto no navegador\..*7 dias.*Instalar.*exporte uma cópia/.test(texto), texto);
  const persistido = texto;

  ({ a, texto } = await abrir({ persisted: false, persist: false }));
  checar('nao persistido a folha diz que o navegador pode apagar',
    /^Sem proteção contra falta de espaço\..*pode apagar/.test(texto), texto);
  checar('nao persistido oferece o botao de proteger',
    a.dom.porId('proteger-dados') !== null);
  if (a.dom.porId('proteger-dados') === null) return;
  const semProtecao = texto;

  /* Leitor de tela só anuncia o que muda dentro de uma região que já existia:
     o nó tem que estar lá, vazio, antes do toque, e ser o mesmo depois. */
  const recusa = a.dom.porId('saude-recusa');
  checar('a regiao da recusa existe vazia antes do toque',
    recusa !== null && recusa.getAttribute('role') === 'status'
    && recusa.textContent === '', recusa && recusa.textContent);
  a.dom.clicar('proteger-dados');
  await assentar();
  checar('pedido recusado aparece na mesma regiao, que o leitor de tela anuncia',
    recusa !== null && a.dom.porId('saude-recusa') === recusa
    && /não concedeu/.test(recusa.textContent), recusa && recusa.textContent);

  // O navegador concede: a folha passa a mostrar a proteção sem reabrir.
  let concedido = false;
  a = carregarApp({ storage: {
    persisted: async () => concedido,
    persist: async () => { concedido = true; return true; },
  } });
  await folhaDeArmazenamento(a);
  a.dom.clicar('proteger-dados');
  await assentar();
  texto = limpo(a.dom.porId('saude-armazenamento').innerHTML);
  checar('pedido concedido atualiza a folha',
    texto.startsWith('Protegido')
    && a.dom.porId('saude-recusa').textContent === '', texto);

  ({ a, texto } = await abrir({ persisted: false }));
  checar('sem nada lancado a folha nao fala em tamanho',
    texto.startsWith('Sem proteção') && !/ocupam/.test(texto), texto);

  ({ a, texto } = await abrir(null));
  checar('sem Storage API a folha abre sem botao que nao faria nada',
    texto.startsWith('Sem proteção') && a.dom.porId('proteger-dados') === null, texto);

  const instalado = (await abrir({ persisted: false }, { instalado: true })).texto;
  checar('instalado a folha diz que a regra dos 7 dias nao se aplica',
    /App instalado\..*7 dias.*não se aplica/.test(instalado)
    && !/Aberto no navegador/.test(instalado), instalado);

  const todos = [persistido, semProtecao, instalado];
  checar('a folha nunca diz garantido sem ressalva',
    todos.every((t) => t !== '' && !/garantid/i.test(t)), JSON.stringify(todos));

  // O número é o do acervo. O estimate() ignora localStorage e não entra.
  guarda = armazenamentoFalso();
  const api = storageFalso({ persisted: false,
    estimate: { usage: 999 * 1024 * 1024, quota: 2048 * 1024 * 1024 } });
  a = encher(carregarApp({ armazenamento: guarda, storage: api }));
  texto = await folhaDeArmazenamento(a);
  const kb = Math.ceil(gravado(guarda) / 1024);
  checar('a folha mostra o tamanho do acervo',
    kb > 1 && texto.includes(`ocupam ${kb} KB neste aparelho`), kb + ' | ' + texto);
  checar('a folha nao usa o estimate do navegador',
    !api.chamadas.includes('estimate') && !/MB|%/.test(texto), texto);

  // O navegador demora e a pessoa já foi para outra folha.
  let soltar;
  const b = carregarApp({ storage: {
    persisted: () => new Promise((r2) => { soltar = r2; }),
  } });
  b.dom.clicar('menu-btn');
  b.dom.clicar('armazenamento');
  b.dom.clicar('menu-btn');
  b.dom.clicar('orcamentos');
  soltar(true);
  await assentar();
  checar('resposta atrasada nao toma a folha aberta depois',
    b.dom.porId('folha-form-titulo').textContent === 'Orçamentos do mês',
    b.dom.porId('folha-form-titulo').textContent);
}

/* Um lançamento pela frase, o mesmo caminho do botão de enviar. */
function lancarPelaFrase(a, frase = 'gastei 45 no mercado') {
  a.dom.clicar('fab');
  a.dom.digitar('entrada', frase);
  a.dom.porId('form').dispatchEvent('submit');
}

/* Um aparelho que já tem um lançamento, na data pedida. */
function aparelhoComDado(data = '2026-03-10') {
  const guarda = armazenamentoFalso();
  carregarApp({ hoje: data, armazenamento: guarda }).D.registrar({ tipo: 'gasto',
    valorCentavos: 4500, categoria: 'mercado', descricao: 'x', data, contaId: null });
  return guarda;
}

async function testarAvisoDeArmazenamento() {
  grupo('barra de aviso');
  const barra = (a) => a.dom.porId('aviso-armazenamento');

  let a = carregarApp();
  checar('a barra existe no index.html', barra(a) !== null);
  if (!barra(a)) return;
  checar('sem lancamento nenhum a barra nao aparece',
    barra(a).hidden === true && a.temLancamentos() === false);
  a.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  a.renderizar();
  checar('conta cadastrada sem lancamento nao faz a barra aparecer',
    barra(a).hidden === true);
  lancarPelaFrase(a);
  checar('depois do primeiro lancamento a barra aparece',
    barra(a).hidden === false && a.temLancamentos() === true);
  a.dom.clicar('menu-btn');
  a.dom.clicar('apagar-tudo');
  checar('apagado tudo a barra some de novo', barra(a).hidden === true);

  const texto = a.dom.porId('aviso-armazenamento-texto').textContent.replace(/\s+/g, ' ');
  checar('a barra nomeia a consequencia, nao o procedimento',
    /apagar|apagá-los/i.test(texto) && !/^Para instalar/.test(texto), texto);

  a = carregarApp({ hoje: '2026-05-20', armazenamento: aparelhoComDado() });
  checar('com dado de outro mes a barra aparece num mes vazio', barra(a).hidden === false);
  a.dom.clicar('mes-ant');
  checar('e continua ao navegar para outro mes vazio', barra(a).hidden === false);

  a = carregarApp({ armazenamento: aparelhoComDado(), instalado: true });
  checar('no app instalado a barra nunca aparece',
    barra(a).hidden === true && a.temLancamentos() === true);

  grupo('a acao da barra');
  /* Os dados já estão lá na carga, com a barra à vista: nem assim a carga
     pergunta coisa alguma ao navegador. */
  let api = storageFalso({ persisted: false, persist: true });
  a = carregarApp({ armazenamento: aparelhoComDado(), storage: api });
  await assentar();
  checar('mostrar a barra nao toca na Storage API',
    barra(a).hidden === false && api.chamadas.length === 0, api.chamadas.join());
  a.dom.clicar('aviso-armazenamento-acao');
  await assentar();
  const pediu = () => api.chamadas.filter((x) => x === 'persist').length;
  checar('a acao da barra pede persistencia', pediu() === 1, api.chamadas.join());

  api = storageFalso({ persisted: true, persist: true });
  a = carregarApp({ armazenamento: aparelhoComDado(), storage: api });
  a.dom.clicar('aviso-armazenamento-acao');
  await assentar();
  checar('e nao repergunta a quem ja tem',
    api.chamadas.includes('persisted') && pediu() === 0, api.chamadas.join());

  /* No iPhone não há pedido de instalação: a ação mostra o caminho. */
  a = carregarApp({ armazenamento: aparelhoComDado(), userAgent: 'iPhone' });
  const como = a.dom.porId('aviso-armazenamento-como');
  checar('a regiao da instrucao existe vazia antes do toque',
    como !== null && como.getAttribute('role') === 'status' && como.textContent === '',
    como && como.textContent);
  a.dom.clicar('aviso-armazenamento-acao');
  checar('no iPhone a acao explica o Compartilhar na mesma regiao',
    a.dom.porId('aviso-armazenamento-como') === como
    && /Compartilhar.*Tela de Início/.test(como.textContent), como.textContent);
  /* A Tarefa 3 trocou "exporte uma cópia pelo menu" pelo backup que o próprio
     toque pede: mandar fazer à mão o primeiro passo que o app acabou de dar é
     instrução errada. (A saída manual continua na frase, mas como PLANO B,
     para o caso de o navegador recusar o download.) */
  checar('e aponta o backup que o app pediu, em vez de so mandar exportar',
    /cópia dos seus dados/.test(como.textContent)
    && !/exporte uma cópia/.test(como.textContent), como.textContent);

  /* No Android o navegador entrega o pedido de instalação. */
  api = storageFalso({ persisted: false, persist: true });
  a = carregarApp({ armazenamento: aparelhoComDado(), storage: api });
  let prompts = 0;
  a.disparar('beforeinstallprompt', { preventDefault() {},
    prompt() { prompts++; }, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
  a.dom.clicar('aviso-armazenamento-acao');
  // Sem assentar(): o prompt() só vale dentro do próprio toque.
  checar('com pedido de instalacao a acao chama o prompt dentro do toque',
    prompts === 1, String(prompts));
  /* A região não fica mais vazia — a Tarefa 3 escreve ali o aviso do backup —,
     mas o caminho MANUAL continua fora: mandar procurar "Instalar app" no menu
     enquanto o próprio navegador pergunta é dar duas instruções que brigam. */
  checar('e nao manda instalar a mao junto do prompt nativo',
    !/menu do navegador|Compartilhar/.test(a.dom.porId('aviso-armazenamento-como').textContent),
    a.dom.porId('aviso-armazenamento-como').textContent);
  await assentar();
  checar('o mesmo toque pede persistencia', pediu() === 1, api.chamadas.join());
  checar('usado o pedido, o botao de instalar do topo some',
    a.dom.porId('instalar').hidden === true);
  a.dom.clicar('aviso-armazenamento-acao');
  checar('sem pedido sobrando, o segundo toque mostra o caminho pelo menu',
    prompts === 1
    && /menu do navegador/.test(a.dom.porId('aviso-armazenamento-como').textContent),
    a.dom.porId('aviso-armazenamento-como').textContent);

  // O alert() de iOS saía por um setTimeout; aqui ele roda na hora.
  a = carregarApp({ userAgent: 'iPhone', temporizador: (fn) => fn() });
  checar('no iPhone a carga nao abre alert de instalacao',
    a.avisos.length === 0, a.avisos.join());
}

/* O arquivo só deixa o app por `URL.createObjectURL` (o `exportar()` do
   app.js): espiar ali é espiar o download DE VERDADE. Um espião posto em
   `exportar()` provaria só que o teste chamou o teste. O original volta mesmo
   se algo estourar no meio, senão os grupos seguintes rodariam com o espião. */
async function comEspiaoDeDownload(corpo) {
  const original = globalThis.URL.createObjectURL;
  const baixados = [];
  globalThis.URL.createObjectURL = (blob) => { baixados.push(blob); return 'blob:teste'; };
  try {
    return await corpo(baixados);
  } finally {
    globalThis.URL.createObjectURL = original;
  }
}

/* Arma o caminho Android/Chromium: quem entrega o pedido de instalação é o
   navegador, e sem ele só existe o caminho manual. `aoPrompt` roda DENTRO do
   prompt nativo — é assim que se vê o que já havia acontecido antes dele. */
function armarPedidoDeInstalacao(a, aoPrompt = () => {}) {
  a.disparar('beforeinstallprompt', {
    preventDefault() {},
    prompt() { aoPrompt(); },
    userChoice: Promise.resolve({ outcome: 'dismissed' }),
  });
}

async function testarTransferenciaGuiada() {
  grupo('transferencia guiada ao instalar');
  await comEspiaoDeDownload(async (baixados) => {
    /* Caminho Android/Chromium: o prompt nativo existe. */
    let a = carregarApp({ armazenamento: aparelhoComDado() });
    let antesDoPrompt = -1;
    armarPedidoDeInstalacao(a, () => { antesDoPrompt = baixados.length; });
    a.dom.clicar('instalar');
    checar('instalar com dados na mao baixa o backup antes',
      antesDoPrompt === 1, String(antesDoPrompt));
    const mensagem = a.dom.porId('aviso-armazenamento-como').textContent;
    checar('e explica que o aparelho nao leva os dados junto',
      /não leva os dados|nao leva os dados/i.test(mensagem), mensagem);
    checar('e diz onde usar o arquivo pedido ao navegador',
      /Importar dados/.test(mensagem), mensagem);
    /* `exportar()` clica num <a download> e o JS não recebe sinal nenhum de
       volta: o iOS pergunta antes de salvar, e o Chrome com "perguntar onde
       salvar" abre diálogo cancelável. Quem tocou em "Instalar o app" não
       esperava arquivo nenhum, e recusar é a reação natural — dar o download
       por feito deixaria essa pessoa com uma oferta de importar apontando para
       um arquivo que nunca existiu. */
    checar('mas nao da o download por feito, que o navegador pode recusar',
      /Pedi ao navegador/.test(mensagem) && !/Baixei/.test(mensagem), mensagem);
    checar('e oferece a saida manual se o arquivo nao aparecer',
      /download/i.test(mensagem) && /Exportar dados/.test(mensagem), mensagem);

    /* O #instalar mora no cabeçalho fixo e a barra no topo do <main>: com a
       lista rolada, a explicação cairia fora da tela e o prompt nativo cobriria
       a página. Uma saída manual que ninguém lê não é saída — por isso esta
       checagem anda junto com as duas de cima. */
    baixados.length = 0;
    a = carregarApp({ armazenamento: aparelhoComDado() });
    const conteudo = a.dom.raiz.querySelector('main');
    conteudo.scrollTop = 500;
    armarPedidoDeInstalacao(a);
    a.dom.clicar('instalar');
    checar('instalar pelo cabecalho rola ate a explicacao',
      conteudo.scrollTop === 0, String(conteudo.scrollTop));
    /* O conserto da rolagem repousa numa propriedade que nenhum teste prendia:
       a barra precisa estar à vista para receber a explicação. O raciocínio
       está comentado no instalarApp() e continua valendo — mas raciocínio não
       vai vermelho quando alguém mexe no portão da barra. */
    checar('e a barra que recebe a explicacao esta a vista',
      a.dom.porId('aviso-armazenamento').hidden === false);
    await assentar();

    baixados.length = 0;
    a = carregarApp();
    armarPedidoDeInstalacao(a);
    a.dom.clicar('instalar');
    checar('instalar sem dado nenhum nao baixa backup',
      baixados.length === 0, String(baixados.length));
    checar('e nem explica backup a quem nao tem o que salvar',
      a.dom.porId('aviso-armazenamento-como').textContent === '',
      a.dom.porId('aviso-armazenamento-como').textContent);
    await assentar();

    /* A barra é a OUTRA entrada do mesmo caminho. Se o backup morasse no
       ouvinte do #instalar, aqui não baixaria nada. */
    baixados.length = 0;
    a = carregarApp({ armazenamento: aparelhoComDado() });
    armarPedidoDeInstalacao(a);
    a.dom.clicar('aviso-armazenamento-acao');
    checar('a barra baixa o backup tambem, pela mesma instalarApp',
      baixados.length === 1, String(baixados.length));
    await assentar();

    /* Caminho iPhone/Safari: não há `beforeinstallprompt`, a instalação
       acontece fora do nosso código, e pedir a instrução é o último momento em
       que ele roda. */
    baixados.length = 0;
    a = carregarApp({ armazenamento: aparelhoComDado(), userAgent: 'iPhone' });
    a.dom.clicar('aviso-armazenamento-acao');
    const como = a.dom.porId('aviso-armazenamento-como').textContent;
    checar('iphone com dados baixa o backup ao pedir a instrucao',
      baixados.length === 1, String(baixados.length));
    checar('e a instrucao do iphone continua aparecendo',
      /Adicionar à Tela de Início/.test(como), como);
    checar('e a instrucao diz onde usar a copia pedida',
      /cópia dos seus dados/.test(como) && /Importar dados/.test(como), como);
    await assentar();

    /* Cobertura de portão, não de caminho de usuário: a barra só aparece
       DEPOIS do primeiro lançamento, então no navegador de verdade este toque
       não existe — quem clica num botão escondido é o DOM falso, que não liga
       para `hidden`. Vale porque prende o mesmo portão do instalarApp() (sem
       ele, `exportar()` baixaria um arquivo inútil), mas não tente alcançar
       este botão com o dedo: não dá. */
    baixados.length = 0;
    a = carregarApp({ userAgent: 'iPhone' });
    a.dom.clicar('aviso-armazenamento-acao');
    checar('iphone sem dado nenhum nao baixa backup',
      baixados.length === 0, String(baixados.length));
    await assentar();
  });
}

/* `exportar()` clica num <a download> e depois libera o endereço do Blob. No
   mesmo tique, o WebKit pode encontrar o endereço já morto na hora de salvar e
   não salvar nada. Esta leva promoveu `exportar()` de backup manual ocasional a
   mecanismo de resgate: é por ele que passam tanto o backup automático da
   instalação quanto o plano B que a frase manda fazer à mão. Se ele falha, as
   duas metades falham do mesmo jeito e em silêncio. */
async function testarDownloadNaoAbortado() {
  grupo('o arquivo sobrevive ao clique');

  const criarOriginal = globalThis.URL.createObjectURL;
  const revogarOriginal = globalThis.URL.revokeObjectURL;
  const revogados = [];
  globalThis.URL.createObjectURL = () => 'blob:teste';
  globalThis.URL.revokeObjectURL = (u) => revogados.push(String(u));
  try {
    /* O temporizador do arranjo é mudo por padrão: o que o app adia não roda
       aqui. É isso que faz dele prova — se a revogação aparecer, foi no mesmo
       tique do clique. */
    let a = carregarApp({ armazenamento: aparelhoComDado() });
    armarPedidoDeInstalacao(a);
    a.dom.clicar('instalar');
    checar('o arquivo continua valido quando o navegador vai salva-lo',
      revogados.length === 0, revogados.join());
    await assentar();

    revogados.length = 0;
    a = carregarApp({ armazenamento: aparelhoComDado(), temporizador: (fn) => fn() });
    armarPedidoDeInstalacao(a);
    a.dom.clicar('instalar');
    checar('e o endereco e liberado logo depois, sem ficar vazando',
      revogados.length === 1 && revogados[0] === 'blob:teste', revogados.join());
    await assentar();
  } finally {
    globalThis.URL.createObjectURL = criarOriginal;
    globalThis.URL.revokeObjectURL = revogarOriginal;
  }
}

function testarTelaVaziaDoAppInstalado() {
  grupo('tela vazia do app instalado');
  /* Quem recebe o innerHTML é o `#recentes-conteudo`; o `.vazio` lá dentro é nó
     montado pelo analisador, e ler o innerHTML dele não devolveria os filhos. */
  const vazio = (a) => a.dom.porId('recentes-conteudo');

  let a = carregarApp({ instalado: true });
  checar('app instalado e vazio oferece importar backup',
    /Já usava pelo navegador/i.test(vazio(a).innerHTML), vazio(a).innerHTML);
  checar('e mantem o convite de comecar do zero',
    /Toque no \+ para começar/.test(vazio(a).innerHTML), vazio(a).innerHTML);

  /* Objetivo declarado da spec: "Quem abre o app instalado e vazio, tendo usado
     a aba antes, encontra o caminho de volta sem precisar adivinhar." Quem
     instalou pela folha de compartilhamento do iOS — o gesto que o próprio
     README ensina — nunca tocou na barra e por isso não tem arquivo nenhum: só
     o seletor de arquivo é beco sem saída, e o acervo fica na aba do Safari
     correndo o relógio de 7 dias.

     E o caminho de volta é apontado SEM prometer que ele leva a algum lugar: é
     o mesmo relógio de 7 dias que pode já ter apagado a aba antiga. Dizer "os
     dados ainda estão lá" a quem abre isto no oitavo dia é a mesma promessa
     sem respaldo que esta leva passou três revisões consertando — e esta frase
     é justamente a que consertou a última delas. */
  checar('e aponta o caminho de volta sem prometer que os dados estao la',
    /podem ainda estar lá/i.test(vazio(a).innerHTML)
    && !/ainda estão lá/i.test(vazio(a).innerHTML)
    && /Exportar dados/.test(vazio(a).innerHTML), vazio(a).innerHTML);
  checar('e avisa que esperar custa, porque o navegador apaga sozinho',
    /apaga sozinho/i.test(vazio(a).innerHTML)
    && /não deixe para depois/i.test(vazio(a).innerHTML), vazio(a).innerHTML);

  /* Dois nomes para a mesma ação são uma adivinhação a fazer, que é o que o
     objetivo acima proíbe: o botão, a frase do AVISO_DO_BACKUP e o item de menu
     dizem todos "Importar dados". */
  checar('e chama a acao pelo mesmo nome que o menu usa',
    /Importar dados/.test(vazio(a).innerHTML)
    && !/Importar backup/.test(vazio(a).innerHTML)
    && a.dom.porId('importar').textContent.includes('Importar dados'),
    vazio(a).innerHTML + ' | menu: ' + a.dom.porId('importar').textContent);

  /* Na aba o acervo não foi para lugar nenhum: oferecer restauro ali sugeriria
     uma perda que não houve. */
  a = carregarApp();
  checar('no navegador a tela vazia nao oferece importar',
    !/Já usava pelo navegador/i.test(vazio(a).innerHTML), vazio(a).innerHTML);

  /* Mês vazio de quem já tem acervo não é app vazio — o portão é o acervo
     inteiro, não o mês à vista. */
  a = carregarApp({ hoje: '2026-05-20', armazenamento: aparelhoComDado(), instalado: true });
  checar('app instalado COM dados mostra a tela vazia normal do mes',
    !/Já usava pelo navegador/i.test(vazio(a).innerHTML)
    && /Toque no \+ para começar/.test(vazio(a).innerHTML), vazio(a).innerHTML);

  /* A oferta precisa abrir o MESMO seletor de arquivo do menu, senão é um botão
     bonito que não importa nada. */
  a = carregarApp({ instalado: true });
  let aberturas = 0;
  a.dom.porId('arquivo').addEventListener('click', () => { aberturas++; });
  a.dom.clicar('importar-backup');
  checar('tocar na oferta abre o seletor de arquivo',
    aberturas === 1, String(aberturas));
}

/* O caminho inteiro, ponta a ponta: o arquivo que o toque em instalar gerou é o
   mesmo que o app instalado consegue importar. Sem isto cada metade passa
   sozinha — uma gera um arquivo, a outra oferece importar — e o acervo não
   atravessa, que é a única coisa que esta leva existe para fazer.

   "Gerou", e não "baixou": o que este grupo tem na mão é o Blob interceptado no
   `createObjectURL`, não um arquivo salvo no aparelho. Se o navegador recusa o
   download, o conteúdo testado aqui é o mesmo e o arquivo não existe — e é por
   isso que a frase do app manda exportar pelo menu quando ele não aparece. */
async function testarOAcervoAtravessa() {
  grupo('o acervo atravessa de verdade');

  const baixado = await comEspiaoDeDownload(async (baixados) => {
    const aba = carregarApp({ hoje: '2026-03-10' });
    lancarPelaFrase(aba);
    armarPedidoDeInstalacao(aba);
    aba.dom.clicar('instalar');
    await assentar();
    checar('o toque em instalar gerou um arquivo',
      baixados.length === 1, String(baixados.length));
    // O Blob de verdade: é o conteúdo que cairia na pasta de downloads.
    return baixados.length ? baixados[0].text() : '';
  });

  const app = carregarApp({ hoje: '2026-03-10', instalado: true });
  const tela = () => limpo(app.dom.porId('recentes-conteudo').innerHTML);
  checar('o app instalado abre vazio, com a oferta a vista',
    /Já usava pelo navegador/i.test(tela()), tela());

  // O dedo: toca na oferta, escolhe o arquivo que a instalação gerou.
  app.dom.clicar('importar-backup');
  const campo = app.dom.porId('arquivo');
  campo.files = [{ texto: baixado }];
  campo.dispatchEvent('change');

  checar('o arquivo gerado na instalacao importa sem reclamar',
    app.avisos.length === 0, app.avisos.join(' | '));
  checar('e o lancamento da aba aparece no app instalado',
    /mercado/.test(tela()) && /45,00/.test(tela()), tela().slice(0, 140));
  checar('e a oferta de importar sai da tela, porque ja ha o que perder',
    !/Já usava pelo navegador/i.test(tela()), tela().slice(0, 140));
}

/* Duas abas são duas cargas sobre o mesmo armazenamento. O navegador só manda
   `storage` para a aba que NÃO gravou, então é na parada que se dispara. */
function testarAbaParada() {
  grupo('a aba parada se atualiza sozinha');
  const CHAVE = 'financebot.dados.v1';
  const duas = () => {
    const armazenamento = armazenamentoFalso();
    return { armazenamento,
      parada: carregarApp({ armazenamento }), outra: carregarApp({ armazenamento }) };
  };
  const lancar = (a) => a.D.registrar({ tipo: 'gasto', valorCentavos: 4321,
    categoria: 'mercado', descricao: 'da outra aba', data: a.isoHoje(), contaId: null });
  const tela = (a) => limpo(a.dom.porId('recentes-conteudo').innerHTML);
  const avisar = (chave) => {
    const d = duas();
    lancar(d.outra);
    d.parada.disparar('storage', { key: chave });
    return tela(d.parada);
  };

  let t = avisar(CHAVE);
  checar('a aba parada redesenha quando a outra grava', /43,21/.test(t), t.slice(0, 140));
  t = avisar('outra.coisa');
  checar('evento de outra chave é ignorado', !/43,21/.test(t), t.slice(0, 140));
  t = avisar(null);
  checar('evento com key nulo redesenha', /43,21/.test(t), t.slice(0, 140));

  const gravacoesNoEvento = (preparar) => {
    const d = duas();
    preparar(d);
    let vezes = 0;
    const gravar = d.armazenamento.setItem;
    d.armazenamento.setItem = (k, v) => { vezes++; gravar(k, v); };
    d.parada.disparar('storage', { key: CHAVE });
    return vezes;
  };
  let vezes = gravacoesNoEvento((d) => lancar(d.outra));
  checar('o ouvinte não grava nada', vezes === 0, String(vezes));
  /* Fixa vencida e ainda não lançada: o redesenho comum a materializaria, que
     é gravação, e o navegador avisaria a outra aba de volta. */
  vezes = gravacoesNoEvento((d) => d.outra.D.criarRecorrencia({ descricao: 'aluguel',
    valorCentavos: 900, diaDoMes: 1, inicioEm: '2026-01-01' }));
  checar('o ouvinte não grava nem com conta fixa por lançar', vezes === 0, String(vezes));

  /* Aba congelada ou restaurada do bfcache não recebe o `storage` que perdeu:
     aqui ele não é disparado, só a volta. */
  const voltar = (acordar) => {
    const d = duas();
    lancar(d.outra);
    // Fixa vencida: um redesenho com renderizar() a lançaria, que é gravação.
    d.outra.D.criarRecorrencia({ descricao: 'aluguel', valorCentavos: 900,
      diaDoMes: 1, inicioEm: '2026-01-01' });
    let gravacoes = 0;
    const gravar = d.armazenamento.setItem;
    d.armazenamento.setItem = (k, v) => { gravacoes++; gravar(k, v); };
    acordar(d.parada);
    return { t: tela(d.parada), gravacoes };
  };
  const visibilidade = (escondida) => (a) => {
    a.dom.document.hidden = escondida;
    a.dom.raiz.dispatchEvent('visibilitychange');
  };

  let v = voltar(visibilidade(false));
  checar('a aba que volta a ficar visível se atualiza', /43,21/.test(v.t), v.t.slice(0, 140));
  checar('e não grava ao voltar', v.gravacoes === 0, String(v.gravacoes));
  v = voltar(visibilidade(true));
  checar('ficar escondida não redesenha', !/43,21/.test(v.t), v.t.slice(0, 140));
  v = voltar((a) => a.disparar('pageshow', { persisted: true }));
  checar('a página restaurada do bfcache se atualiza', /43,21/.test(v.t), v.t.slice(0, 140));
  checar('e não grava ao ser restaurada', v.gravacoes === 0, String(v.gravacoes));
  // Na carga comum o app acabou de ler: não há o que atualizar.
  v = voltar((a) => a.disparar('pageshow', { persisted: false }));
  checar('pageshow sem bfcache é ignorado', !/43,21/.test(v.t), v.t.slice(0, 140));

  /* A folha de edição também é uma foto: o que a pessoa mudou se mede contra o
     que foi desenhado, não contra o registro que o evento releu. */
  const e = duas();
  const conta = e.parada.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
  const [id] = e.parada.D.registrar({ tipo: 'gasto', valorCentavos: 1000,
    categoria: 'mercado', descricao: 'feira', data: e.parada.isoHoje(), contaId: null });
  e.parada.renderizar();
  abrirLinha(e.parada, 'feira');
  e.outra.D.editar(id, { valorCentavos: 7000, categoria: 'lazer',
    data: '2026-03-09', contaId: conta });
  e.parada.disparar('storage', { key: CHAVE });
  e.parada.dom.digitar('edit-descricao', 'feira livre');
  e.parada.dom.clicar('edit-salvar');
  e.outra.D.recarregar();
  const salvo = e.outra.D.obterLancamento(id);
  const visto = JSON.stringify(salvo);
  checar('salvar a folha grava o campo que a pessoa mudou',
    salvo.descricao === 'feira livre', visto);
  checar('e não desfaz o valor que a outra aba mudou',
    salvo.valorCentavos === 7000, visto);
  checar('nem a categoria', salvo.categoria === 'lazer', visto);
  checar('nem a data', salvo.data === '2026-03-09', visto);
  checar('nem a conta', salvo.contaId === conta, visto);

  // O inverso cobre a descrição, que acima era o campo mexido.
  const f = duas();
  const [outroId] = f.parada.D.registrar({ tipo: 'gasto', valorCentavos: 1000,
    categoria: 'mercado', descricao: 'feira', data: f.parada.isoHoje(), contaId: null });
  f.parada.renderizar();
  abrirLinha(f.parada, 'feira');
  f.outra.D.editar(outroId, { descricao: 'sacolão' });
  f.parada.disparar('storage', { key: CHAVE });
  f.parada.dom.digitar('edit-valor', '25,00');
  f.parada.dom.clicar('edit-salvar');
  f.outra.D.recarregar();
  const outroSalvo = f.outra.D.obterLancamento(outroId);
  checar('nem a descrição, quando a pessoa mudou só o valor',
    outroSalvo.descricao === 'sacolão' && outroSalvo.valorCentavos === 2500,
    JSON.stringify(outroSalvo));

  // O formulário aberto foi desenhado com o acervo de quando abriu.
  const abrirOrcamentos = (preparar) => {
    const d = duas();
    if (preparar) preparar(d.parada);
    d.parada.dom.clicar('menu-btn');
    d.parada.dom.clicar('orcamentos');
    return d;
  };
  const campo = (a, cat) => a.dom.document.querySelectorAll('.orc-input')
    .find((c) => c.dataset.cat === cat);
  const limite = (a, cat) => {
    a.D.recarregar();
    const o = a.D.orcamentos().find((x) => x.categoria === cat);
    return o ? o.limiteCentavos : null;
  };

  let d = abrirOrcamentos();
  d.outra.D.definirOrcamento('mercado', 1000);
  campo(d.parada, 'lazer').value = '50';
  d.parada.dom.clicar('orc-salvar');
  checar('salvar o formulário de orçamentos não apaga o limite que a outra aba definiu',
    limite(d.outra, 'mercado') === 1000, String(limite(d.outra, 'mercado')));
  checar('e grava o campo em que a pessoa mexeu',
    limite(d.outra, 'lazer') === 5000, String(limite(d.outra, 'lazer')));

  d = abrirOrcamentos((a) => a.D.definirOrcamento('mercado', 1000));
  d.outra.D.definirOrcamento('mercado', 7000);
  d.parada.dom.clicar('orc-salvar');
  checar('campo intocado não desfaz o limite que a outra aba mudou',
    limite(d.outra, 'mercado') === 7000, String(limite(d.outra, 'mercado')));

  d = abrirOrcamentos((a) => a.D.definirOrcamento('mercado', 1000));
  campo(d.parada, 'mercado').value = '';
  d.parada.dom.clicar('orc-salvar');
  checar('campo que a pessoa esvaziou continua apagando o limite',
    limite(d.outra, 'mercado') === null, String(limite(d.outra, 'mercado')));
}

async function main() {
  // Se uma promessa nunca resolver, o node sai calado; o código já vai 1.
  process.exitCode = 1;
  console.log('='.repeat(60));
  console.log('  finance-bot · fluxo do PWA (app.js real)');
  console.log('='.repeat(60));

  testarAmarracaoViva();
  testarGrade();
  testarEntradaDeValor();
  testarTeclado();
  testarContaLembrada();
  testarFileiraDeContas();
  testarLancarRapido();
  testarLancarPelaGradeNaTela();
  testarAchadosDaRevisao();
  testarGastoSimples();
  testarCartaoSemConta();
  testarParcelamentoNoCartao();
  testarConsultas();
  testarAlertaOrcamento();
  testarApagarParcelamento();
  testarNaoRegrediu();
  testarDirecaoConfianca();
  testarPagarCom();
  testarFaturaParcialNaTela();
  testarValorDaFatura();
  testarPagarFaturaDeIdTorto();
  testarChipDeContaComAspas();
  testarArquivarContaComAspas();
  testarPagarComOrigemDeIdTorto();
  testarInicioConfianca();
  testarTransacoesConfianca();
  testarCromoConfianca();
  testarContasFixas();
  testarContaDeIdTorto();
  testarContaSemId();
  testarPerguntaRetroativa();
  testarPausarERemover();
  testarFixaInutilizavel();
  testarMaterializarNaAbertura();
  testarImportarBackupTorto();
  testarMarcaDaContaFixa();
  testarRedesenhoSobreviveAMaterializacao();
  testarFolhaDeEdicao();
  testarSalvarSoOQueMudou();
  testarRecusasNaFolha();
  testarFaturaPagaNaFolha();
  testarParcelaNaFolha();
  testarCategoriasDaFolha();
  testarIdComAspasNaLinha();
  testarContaSemIdNaEdicao();
  testarTransferencia();
  testarContasTortasNaTransferencia();
  await testarPersistencia();
  await testarSaudeDoArmazenamento();
  await testarAvisoDeArmazenamento();
  await testarTransferenciaGuiada();
  await testarDownloadNaoAbortado();
  testarTelaVaziaDoAppInstalado();
  await testarOAcervoAtravessa();
  testarAbaParada();

  console.log('\n' + '='.repeat(60));
  if (falhas.length) {
    console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
    process.exit(1);
  }
  console.log(`  Tudo passou. (${passou} checagens)`);
  process.exitCode = 0;
}

main();
