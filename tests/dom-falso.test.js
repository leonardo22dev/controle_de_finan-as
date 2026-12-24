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

montarArvore('<button id="b1" class="tecla" data-tecla="7">7</button>', d.raiz);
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

montarArvore('<button id="b2" disabled>x</button>', d.raiz);
checar('lê disabled', d.porId('b2').disabled === true);

console.log('\n' + '='.repeat(60));
if (falhas.length) {
  console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
  process.exit(1);
}
console.log(`  Tudo passou. (${passou} checagens)`);
