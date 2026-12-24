# Sistema visual do app — plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para implementar tarefa a tarefa. Os passos usam caixa (`- [ ]`) para acompanhamento.

**Objetivo:** dar ao PWA um sistema visual — paleta, tipo, espaçamento, ícones, movimento — na direção "Confiança", e aplicá-lo em todas as telas, sem emoji na interface.

**Arquitetura:** os tokens vivem em `pwa/styles.css` e governam tudo; os ícones num mapa em `pwa/icones.js` (`window.Icones.svg(nome, tamanho)`), sem biblioteca e sem CDN. Nenhuma tela é reestruturada: muda cor, tipo, espaçamento, ícone e movimento. O painel escuro aparece só no teclado do lançamento.

**Pilha:** CSS e JS puros no padrão de `pwa/` (scripts de navegador publicando em `window.X`); testes em node, sem navegador.

**Spec:** [`docs/superpowers/specs/2026-12-24-sistema-visual-design.md`](../specs/2026-12-24-sistema-visual-design.md)

## Restrições globais

- Sem dependência nem CDN de biblioteca. O app funciona offline.
- Todo token novo precisa de valor nos **dois** temas (claro e escuro).
- `--superficie` **não muda**: `#ffffff` no claro, `#1e1e1e` no escuro. É contra essas duas superfícies que a paleta categórica foi validada.
- Os slots `--s1`..`--s8` e `--s-outros` **não mudam**. Repintar categoria é anti-objetivo.
- Alvo de toque mínimo **44px**. Texto **4,5:1** sobre a superfície em que vive.
- Estado nunca só por cor.
- `pwa/sw.js` sobe de versão a cada tarefa que muda HTML/CSS/JS, e todo arquivo novo entra em `ARQUIVOS`.
- Código, nomes e comentários em português.
- Valores de cor, literais:
  `--plano #e8edf3` · `--marca #1e40af` · `--marca-forte #1e3a8a` · `--escuro #0b1220` · `--escuro-tinta #f1f5f9` · `--escuro-fraca #94a3b8` · `--tinta #0f172a` · `--tinta-2 #475569` · `--tinta-fraca #5b6b7f`
  No escuro: `--marca #60a5fa` · `--marca-forte #93c5fd`.
- Escala de tipo, literal: `--t-micro 11px`, `--t-xs 12px`, `--t-sm 13px`, `--t-md 15px`, `--t-lg 17px`, `--t-xl 20px`, `--t-2xl 26px`, `--t-3xl 34px`, `--t-4xl 44px`.
- Escala de espaço: `--e1 4px` … `--e7 32px`. Raio: `--raio-sm 8px`, `--raio 14px`, `--raio-lg 20px`, `--raio-pill 999px`.
- Fonte: Plus Jakarta Sans 400/600/700/800, hospedada em `pwa/fontes/`, com `system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` de reserva.

## Nota da autorrevisão

A primeira versão deste plano não tinha tarefa nenhuma para a seção
**Movimento** da spec — transições e `prefers-reduced-motion` teriam ficado de
fora do projeto inteiro. Entraram na Tarefa 1, porque movimento é token de
sistema, não decisão de tela.

## Foco de revisão

Casos que a spec implica e que nenhum passo exercita por si só; cada um ganhou teste na tarefa dona do código.

1. **Token esquecido no tema escuro** — herda cor pensada para fundo branco e some. (Tarefa 1)
2. **Texto pequeno abaixo de 4,5:1** — o app fica ilegível no sol, e o objetivo afirma o contrário. (Tarefa 1)
3. **Emoji remanescente num caminho pouco usado** — resposta de erro, estado vazio, menu. (Tarefas 4 a 7, e a guarda geral na 7)
4. **Arquivo novo fora da lista do service worker** — funciona online e quebra offline, que é o modo em que o app se define. (Tarefas 2 e 3)
5. **Fonte indisponível** — primeira visita sem rede, ou o arquivo falha: o app tem de continuar legível pela cadeia de reserva, sem perder alvo de toque nem cortar texto. (Tarefa 3)

---

### Task 1: tokens

**Arquivos:**
- Modificar: `pwa/styles.css` (bloco `:root`, bloco `@media (prefers-color-scheme: dark)`, e todo `font-size` do arquivo)
- Criar: `tests/contraste.js` (utilitário)
- Teste: `tests/test_pwa_shell.js`

