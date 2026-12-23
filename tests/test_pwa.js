/* Testes do lado JS — rodam em node, sem navegador.
 *
 *     node tests/test_pwa.js
 *
 * Os casos de `regras` são OS MESMOS de tests/test_financas.py, de propósito:
 * enquanto a regra de fatura e parcela existir nas duas linguagens, a única
 * defesa contra elas divergirem em silêncio é a mesma bateria dos dois lados.
 * Mudou de um lado, mude do outro e rode as duas.
 */

const fs = require('fs');
const path = require('path');

const PWA = path.join(__dirname, '..', 'pwa');

/* Os arquivos do PWA são scripts de navegador: declaram com `const` no topo e
   publicam em `window.X`. Em vez de reescrevê-los como módulos, rodamos o
   fonte dentro de uma função com um `window` de mentira — assim o arquivo
   publicado é exatamente o que foi testado. */
function carregar(arquivos, chave) {
  const fonte = arquivos
    .map((a) => fs.readFileSync(path.join(PWA, a), 'utf8'))
    .join('\n;\n');
  const janela = {};
  // eslint-disable-next-line no-new-func
  new Function('window', fonte)(janela);
  if (!janela[chave]) {
    throw new Error(`${arquivos.join(' + ')} não publicou window.${chave}`);
  }
  return janela[chave];
}

let passou = 0;
const falhas = [];

function grupo(nome) {
  console.log('\n[' + nome + ']');
}

