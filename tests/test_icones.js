/* Os 24 ícones de traço do PWA.
 *
 *     node tests/test_icones.js
 */

const fs = require('fs');
const path = require('path');

const PWA = path.join(__dirname, '..', 'pwa');

function carregar(arquivo, chave) {
  const fonte = fs.readFileSync(path.join(PWA, arquivo), 'utf8');
  const janela = {};
  // eslint-disable-next-line no-new-func
  new Function('window', fonte)(janela);
  if (!janela[chave]) throw new Error(`${arquivo} não publicou window.${chave}`);
  return janela[chave];
}

let passou = 0;
const falhas = [];

function checar(nome, ok, detalhe) {
  if (ok) { passou++; console.log('  ok   ' + nome); }
  else { falhas.push(nome); console.log('  FALHA ' + nome + ' ' + (detalhe === undefined ? '' : detalhe)); }
}

/* Pontos ABSOLUTOS de um desenho. Ler os números crus do caminho não serve:
   `v-6` é um deslocamento, não uma coordenada negativa. Cobre os pontos finais
   e de controle; a barriga de um arco não é calculada. */
function pontos(marcacao) {
  const saida = [];
  const atrib = (tag, nome) => {
    const m = tag.match(new RegExp(`\\s${nome}="([^"]+)"`));
    return m ? Number(m[1]) : 0;
  };
  for (const [tag] of marcacao.matchAll(/<circle[^>]*>/g)) {
    const [cx, cy, r] = ['cx', 'cy', 'r'].map((a) => atrib(tag, a));
    saida.push([cx - r, cy - r], [cx + r, cy + r]);
  }
  for (const [tag] of marcacao.matchAll(/<rect[^>]*>/g)) {
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => atrib(tag, a));
    saida.push([x, y], [x + w, y + h]);
  }
  const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
  for (const [, d] of marcacao.matchAll(/<path d="([^"]+)"/g)) {
    let x = 0; let y = 0; let inicio = [0, 0];
    for (const [, letra, resto] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
      const cmd = letra.toLowerCase();
      const rel = letra === cmd;
      const nums = (resto.match(/-?(\d*\.)?\d+/g) || []).map(Number);
      if (cmd === 'z') { [x, y] = inicio; continue; }
      for (let i = 0; i < nums.length; i += ARGS[cmd]) {
        const a = nums.slice(i, i + ARGS[cmd]);
        const bx = rel ? x : 0;
        const by = rel ? y : 0;
        if (cmd === 'h') x = bx + a[0];
        else if (cmd === 'v') y = by + a[0];
        else if (cmd === 'a') { x = bx + a[5]; y = by + a[6]; }
        else {
          for (let j = 0; j + 2 < a.length; j += 2) saida.push([bx + a[j], by + a[j + 1]]);
          x = bx + a[a.length - 2]; y = by + a[a.length - 1];
        }
        if (cmd === 'm' && i === 0) inicio = [x, y];
        saida.push([x, y]);
      }
    }
  }
  return saida;
}

console.log('='.repeat(60));
console.log('  finance-bot · ícones');
console.log('='.repeat(60));

const I = carregar('icones.js', 'Icones');
const P = carregar('parser.js', 'Parser');

const CATEGORIAS_GASTO = ['mercado', 'alimentacao', 'transporte', 'moradia',
  'saude', 'lazer', 'compras', 'assinaturas', 'educacao', 'servicos', 'outros'];
const CATEGORIAS_RECEITA = ['salario', 'freelance', 'vendas', 'rendimentos'];
const CONTAS = ['corrente', 'cartao', 'dinheiro', 'transferencia'];
const CROMO = ['enviar', 'voltar', 'menu', 'instalar', 'apagar'];
const TODOS = [...CATEGORIAS_GASTO, ...CATEGORIAS_RECEITA, ...CONTAS, ...CROMO];

checar('sao 24 icones', TODOS.length === 24, String(TODOS.length));
for (const n of TODOS) {
  checar(`${n} existe`, I.tem(n) && I.svg(n).length > 0);
}
checar('NOMES lista todos', TODOS.every((n) => I.NOMES.includes(n)));
checar('NOMES nao tem sobra', I.NOMES.length === TODOS.length, String(I.NOMES.length));
checar('nome desconhecido devolve vazio', I.svg('nao-existe') === '');
checar('nome herdado do Object nao vira icone',
  !I.tem('toString') && I.svg('toString') === '');

// Um sistema, não 24 desenhos: mesma caixa, mesmo traço, nada preenchido.
for (const n of TODOS) {
  const m = I.svg(n);
  checar(`${n} usa a caixa de 24`, m.includes('viewBox="0 0 24 24"'));
  checar(`${n} usa o traco do sistema`, m.includes('stroke-width="1.9"'));
  checar(`${n} herda a cor do texto`, m.includes('stroke="currentColor"'));
  checar(`${n} nao tem preenchimento`, m.includes('fill="none"') && !/fill="(?!none)/.test(m));
  checar(`${n} e decorativo`, m.includes('aria-hidden="true"'));
  checar(`${n} nao tem cor fixa`, !/#[0-9a-f]{3,6}/i.test(m));
}
checar('tamanho padrao 22', I.svg('mercado').includes('width="22"'));
checar('tamanho respeitado', I.svg('mercado', 18).includes('width="18"'));

// Nada pode sair da caixa: toda coordenada entre -1 e 25.
for (const n of TODOS) {
  const p = pontos(I.svg(n));
  const fora = p.filter((par) => par.some((v) => !(v >= -1 && v <= 25)));
  checar(`${n} desenha dentro da caixa`, p.length > 0 && fora.length === 0,
    `${n}: ${JSON.stringify(fora.slice(0, 4))}`);
}

// Dois traços lado a lado precisam de 2px de vão a 22px, senão viram um bloco.
// São 4,08 unidades entre centros; o piso do teste é 4,0. Só olha os verticais
// escritos como `M x y v n`, e só compara os que dividem a mesma altura: o cabo
// de um garfo, abaixo dos dentes, não funde com eles.
for (const n of TODOS) {
  const tracos = [...I.svg(n).matchAll(/M\s*(-?[\d.]+)[ ,]+(-?[\d.]+)\s*v\s*(-?[\d.]+)/g)]
    .map(([, x, y, v]) => ({
      x: Number(x),
      de: Math.min(Number(y), Number(y) + Number(v)),
      ate: Math.max(Number(y), Number(y) + Number(v)),
    }));
  const juntos = [];
  tracos.forEach((a, i) => tracos.slice(i + 1).forEach((b) => {
    const d = Math.abs(a.x - b.x);
    if (d > 0 && d < 4 && a.de < b.ate && b.de < a.ate) juntos.push([a.x, b.x]);
  }));
  checar(`${n} nao funde tracos verticais`, juntos.length === 0,
    `${n}: traços em x=${juntos.map((par) => par.join(' e x=')).join('; x=')}`);
}

// Toda categoria que o app conhece tem ícone — senão a linha fica com buraco.
checar('cobre CATEGORIAS_GASTO do parser',
  P.CATEGORIAS_GASTO.every((c) => I.tem(c)),
  JSON.stringify(P.CATEGORIAS_GASTO.filter((c) => !I.tem(c))));
checar('cobre as categorias de receita dos ROTULOS',
  CATEGORIAS_RECEITA.every((c) => P.ROTULOS[c] !== undefined));

console.log('\n' + '='.repeat(60));
if (falhas.length) {
  console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
  process.exit(1);
}
console.log(`  Tudo passou. (${passou} checagens)`);
