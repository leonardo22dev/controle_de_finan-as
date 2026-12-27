/* Testes do próprio DOM de mentira.
 *
 *     node tests/dom-falso.test.js
 *
 * O utilitário que sustenta os testes de interação precisa de teste próprio:
 * se `clicar` não propagar para o ancestral, todo teste de grade e teclado
 * passaria sem exercitar nada, porque o app usa ouvinte delegado.
 */

const { criarDomFalso, montarArvore } = require('./dom-falso');

let passou = 0;
const falhas = [];

function checar(nome, ok, detalhe) {
  if (ok) { passou++; console.log('  ok   ' + nome); }
  else { falhas.push(nome); console.log('  FALHA ' + nome + ' ' + (detalhe === undefined ? '' : detalhe)); }
}

console.log('='.repeat(60));
console.log('  finance-bot · DOM de mentira');
console.log('='.repeat(60));
console.log('\n[leitura da árvore]');

const d = criarDomFalso();
d.document.querySelector('#alvo');                     // não explode com null
checar('querySelector de id inexistente devolve null',
  d.document.querySelector('#alvo') === null);

d.montarArvore('<button id="b1" class="tecla" data-tecla="7">7</button>');
checar('acha por id', d.porId('b1') !== null);
checar('lê data-*', d.porId('b1').dataset.tecla === '7');
checar('lê class', d.porId('b1').classList.contains('tecla'));

console.log('\n[clique]');
let vezes = 0;
d.raiz.addEventListener('click', () => { vezes += 1; });
d.clicar('b1');
checar('clique propaga para o ancestral', vezes === 1, String(vezes));
checar('closest acha o ancestral certo',
  d.porId('b1').closest('.tecla') === d.porId('b1'));

d.montarArvore('<button id="b2" disabled>x</button>');
checar('lê disabled', d.porId('b2').disabled === true);

console.log('\n[seletor composto]');
/* `.chip-conta.ativo` é como o app pergunta "qual conta está marcada".
   Sem suporte a duas classes no mesmo seletor, a busca devolvia null e o app
   parecia estar errado quando o errado era este utilitário. */
d.montarArvore('<div id="caixa">'
  + '<button id="c1" class="chip-conta">um</button>'
  + '<button id="c2" class="chip-conta ativo">dois</button>'
  + '</div>');
checar('acha pelo seletor composto',
  d.porId('caixa').querySelector('.chip-conta.ativo') === d.porId('c2'),
  String(d.porId('caixa').querySelector('.chip-conta.ativo')
    && d.porId('caixa').querySelector('.chip-conta.ativo').id));
checar('seletor composto que nao casa devolve null',
  d.porId('caixa').querySelector('.chip-conta.inexistente') === null);
checar('querySelectorAll de uma classe acha os dois',
  d.porId('caixa').querySelectorAll('.chip-conta').length === 2,
  String(d.porId('caixa').querySelectorAll('.chip-conta').length));
checar('closest com seletor composto sobe certo',
  d.porId('c2').closest('.chip-conta.ativo') === d.porId('c2'));

console.log('\n[atributos]');
/* Os consertos de acessibilidade se verificam lendo aria-*, entao getAttribute
   precisa devolver qualquer atributo, nao so os que viraram propriedade. */
d.montarArvore('<div id="a1" aria-live="polite" role="status">x</div>');
checar('le aria-live', d.porId('a1').getAttribute('aria-live') === 'polite',
  String(d.porId('a1').getAttribute('aria-live')));
checar('le role', d.porId('a1').getAttribute('role') === 'status');
checar('atributo ausente devolve null',
  d.porId('a1').getAttribute('aria-label') === null,
  String(d.porId('a1').getAttribute('aria-label')));

// Os dois imitam o navegador, e é disso que depende flagrar `escapar()` usado
// dentro de um atributo.
const no = d.document.createElement('div');
no.textContent = 'a"b';
checar('no de texto mantem a aspa crua', no.innerHTML === 'a"b', no.innerHTML);
d.montarArvore('<div id="a2" data-x="c&quot;d">x</div>');
checar('valor de atributo decodifica &quot;', d.porId('a2').dataset.x === 'c"d',
  d.porId('a2').dataset.x);

console.log('\n[foco]');
/* Trocar de passo esconde a subarvore que tinha o foco. No navegador o foco
   cai no <body>; precisamos enxergar isso para testar que o app devolve o
   foco a algo alcancavel. */
d.montarArvore('<div id="caixa2"><button id="f1">um</button></div>');
checar('comeca sem foco', d.focado() === null, String(d.focado()));
d.porId('f1').focus();
checar('focus() registra o elemento', d.focado() === d.porId('f1'),
  String(d.focado() && d.focado().id));
d.porId('caixa2').hidden = true;
checar('esconder o ancestral solta o foco', d.focado() === null,
  String(d.focado() && d.focado().id));

console.log('\n[select]');
/* A folha de edicao marca a opcao atual com `selected` e le o `value` do
   select. Sem isto o utilitario devolveria '' onde o navegador da a opcao. */
d.montarArvore('<select id="s1"><option value="a">A</option>'
  + '<option value="b" selected>B</option></select>'
  + '<select id="s2"><option value="c">C</option><option value="d">D</option></select>');
checar('value e o da opcao marcada', d.porId('s1').value === 'b', d.porId('s1').value);
checar('sem marcada vale a primeira', d.porId('s2').value === 'c', d.porId('s2').value);
d.digitar('s1', 'a');
checar('o que foi escolhido depois manda', d.porId('s1').value === 'a', d.porId('s1').value);

console.log('\n[altura de rolagem]');
/* `bolha()` faz scrollTop = scrollHeight. Dentro de subarvore escondida o
   navegador nao calcula caixa e scrollHeight e 0 — e esse e exatamente o bug
   que estamos consertando, entao o utilitario precisa modelar esse unico fato
   de layout. */
d.montarArvore('<div id="caixa3"><div id="g1">a</div><div id="g2">b</div></div>');
checar('visivel tem altura proporcional aos filhos',
  d.porId('caixa3').scrollHeight > 0, String(d.porId('caixa3').scrollHeight));
d.porId('caixa3').hidden = true;
checar('escondido tem altura zero',
  d.porId('caixa3').scrollHeight === 0, String(d.porId('caixa3').scrollHeight));
d.porId('caixa3').hidden = false;
checar('voltar a aparecer recupera a altura',
  d.porId('caixa3').scrollHeight > 0, String(d.porId('caixa3').scrollHeight));

console.log('\n' + '='.repeat(60));
if (falhas.length) {
  console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
  process.exit(1);
}
console.log(`  Tudo passou. (${passou} checagens)`);