function checar(nome, ok, detalhe) {
  if (ok) {
    passou++;
    console.log('  ok   ' + nome);
  } else {
    falhas.push(nome);
    console.log('  FALHA ' + nome + ' ' + (detalhe === undefined ? '' : detalhe));
  }
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const iso = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

// ---------------------------------------------------------------------------
// regras.js — espelho de app/regras.py
// ---------------------------------------------------------------------------

const R = carregar(['regras.js'], 'Regras');

function testarFatura() {
  grupo('fatura do cartão (espelho do Python)');

  // Cartão fecha dia 10, vence dia 17 — vencimento no mesmo mês do fechamento.
  let v = R.vencimentoDaFatura(new Date(2026, 2, 5), 10, 17);
  checar('compra antes do fechamento vence no mês corrente',
    iso(v) === '2026-03-17', iso(v));

  v = R.vencimentoDaFatura(new Date(2026, 2, 12), 10, 17);
  checar('compra depois do fechamento vence no mês seguinte',
    iso(v) === '2026-04-17', iso(v));

  v = R.vencimentoDaFatura(new Date(2026, 2, 10), 10, 17);
  checar('compra no dia do fechamento já é da fatura seguinte',
    iso(v) === '2026-04-17', iso(v));

  // Cartão que fecha dia 28 e vence dia 5: vencimento sempre no mês seguinte
  // ao fechamento, senão venceria antes de fechar.
  v = R.vencimentoDaFatura(new Date(2026, 2, 20), 28, 5);
  checar('vencimento menor que fechamento cai no mês seguinte',
    iso(v) === '2026-04-05', iso(v));

  v = R.vencimentoDaFatura(new Date(2026, 2, 29), 28, 5);
  checar('fechamento 28 / vencimento 5, compra depois de fechar',
    iso(v) === '2026-05-05', iso(v));

  // Dia que não existe no mês cai no último dia dele.
  v = R.vencimentoDaFatura(new Date(2026, 1, 1), 5, 31);
  checar('vencimento 31 em fevereiro cai no último dia',
    iso(v) === '2026-02-28', iso(v));

  v = R.vencimentoDaFatura(new Date(2026, 11, 15), 10, 17);
  checar('virada de ano', iso(v) === '2027-01-17', iso(v));

  // Bissexto: 2028 tem 29 de fevereiro.
  v = R.vencimentoDaFatura(new Date(2028, 1, 1), 5, 31);
  checar('ano bissexto usa 29 de fevereiro',
    iso(v) === '2028-02-29', iso(v));
}

function testarParcelas() {
  grupo('parcelas (espelho do Python)');

  let p = R.dividirParcelas(10000, 3);
  checar('3x de 100 reais', igual(p, [3334, 3333, 3333]), JSON.stringify(p));
  checar('3x soma exatamente o total',
    p.reduce((a, b) => a + b, 0) === 10000, String(p.reduce((a, b) => a + b, 0)));

  p = R.dividirParcelas(10000, 1);
  checar('1x devolve o total', igual(p, [10000]), JSON.stringify(p));

  p = R.dividirParcelas(100, 7);
  checar('7x de 1 real soma exato',
    p.reduce((a, b) => a + b, 0) === 100, JSON.stringify(p));
  checar('7x de 1 real tem 7 parcelas', p.length === 7, JSON.stringify(p));

  const totais = [1, 7, 99, 100, 333, 4590, 123457, 999999];
  const ruins = [];
  const desiguais = [];
  for (const total of totais) {
    for (let n = 1; n <= 24; n++) {
      const partes = R.dividirParcelas(total, n);
      if (partes.reduce((a, b) => a + b, 0) !== total) ruins.push([total, n]);
      if (Math.max(...partes) - Math.min(...partes) > 1) desiguais.push([total, n]);
    }
  }
  checar('nenhuma divisão perde centavo', ruins.length === 0,
    JSON.stringify(ruins.slice(0, 5)));
  checar('parcelas diferem no máximo 1 centavo', desiguais.length === 0,
    JSON.stringify(desiguais.slice(0, 5)));

  for (const n of [0, -3]) {
    let levantou = false;
    try { R.dividirParcelas(10000, n); } catch (e) { levantou = true; }
    checar(`recusa ${n} parcelas`, levantou);
  }

  // Inteiro, sempre: centavo fracionado não existe.
  const todas = R.dividirParcelas(10000, 7);
  checar('toda parcela é inteiro',
    todas.every((x) => Number.isInteger(x)), JSON.stringify(todas));
}

function testarSomarMeses() {
  grupo('somar meses em data');

  let d = R.somarMesesData(new Date(2026, 0, 31), 1);
  checar('31 de janeiro + 1 mês = 28 de fevereiro',
    iso(d) === '2026-02-28', iso(d));

  d = R.somarMesesData(new Date(2028, 0, 31), 1);
  checar('em bissexto vira 29 de fevereiro', iso(d) === '2028-02-29', iso(d));

  d = R.somarMesesData(new Date(2026, 11, 15), 1);
  checar('dezembro + 1 mês vira janeiro do ano seguinte',
    iso(d) === '2027-01-15', iso(d));

  d = R.somarMesesData(new Date(2026, 2, 12), 0);
  checar('somar zero não muda nada', iso(d) === '2026-03-12', iso(d));

  d = R.somarMesesData(new Date(2026, 2, 31), 11);
  checar('11 meses à frente mantém o dia quando cabe',
    iso(d) === '2027-02-28', iso(d));
}

// ---------------------------------------------------------------------------
// parser.js — mesmas frases que o parser_local.py
// ---------------------------------------------------------------------------

const P = carregar(['regras.js', 'parser.js'], 'Parser');

function testarParserCartao() {
  grupo('interpretador: cartão e parcelas');
  const hoje = new Date(2026, 2, 12);

  let [nome, args] = P.interpretar('comprei geladeira 1200 em 12x no cartao', hoje)[0];
  checar('entende que é um gasto', nome === 'registrar_gasto', nome);
  checar('pega o valor cheio', args.valor === 1200, String(args.valor));
  checar('pega as 12 parcelas', args.parcelas === 12, String(args.parcelas));
  checar('pega o cartão', args.conta === 'cartao', String(args.conta));
  checar('descrição limpa de 12x e cartão',
    !args.descricao.split(' ').includes('x') && !args.descricao.includes('cartao'),
    JSON.stringify(args.descricao));

  [, args] = P.interpretar('tenis 300 em 3 vezes no credito', hoje)[0];
  checar("entende '3 vezes'", args.parcelas === 3, String(args.parcelas));
  checar("'credito' também é cartão", args.conta === 'cartao', String(args.conta));

  [, args] = P.interpretar('gastei 45 no mercado', hoje)[0];
  checar('compra simples não inventa parcela', args.parcelas === 1,
    String(args.parcelas));
  checar('compra simples não inventa conta', args.conta === null,
    String(args.conta));

  [, args] = P.interpretar('almoco 32 em dinheiro', hoje)[0];
  checar("entende 'em dinheiro'", args.conta === 'dinheiro', String(args.conta));

  [, args] = P.interpretar('mercado 80 no debito', hoje)[0];
  checar("'debito' é conta corrente, não cartão", args.conta === 'corrente',
    String(args.conta));

  // Consultas novas.
  checar('entende pedido de saldo',
    P.interpretar('qual meu saldo?', hoje)[0][0] === 'ver_saldo',
    JSON.stringify(P.interpretar('qual meu saldo?', hoje)[0]));
  checar('entende pedido de fatura',
    P.interpretar('como esta minha fatura?', hoje)[0][0] === 'ver_faturas',
    JSON.stringify(P.interpretar('como esta minha fatura?', hoje)[0]));
  checar('entende pedido de orcamento',
    P.interpretar('como esta meu orcamento?', hoje)[0][0] === 'ver_orcamento',
    JSON.stringify(P.interpretar('como esta meu orcamento?', hoje)[0]));

  // O caso que mais erra: tem valor E a palavra cartão -> é registro.
  checar('gasto no cartão não vira consulta de fatura',
    P.interpretar('gastei 45 no cartao', hoje)[0][0] === 'registrar_gasto',
    JSON.stringify(P.interpretar('gastei 45 no cartao', hoje)[0]));
}

function testarParserCategorias() {
  grupo('categorias de eletro e móvel');
  const hoje = new Date(2026, 2, 12);
  for (const palavra of ['geladeira', 'fogao', 'microondas', 'maquina de lavar',
    'sofa', 'cama', 'tv', 'ar condicionado']) {
    const [, args] = P.interpretar(`comprei ${palavra} 1200`, hoje)[0];
    checar(`${palavra} é compras`, args.categoria === 'compras',
      `${palavra} -> ${args.categoria}`);
  }
}

function testarParserNaoRegrediu() {
  grupo('o que já funcionava continua');
  const hoje = new Date(2026, 7, 11);

  let chamadas = P.interpretar('gastei 45,90 no mercado e 32 no almoco', hoje);
  checar('ainda divide dois lançamentos', chamadas.length === 2,
    String(chamadas.length));
  checar('primeiro valor certo', chamadas[0][1].valor === 45.9,
    String(chamadas[0][1].valor));
  checar('segunda categoria certa', chamadas[1][1].categoria === 'alimentacao',
    chamadas[1][1].categoria);

  checar('ainda entende receita',
    P.interpretar('recebi 3000 de salario', hoje)[0][0] === 'registrar_receita');
  checar('ainda entende consulta',
    P.interpretar('quanto gastei esse mes?', hoje)[0][0] === 'consultar');
  checar('ainda entende apagar',
    P.interpretar('apaga o ultimo', hoje)[0][0] === 'apagar_ultimo');
  checar('"dia 5" não vira valor',
    P.interpretar('paguei 120 de luz dia 5', hoje)[0][1].valor === 120,
    String(P.interpretar('paguei 120 de luz dia 5', hoje)[0][1].valor));
}

// ---------------------------------------------------------------------------

function main() {
  console.log('='.repeat(60));
  console.log('  finance-bot · lado JS (PWA)');
  console.log('='.repeat(60));

  testarFatura();
  testarParcelas();
  testarSomarMeses();
  testarParserCartao();
  testarParserCategorias();
  testarParserNaoRegrediu();

  console.log('\n' + '='.repeat(60));
  if (falhas.length) {
    console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
    process.exit(1);
  }
  console.log(`  Tudo passou. (${passou} checagens)`);
}

main();