**Interfaces:**
- Produz: os tokens das restrições globais, nos dois temas, mais as
  transições (160ms em estado tocável, 220ms na troca de passo) encerradas
  em `@media (prefers-reduced-motion: reduce)`.
- Produz: `tests/contraste.js` → `module.exports = { razao(hexA, hexB), lerTokens(css, tema) }`. `razao` devolve a razão de contraste WCAG (número ≥ 1). `lerTokens(css, 'claro'|'escuro')` devolve `{'--marca': '#1e40af', …}` lendo o bloco do tema.

- [ ] **Passo 1: escrever o teste que falha**

Em `tests/test_pwa_shell.js`, grupo `tokens do sistema visual`:

```js
const { razao, lerTokens } = require('./contraste');
const claro = lerTokens(css, 'claro');
const escuro = lerTokens(css, 'escuro');

const NOVOS = ['--plano', '--marca', '--marca-forte', '--marca-tinta',
  '--escuro', '--escuro-tinta', '--escuro-fraca', '--tinta', '--tinta-2',
  '--tinta-fraca', '--sombra-1', '--sombra-2', '--sombra-acao',
  '--t-micro', '--t-xs', '--t-sm', '--t-md', '--t-lg', '--t-xl', '--t-2xl',
  '--t-3xl', '--t-4xl', '--e1', '--e2', '--e3', '--e4', '--e5', '--e6', '--e7',
  '--raio-sm', '--raio', '--raio-lg', '--raio-pill'];

// Foco de revisão 1
for (const t of NOVOS) {
  checar(`${t} existe no claro`, claro[t] !== undefined, JSON.stringify(claro[t]));
}
for (const t of ['--plano', '--marca', '--marca-forte', '--marca-tinta',
  '--tinta', '--tinta-2', '--tinta-fraca', '--sombra-1', '--sombra-2']) {
  checar(`${t} tem valor proprio no escuro`, escuro[t] !== undefined);
}

// Foco de revisão 2 — a afirmação de 4,5:1 vira teste
for (const [tinta, piso] of [['--tinta', 4.5], ['--tinta-2', 4.5], ['--tinta-fraca', 4.5]]) {
  const r = razao(claro[tinta], '#ffffff');
  checar(`${tinta} passa ${piso}:1 sobre branco`, r >= piso, r.toFixed(2) + ':1');
  const re = razao(escuro[tinta], '#1e1e1e');
  checar(`${tinta} passa ${piso}:1 sobre #1e1e1e`, re >= piso, re.toFixed(2) + ':1');
}
checar('texto sobre o acento passa 4,5:1',
  razao(claro['--marca-tinta'], claro['--marca']) >= 4.5,
  razao(claro['--marca-tinta'], claro['--marca']).toFixed(2));
checar('texto sobre o painel escuro passa 4,5:1',
  razao(claro['--escuro-tinta'], claro['--escuro']) >= 4.5,
  razao(claro['--escuro-tinta'], claro['--escuro']).toFixed(2));
checar('rotulo sobre o painel escuro passa 4,5:1',
  razao(claro['--escuro-fraca'], claro['--escuro']) >= 4.5,
  razao(claro['--escuro-fraca'], claro['--escuro']).toFixed(2));

// O acento de ação e a cor da primeira categoria não podem se confundir.
checar('acento e --s1 se separam por luminosidade',
  razao(claro['--marca'], claro['--s1']) >= 1.6,
  razao(claro['--marca'], claro['--s1']).toFixed(2));

// A superfície e os slots categóricos não mudaram.
checar('superficie clara continua branca', claro['--superficie'] === '#ffffff');
checar('superficie escura continua #1e1e1e', escuro['--superficie'] === '#1e1e1e');
checar('slots categoricos intactos',
  claro['--s1'] === '#2a78d6' && claro['--s2'] === '#eb6834'
  && claro['--s3'] === '#1baf7a' && claro['--s4'] === '#eda100');

