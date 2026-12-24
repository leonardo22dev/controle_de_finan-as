/* Os 31 ícones de traço do PWA.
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

/* Trechos ABSOLUTOS dos <path>. Ler os números crus do caminho não serve:
   `v-6` é um deslocamento, não uma coordenada negativa. */
function trechos(marcacao) {
  const saida = [];
  const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
  for (const [, d] of marcacao.matchAll(/<path d="([^"]+)"/g)) {
    let x = 0; let y = 0; let inicio = [0, 0];
    for (const [, letra, resto] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
      const cmd = letra.toLowerCase();
      const rel = letra === cmd;
      const nums = (resto.match(/-?(\d*\.)?\d+/g) || []).map(Number);
      if (cmd === 'z') {
        saida.push({ tipo: 'l', de: [x, y], para: inicio, controles: [] });
        [x, y] = inicio;
        continue;
      }
      for (let i = 0; i < nums.length; i += ARGS[cmd]) {
        const a = nums.slice(i, i + ARGS[cmd]);
        const de = [x, y];
        const bx = rel ? x : 0;
        const by = rel ? y : 0;
        const controles = [];
        if (cmd === 'h') x = bx + a[0];
        else if (cmd === 'v') y = by + a[0];
        else if (cmd === 'a') { x = bx + a[5]; y = by + a[6]; }
        else {
          for (let j = 0; j + 2 < a.length; j += 2) controles.push([bx + a[j], by + a[j + 1]]);
          x = bx + a[a.length - 2]; y = by + a[a.length - 1];
        }
        // Só o primeiro par de um `M` move; os seguintes já são retas.
        const tipo = cmd === 'm' && i > 0 ? 'l' : cmd;
        if (tipo === 'm') inicio = [x, y];
        saida.push({ tipo, de, para: [x, y], controles });
      }
    }
  }
  return saida;
}

/* Pontos finais e de controle; a barriga de um arco não é calculada. */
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
  for (const t of trechos(marcacao)) saida.push(...t.controles, t.para);
  return saida;
}

/* Pares de retas paralelas (verticais ou horizontais de <path>) a menos de 4
   unidades entre centros. A ponta arredondada estica cada reta em 0,95, então
   duas retas "lado a lado" são as que se alcançam com 1,9 de folga. Curvas,
   diagonais, <rect> e <circle> não são medidos. */