// A escala substituiu os tamanhos avulsos.
const avulsos = (css.match(/font-size:\s*[^v;]+;/g) || [])
  .filter((d) => !/var\(--t-/.test(d));
checar('nenhum font-size fora da escala', avulsos.length === 0,
  JSON.stringify(avulsos.slice(0, 6)));
```

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_shell.js`
Esperado: FALHA — `Cannot find module './contraste'`

- [ ] **Passo 3: implementar `tests/contraste.js`**

`razao(hexA, hexB)`: luminância relativa WCAG (canal/255, linearização `c <= 0.03928 ? c/12.92 : ((c+0.055)/1.055)**2.4`, pesos `.2126/.7152/.0722`), razão `(claro+0.05)/(escuro+0.05)`. Aceita `#rgb` e `#rrggbb`.
`lerTokens(css, tema)`: o bloco `:root {…}` para `'claro'`; o `:root:not([data-tema="claro"]) {…}` dentro do `@media (prefers-color-scheme: dark)` para `'escuro'`, com os valores do claro como base (o escuro só sobrescreve alguns). Devolve as declarações `--nome: valor` como mapa, valor em minúsculas e sem espaços.

- [ ] **Passo 4: rodar e ver falhar pelo motivo certo**

Roda: `node tests/test_pwa_shell.js`
Esperado: FALHA nos tokens que ainda não existem (não mais no require)

- [ ] **Passo 5: escrever os tokens em `pwa/styles.css`**

Nos dois blocos de tema, com os valores literais das restrições globais. Os três níveis de sombra precisam de valor próprio no escuro: hoje `--sombra` é `none` lá e `--plano`/`--superficie` quase não se distinguem, então um cartão sem borda e sem sombra sumiria.

- [ ] **Passo 6: trocar todo `font-size` do arquivo pelo token mais próximo**

Onde dois tamanhos vizinhos caem no mesmo token, é porque não precisavam ser dois. Não mexa em `font-weight`, `line-height` nem em nenhuma outra propriedade nesta passagem.

- [ ] **Passo 7: escrever o teste do movimento, e vê-lo falhar**

```js
checar('ha transicao em estado tocavel',
  /transition:[^;]*(140|160)ms/.test(css), 'nenhuma transicao de 160ms');
checar('a troca de passo tem sua propria duracao',
  /transition:[^;]*220ms/.test(css));
// Nada pode entrar na tela invisivel esperando animacao, e tudo para quando a
// pessoa pede menos movimento.
checar('movimento encerrado em prefers-reduced-motion',
  /@media \(prefers-reduced-motion: reduce\)/.test(css));
const blocoReduz = css.slice(css.indexOf('prefers-reduced-motion'));
checar('a reducao zera transicao e animacao',
  /transition:\s*none/.test(blocoReduz) && /animation:\s*none/.test(blocoReduz),
  blocoReduz.slice(0, 160));
```

Roda: `node tests/test_pwa_shell.js` · Esperado: FALHA nas quatro

- [ ] **Passo 8: escrever as transições**

160ms em estado tocável (`.tile-cat`, `.tecla`, `.chip-conta`, `.btn-principal`,
`.lanc`), 220ms na troca de passo da folha. O bloco de
`prefers-reduced-motion` zera `transition` e `animation` — e nenhum elemento
pode começar invisível esperando animação, porque ali ela não roda.

- [ ] **Passo 9: rodar as suítes**

Roda: `node tests/test_pwa_shell.js` e `node tests/test_pwa_fluxo.js`
Esperado: ambas PASSOU

- [ ] **Passo 10: commit**

```bash
git add pwa/styles.css tests/contraste.js tests/test_pwa_shell.js
git commit -m "feat(pwa): tokens do sistema visual, com contraste e movimento sob teste"
```

---

### Task 2: os 24 ícones

**Arquivos:**
- Criar: `pwa/icones.js`
- Modificar: `pwa/index.html` (ordem dos scripts), `pwa/sw.js` (`ARQUIVOS`)
- Teste: `tests/test_icones.js` (suíte nova)

**Interfaces:**
- Produz: `window.Icones = { svg(nome, tamanho), tem(nome), NOMES, CAIXA, TRACO }`.
  `svg` devolve a marcação do `<svg>` pronta (string), com `aria-hidden="true"`, `fill="none"`, `stroke="currentColor"`, `viewBox="0 0 24 24"`; `tamanho` padrão 22. Nome desconhecido devolve `''`.
  `NOMES` é o array dos 24 nomes.
- Consome: nada.

- [ ] **Passo 1: escrever o teste que falha**

`tests/test_icones.js`, no estilo das outras suítes JS (harness `checar`,
carregador `new Function('window', fonte)`). O carregador precisa de **dois**
arquivos — `icones.js` e `parser.js` — porque as últimas checagens comparam o
mapa com `Parser.CATEGORIAS_GASTO` e `Parser.ROTULOS`; chame-os de `I` e `P`:

```js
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
checar('nome desconhecido devolve vazio', I.svg('nao-existe') === '');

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
  const nums = (I.svg(n).match(/-?\d+(\.\d+)?/g) || []).map(Number);
  const fora = nums.filter((v) => v < -1 || v > 25);
  // width/height e stroke-width ficam fora dessa faixa de propósito
  checar(`${n} desenha dentro da caixa`, fora.every((v) => [22, 18, 24].includes(v)),
    `${n}: ${JSON.stringify(fora.slice(0, 4))}`);
}

// Toda categoria que o app conhece tem ícone — senão a linha fica com buraco.
checar('cobre CATEGORIAS_GASTO do parser',
  P.CATEGORIAS_GASTO.every((c) => I.tem(c)),
  JSON.stringify(P.CATEGORIAS_GASTO.filter((c) => !I.tem(c))));
checar('cobre as categorias de receita dos ROTULOS',
  CATEGORIAS_RECEITA.every((c) => P.ROTULOS[c] !== undefined));
```

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_icones.js`
Esperado: FALHA — `pwa/icones.js` não existe

- [ ] **Passo 3: implementar `pwa/icones.js`**

Mapa `nome → corpo do svg` (só `<path>`/`<circle>`/`<rect>`), e `svg()` montando a moldura. Regras de desenho, para o conjunto não virar 24 desenhos avulsos: silhueta dentro de uma área óptica de ~20px na caixa de 24, nenhum detalhe abaixo de 2px, curvas no mesmo raio aparente.

- [ ] **Passo 4: rodar e ver passar**

Roda: `node tests/test_icones.js`
Esperado: PASSOU

- [ ] **Passo 5: registrar o arquivo (foco de revisão 4)**

`pwa/index.html`: `<script src="./icones.js">` antes de `app.js`. `pwa/sw.js`: `'./icones.js'` em `ARQUIVOS`, e versão do cache para `gastos-v5`. Acrescente em `tests/test_pwa_shell.js` a checagem de que `sw` cacheia `./icones.js` e de que o script está no HTML na ordem certa.

- [ ] **Passo 6: rodar as suítes**

Roda: `node tests/test_icones.js`, `tests/test_pwa_shell.js`, `tests/test_pwa_fluxo.js`
Esperado: todas PASSOU

- [ ] **Passo 7: commit**

```bash
git add pwa/icones.js pwa/index.html pwa/sw.js tests/test_icones.js tests/test_pwa_shell.js
git commit -m "feat(pwa): 24 icones de traco num sistema so"
```

---

### Task 3: fonte, manifesto e ícone do app

**Arquivos:**
- Criar: `pwa/fontes/plus-jakarta-sans-{400,600,700,800}.woff2`
- Modificar: `pwa/styles.css` (`@font-face`, `body`), `pwa/index.html` (`theme-color`), `pwa/manifest.json`, `pwa/sw.js`, `pwa/gerar_icones.py`
- Teste: `tests/test_pwa_shell.js`

**Interfaces:**
- Consome: os tokens da Tarefa 1.
- Produz: a família `"Plus Jakarta Sans"` disponível por `@font-face` local.

- [ ] **Passo 1: escrever o teste que falha**

```js
// Foco de revisão 5: a fonte é do app, não da rede.
checar('fonte servida pelo proprio app',
  /@font-face/.test(css) && /fontes\/plus-jakarta-sans-400\.woff2/.test(css));
checar('sem link para o Google Fonts no HTML',
  !/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(html));
checar('sem @import de fonte no CSS', !/@import/.test(css));
checar('cadeia de reserva do sistema',
  /font-family:[^;]*Plus Jakarta Sans[^;]*system-ui/.test(css));
checar('font-display: swap', /font-display:\s*swap/.test(css));

// Foco de revisão 4
for (const p of ['400', '600', '700', '800']) {
  checar(`sw cacheia o peso ${p}`, sw.includes(`./fontes/plus-jakarta-sans-${p}.woff2`));
}

// O cromo do app instalado acompanha o acento.
checar('theme-color do HTML e o acento', /content="#1e40af"/i.test(html));
checar('manifest usa o acento',
  manifesto.theme_color.toLowerCase() === '#1e40af');
checar('fundo do manifest e o plano claro',
  manifesto.background_color.toLowerCase() === '#e8edf3');
checar('gerar_icones usa o acento novo',
  /30,\s*64,\s*175/.test(gerador), 'FUNDO ainda em teal');
```

(`manifesto` = `JSON.parse` de `manifest.json`; `gerador` = o texto de `gerar_icones.py`.)

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_shell.js`
Esperado: FALHA em todas as checagens novas

- [ ] **Passo 3: baixar os quatro pesos**

Subconjunto latino, de `fonts.gstatic.com`, para `pwa/fontes/`. **Se a rede recusar**, pare e registre: o plano não tem caminho alternativo que preserve a tipografia offline, e mandar de volta para o `<link>` é uma decisão do parceiro, não de quem implementa.

- [ ] **Passo 4: declarar e aplicar**

`@font-face` por peso com `font-display: swap`, e `body { font-family: "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif }`. A reserva importa: com `swap`, se o arquivo falhar o texto continua legível em vez de ficar invisível.

- [ ] **Passo 5: cromo do app instalado**

`theme-color` em `index.html`, `theme_color`/`background_color` em `manifest.json`, `FUNDO = (30, 64, 175)` em `gerar_icones.py`; rode o gerador com o python do `.venv` e confira que os três PNG mudaram. Versão do cache para `gastos-v6`.

- [ ] **Passo 6: rodar as suítes**

Roda: as cinco suítes JS
Esperado: todas PASSOU

- [ ] **Passo 7: commit**

```bash
git add pwa/fontes pwa/styles.css pwa/index.html pwa/manifest.json pwa/sw.js pwa/gerar_icones.py pwa/icons tests/test_pwa_shell.js
git commit -m "feat(pwa): fonte hospedada no app e cromo do instalado em azul"
```

---

### Task 4: a folha de lançamento e a de formulário

**Arquivos:**
- Modificar: `pwa/app.js` (`renderGrade`, `renderPassoValor`, `confirmacaoDeUm`, `verSaldo`, `verFaturas`, `verOrcamento`, `_apagar`, `itemLancamento`, as três frases de ajuda), `pwa/styles.css`, `pwa/index.html`, `pwa/sw.js`
- Teste: `tests/test_pwa_fluxo.js`, `tests/test_pwa_shell.js`

**Interfaces:**
- Consome: `Icones.svg` (Tarefa 2), os tokens (Tarefa 1).
- Produz: `#painel-valor` (o bloco escuro), e `selo(nome, texto)` em `app.js` — devolve `<span class="selo">` com ícone + texto, usado por toda confirmação.

- [ ] **Passo 1: escrever o teste que falha**

Em `tests/test_pwa_fluxo.js`:

```js
const a = carregarApp();
a.abrirFolha();

// Os tiles trocaram emoji por ícone.
const tile = a.dom.porId('tile-mercado');
checar('tile usa svg', tile.innerHTML.includes('<svg'));
checar('tile sem emoji', !/\p{Extended_Pictographic}/u.test(tile.innerHTML),
  tile.innerHTML.slice(0, 80));

a.dom.clicar('tile-mercado');
checar('o valor vive num painel escuro', a.dom.porId('painel-valor') !== null);
checar('o visor esta dentro do painel',
  a.dom.porId('painel-valor').querySelector('#valor-visor') !== null);

// A confirmação usa selo de ícone, não emoji (spec: "as respostas dentro do app").
for (const d of ['4', '5', '0', '0']) a.dom.clicar('tecla-' + d);
a.dom.clicar('btn-lancar');
const bolha = a.dom.porId('folha-resposta').filhos[0];
checar('confirmacao sem emoji',
  !/\p{Extended_Pictographic}/u.test(bolha.innerHTML), bolha.innerHTML.slice(0, 90));
checar('confirmacao traz o selo da categoria',
  bolha.innerHTML.includes('class="selo"') && bolha.innerHTML.includes('<svg'));
checar('confirmacao ainda mostra o valor', bolha.innerHTML.includes('45,00'));

// Saldo, faturas e orçamento também.
const b = carregarApp();
b.D.criarConta({ nome: 'Nubank', tipo: 'corrente', saldoInicialCentavos: 100000 });
b.D.criarConta({ nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17 });
for (const r of [b.verSaldo(), b.verFaturas(), b.verOrcamento()]) {
  checar('resposta sem emoji', !/\p{Extended_Pictographic}/u.test(r), r.slice(0, 90));
}
checar('saldo usa icone de tipo de conta', b.verSaldo().includes('<svg'));

// As frases de ajuda não citam mais o caractere do menu.
checar('ajuda nao cita o glifo do menu',
  !b.verSaldo().includes('⋯') && !b.verFaturas().includes('⋯'));
```

E em `tests/test_pwa_shell.js`: `.selo` e `#painel-valor` têm regra no CSS; a segunda folha (`.folha-titulo`, `.campo`, `.btn-principal`) usa os tokens novos.

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_fluxo.js`
Esperado: FALHA — tile ainda com emoji, sem `#painel-valor`, confirmação com emoji

- [ ] **Passo 3: trocar os ícones e montar o painel**

`renderGrade` e `itemLancamento` passam a chamar `Icones.svg`; `renderPassoValor` envolve rótulo e visor num `<div id="painel-valor">`. `selo(nome, texto)` é a peça compartilhada da confirmação — monte-a uma vez e use nas quatro respostas, senão elas divergem.

- [ ] **Passo 4: estilizar as duas folhas**

Tile, tecla, chip e campo perdem a borda e passam a ser carregados pelo preenchimento; divisores e contorno de cartão **mantêm** `--borda`. `.btn-principal` ganha `--sombra-acao`. A segunda folha (`#folha-form`) entra junto porque compartilha `.btn-principal`.

- [ ] **Passo 5: rodar as suítes**

Roda: as cinco suítes JS e as quatro Python
Esperado: todas PASSOU. As Python importam porque `brain.py` e o CLI **continuam** com emoji — é texto, e isso é não-objetivo declarado.

- [ ] **Passo 6: commit**

```bash
git add pwa/ tests/
git commit -m "feat(pwa): folha de lancamento na direcao Confianca"
```

---

### Task 5: tela de Início

**Arquivos:**
- Modificar: `pwa/app.js` (`renderResumo`, `renderContas`, `renderFaturas`, `renderOrcamento`, `renderCategorias`, `renderRecentes`), `pwa/styles.css`, `pwa/sw.js`
- Teste: `tests/test_pwa_fluxo.js`, `tests/test_pwa_shell.js`

**Interfaces:** consome `Icones.svg` e os tokens. Produz nada novo.

- [ ] **Passo 1: escrever o teste que falha**

```js
const a = carregarApp();
const cc = a.D.criarConta({ nome: 'Nubank', tipo: 'corrente', saldoInicialCentavos: 250000 });
const visa = a.D.criarConta({ nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17 });
a.D.registrar({ tipo: 'gasto', valorCentavos: 30000, categoria: 'compras',
  descricao: 'tenis', data: a.isoHoje(), contaId: visa });
a.D.definirOrcamento('mercado', 10000);
a.renderizar();

for (const id of ['contas-conteudo', 'faturas-conteudo', 'orcamento-conteudo',
  'recentes-conteudo', 'categorias-conteudo']) {
  checar(`${id} sem emoji`,
    !/\p{Extended_Pictographic}/u.test(a.dom.porId(id).innerHTML),
    a.dom.porId(id).innerHTML.slice(0, 80));
}
checar('contas usam icone de tipo', a.dom.porId('contas-conteudo').innerHTML.includes('<svg'));
checar('o saldo do mes NAO virou painel escuro',
  a.dom.porId('card-contas').innerHTML.indexOf('painel-valor') === -1);
```

O último é o anti-objetivo da escolha do parceiro: o escuro aparece **só** no teclado.

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_fluxo.js`
Esperado: FALHA nos `sem emoji`

- [ ] **Passo 3: trocar ícones e aplicar tokens**

Nenhuma reestruturação: cor, tipo, espaçamento e ícone. O gráfico de composição **continua em `--superficie`** e com os slots intactos.

- [ ] **Passo 4: rodar as suítes e commitar**

Roda: as nove suítes · Esperado: todas PASSOU

```bash
git add pwa/ tests/
git commit -m "feat(pwa): tela de Inicio na direcao Confianca"
```

---

### Task 6: tela de Transações

**Arquivos:**
- Modificar: `pwa/app.js` (`renderTransacoes`, `itemLancamento`, `diaCompleto`), `pwa/styles.css`, `pwa/sw.js`
- Teste: `tests/test_pwa_fluxo.js`

- [ ] **Passo 1: escrever o teste que falha**

```js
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
checar('gasto tem icone', html.includes('<svg'));
// Receita e transferência são os dois casos que o mapa de 13 não cobria.
checar('receita tem icone proprio', html.includes(a.Icones.svg('salario', 22).slice(0, 40)));
checar('transferencia tem icone proprio',
  html.includes(a.Icones.svg('transferencia', 22).slice(0, 40)));
```

(Acrescente `Icones` à lista do `return` do carregador em `tests/test_pwa_fluxo.js`.)

- [ ] **Passo 2: rodar e ver falhar** — `node tests/test_pwa_fluxo.js`, FALHA nos três

- [ ] **Passo 3: aplicar** — ícones por tipo e categoria, tokens, marcas de parcela e conta

- [ ] **Passo 4: rodar as nove suítes e commitar**

```bash
git add pwa/ tests/
git commit -m "feat(pwa): tela de Transacoes na direcao Confianca"
```

---

### Task 7: cromo — cabeçalho, menu e navegação

**Arquivos:**
- Modificar: `pwa/index.html` (cabeçalho, menu, navegação), `pwa/app.js`, `pwa/styles.css`, `pwa/sw.js`
- Teste: `tests/test_pwa_shell.js`, `tests/test_pwa_fluxo.js`

- [ ] **Passo 1: escrever o teste que falha**

A guarda geral do objetivo — o foco de revisão 3:

```js
// Nenhum emoji sobra na interface do app. Esta é a checagem que fecha o
// objetivo inteiro: vale para o HTML e para todo texto que o JS escreve.
const emojiNoHtml = (html.match(/\p{Extended_Pictographic}/gu) || []);
checar('index.html sem emoji', emojiNoHtml.length === 0,
  JSON.stringify(emojiNoHtml.slice(0, 8)));
const emojiNoJs = (app.match(/\p{Extended_Pictographic}/gu) || []);
checar('app.js sem emoji', emojiNoJs.length === 0,
  JSON.stringify(emojiNoJs.slice(0, 8)));

// O bot continua com emoji — é texto, e é não-objetivo declarado.
const brain = fs.readFileSync(path.join(__dirname, '..', 'app', 'brain.py'), 'utf8');
checar('o bot mantem os emoji', /\p{Extended_Pictographic}/u.test(brain));
```

E, no fluxo, que o menu e a navegação continuam funcionando depois da troca:

```js
const a = carregarApp();
a.dom.clicar('menu-btn');
checar('menu abre', a.dom.porId('menu').hidden === false);
a.dom.clicar('nova-conta');
checar('item do menu ainda funciona', a.dom.porId('folha-form').hidden === false);
checar('botao de icone tem nome acessivel',
  a.dom.porId('menu-btn').getAttribute('aria-label') !== null);
```

- [ ] **Passo 2: rodar e ver falhar** — FALHA listando os emoji que sobraram

- [ ] **Passo 3: trocar o cromo**

Menu, cabeçalho, navegação, botão de instalar e setas de mês. Todo botão só de ícone precisa de `aria-label` — o rótulo visível some junto com o emoji.

- [ ] **Passo 4: rodar as nove suítes e commitar**

```bash
git add pwa/ tests/
git commit -m "feat(pwa): cromo sem emoji, com nome acessivel em cada icone"
```

---

### Task 8: README e publicação

- [ ] **Passo 1: atualizar o README** — a seção do PWA descreve o sistema (paleta, escala, ícones) e o que ficou de fora de propósito (o bot mantém emoji). Atualize a contagem de checagens e a nota sobre a paleta validada, que continua verdadeira.
- [ ] **Passo 2: subir o cache** para a versão final da leva.
- [ ] **Passo 3: rodar as nove suítes** · Esperado: todas PASSOU
- [ ] **Passo 4: commit**

```bash
git add README.md pwa/sw.js
git commit -m "docs: sistema visual no README"
```