function coladas(marcacao) {
  const retas = [];
  for (const { tipo, de, para } of trechos(marcacao)) {
    if (!['l', 'h', 'v'].includes(tipo)) continue;
    for (const [eixo, fixo, corre] of [['x', 0, 1], ['y', 1, 0]]) {
      if (Math.abs(de[fixo] - para[fixo]) < 0.01 && Math.abs(de[corre] - para[corre]) > 0.01) {
        retas.push({
          eixo,
          em: Math.round(de[fixo] * 100) / 100,
          ini: Math.min(de[corre], para[corre]),
          fim: Math.max(de[corre], para[corre]),
        });
      }
    }
  }
  const pares = [];
  retas.forEach((a, i) => retas.slice(i + 1).forEach((b) => {
    const d = Math.abs(a.em - b.em);
    if (a.eixo === b.eixo && d > 0.01 && d < 3.99
      && a.ini < b.fim + 1.9 && b.ini < a.fim + 1.9) {
      pares.push(`${a.eixo}=${a.em} e ${a.eixo}=${b.em}`);
    }
  }));
  return pares;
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
const CROMO = ['enviar', 'voltar', 'menu', 'instalar', 'apagar', 'avancar',
  'adicionar', 'orcamentos', 'exportar', 'importar', 'inicio', 'transacoes'];
const TODOS = [...CATEGORIAS_GASTO, ...CATEGORIAS_RECEITA, ...CONTAS, ...CROMO];

checar('sao 31 icones', TODOS.length === 31, String(TODOS.length));
for (const n of TODOS) {
  checar(`${n} existe`, I.tem(n) && I.svg(n).length > 0);
}
checar('NOMES lista todos', TODOS.every((n) => I.NOMES.includes(n)));
checar('NOMES nao tem sobra', I.NOMES.length === TODOS.length, String(I.NOMES.length));
checar('nome desconhecido devolve vazio', I.svg('nao-existe') === '');
checar('nome herdado do Object nao vira icone',
  !I.tem('toString') && I.svg('toString') === '');

// Um sistema, não 31 desenhos: mesma caixa, mesmo traço, nada preenchido.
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

// Duas retas lado a lado precisam de vão, senão viram um bloco a 22px.
// A guarda se testa primeiro: cada caso é um desenho que já enganou alguém.
const d = (caminho) => `<path d="${caminho}"/>`;
for (const [caso, caminho] of [
  ['pontas que se encostam', 'M7 3v5M9 8v8'],
  ['pontas a meio ponto', 'M7 3v5M9 8.5v8'],
  ['V maiusculo', 'M7 3V9M9 9V3'],
  ['vertical que nao vem depois do M', 'M3 3h4v8M9 3v8'],
  ['horizontais', 'M19 4v14H6M19 18v2H6'],
  ['lado fechado por Z', 'M5 3h2v8H5ZM9 3v8'],
]) {
  checar(`guarda pega ${caso}`, coladas(d(caminho)).length > 0, caminho);
}
checar('guarda desculpa o cabo abaixo dos dentes',
  coladas(d('M4.5 3v5M9 3v5M6.75 10.25v10.75')).length === 0);

// Vãos pequenos que foram olhados a 22px e aceitos.
const ACEITOS = {
  // o cabo começa onde os lados da lâmina terminam: não correm lado a lado
  alimentacao: ['x=14.4 e x=17', 'x=19 e x=17'],
  apagar: ['y=7 e y=4'], // alça da lixeira sobre a tampa
  // degrau entre a tampa e a base do notebook: se encontram no canto
  freelance: ['x=5 e x=3', 'x=19 e x=21'],
};
for (const n of TODOS) {
  const juntas = coladas(I.svg(n)).filter((par) => !(ACEITOS[n] || []).includes(par));
  checar(`${n} nao tem retas paralelas coladas`, juntas.length === 0,
    `${n}: ${juntas.join('; ')}`);
}

// `coladas` não enxerga <rect>. Entre dois deles vale o mesmo vão: 4 unidades
// entre centros de traço, na horizontal ou na vertical.
function rectsColados(marcacao) {
  const rects = [...marcacao.matchAll(/<rect[^>]*>/g)].map(([tag]) => {
    const [x, y, w, h] = ['x', 'y', 'width', 'height']
      .map((a) => Number(tag.match(new RegExp(`\\s${a}="([^"]+)"`))[1]));
    return { x, y, x2: x + w, y2: y + h };
  });
  const pares = [];
  rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => {
    const vao = Math.max(b.x - a.x2, a.x - b.x2, b.y - a.y2, a.y - b.y2);
    if (vao < 3.99) pares.push(`(${a.x},${a.y}) e (${b.x},${b.y}): ${vao}`);
  }));
  return pares;
}
const r = (x, y) => `<rect x="${x}" y="${y}" width="7" height="5"/>`;
checar('guarda pega rects lado a lado a 3', rectsColados(r(3, 3) + r(13, 3)).length === 1);
checar('guarda pega rects empilhados a 3', rectsColados(r(3, 3) + r(3, 11)).length === 1);
checar('guarda aceita rects a 4', rectsColados(r(3, 3) + r(14, 3) + r(3, 12)).length === 0);
// Sem isto a guarda passaria de graça se o desenho deixasse de usar <rect>.
checar('inicio tem blocos para medir', (I.svg('inicio').match(/<rect/g) || []).length >= 2);
for (const n of TODOS) {
  const juntos = rectsColados(I.svg(n));
  checar(`${n} nao tem rects colados`, juntos.length === 0, `${n}: ${juntos.join('; ')}`);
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
