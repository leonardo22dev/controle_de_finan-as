# Lançamento rápido no app — plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use superpowers:subagent-driven-development (recomendado) ou superpowers:executing-plans para implementar tarefa a tarefa. Os passos usam caixa (`- [ ]`) para acompanhamento.

**Objetivo:** dar ao app um caminho de lançamento por toque — grade de categorias e teclado numérico próprio — sem tocar no campo de digitar.

**Arquitetura:** a folha do `+` ganha dois passos no mesmo elemento: grade de categorias e, depois do toque, visor de valor com teclado. A gravação reaproveita `D.registrar()`, o mesmo caminho da frase digitada, então resposta, migração e testes de dados valem para os dois.

**Pilha:** JS puro no padrão de `pwa/` (scripts de navegador publicando em `window.X`), testes em node sem navegador.

**Spec:** [`docs/superpowers/specs/2026-12-23-lancamento-rapido-design.md`](../specs/2026-12-23-lancamento-rapido-design.md)

## Restrições globais

- Valor em centavo inteiro; nenhum float chega ao armazenamento.
- Sem dependência nova. JS puro, mesmo estilo do resto de `pwa/`.
- Alvo de toque mínimo 44px; funciona a partir de 320px de largura.
- Tema claro e escuro pelos tokens que já existem em `styles.css`; todo token novo precisa de valor nos dois.
- Código, nomes e comentários em português.
- Ordem fixa de fallback das categorias, literal: `mercado, alimentacao, transporte, moradia, saude, lazer, compras, assinaturas, educacao, servicos, outros`.
- Janela da reordenação: últimos **90 dias**.
- Entrada de valor da direita para a esquerda, em centavos, **sem tecla de vírgula**.

## Nota da autorrevisão

A primeira versão deste plano testava vários comportamentos procurando texto no
fonte (`app.includes('valorAtual = 0')`). Isso passa mesmo com a lógica errada e
quebra a cada renomeação — não é teste, é adivinhação. A Tarefa 0 existe para
resolver isso: um DOM de mentira com o suficiente para disparar toque de
verdade, e aí todo passo abaixo testa comportamento.

## Foco de revisão

Casos que a spec implica mas nenhum passo abaixo exercita por si só; cada um ganhou teste na tarefa dona do código.

1. **Toque repetido em "Lançar"** — dois toques rápidos não podem gravar dois lançamentos. (Tarefa 5)
2. **Valor absurdo por dígito acumulado** — teclar quinze dígitos não pode virar um número que estoura a formatação nem o `Number.isInteger`. (Tarefa 3)
3. **Voltar da grade e escolher outra categoria** — o valor digitado antes não pode vazar para a categoria nova. (Tarefa 3)
4. **Conta lembrada que foi arquivada** — a fileira não pode apontar para conta que saiu da lista. (Tarefa 4)
5. **Mês visível diferente do corrente** — lançar pela grade grava em hoje; a tela precisa voltar ao mês corrente, senão a confirmação some. (Tarefa 5)

---

### Task 0: DOM de mentira para testar interação

**Arquivos:**
- Criar: `tests/dom-falso.js`
- Modificar: `tests/test_pwa_fluxo.js` (passa a usar o novo DOM)

**Interfaces:**
- Produz: `criarDomFalso() -> { document, porId(id), clicar(id), digitar(id, valor) }`
  — `document` com `createElement`, `querySelector('#id')`, `querySelectorAll`,
  `getElementById`, e elementos com `innerHTML`, `textContent`, `hidden`,
  `disabled`, `dataset`, `classList`, `addEventListener` e `click()` que
  propaga ao ancestral (a folha usa um ouvinte só, delegado).
- Produz: `montarArvore(html, raiz)` — transforma o HTML gerado pelo app em
  elementos consultáveis, para que `porId` e `clicar` achem o que o app acabou
  de escrever em `innerHTML`.

Por que isto antes de tudo: sem um DOM que receba clique, a grade e o teclado só
dariam para testar procurando texto no fonte. O `innerHTML` do app é montado por
string, então o DOM falso precisa saber ler essa string de volta — é o que
`montarArvore` faz. Um analisador de HTML completo é desnecessário: basta
reconhecer `id`, `class`, `data-*`, `hidden` e `disabled` nas etiquetas de
abertura.

- [ ] **Passo 1: escrever o teste que falha**

Em `tests/dom-falso.test.js` (suíte própria, pequena):

```js
const { criarDomFalso, montarArvore } = require('./dom-falso');
const d = criarDomFalso();
d.document.querySelector('#alvo');                     // não explode com null
montarArvore('<button id="b1" class="tecla" data-tecla="7">7</button>',
  d.raiz);
checar('acha por id', d.porId('b1') !== null);
checar('lê data-*', d.porId('b1').dataset.tecla === '7');
checar('lê class', d.porId('b1').classList.contains('tecla'));
let vezes = 0;
d.raiz.addEventListener('click', () => { vezes += 1; });
d.clicar('b1');
checar('clique propaga para o ancestral', vezes === 1, String(vezes));
checar('closest acha o ancestral certo',
  d.porId('b1').closest('.tecla') === d.porId('b1'));
montarArvore('<button id="b2" disabled>x</button>', d.raiz);
checar('lê disabled', d.porId('b2').disabled === true);
```

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/dom-falso.test.js`
Esperado: FALHA — módulo não encontrado

- [ ] **Passo 3: implementar `tests/dom-falso.js`**

Exporta por `module.exports` (é utilitário de teste, não vai para o navegador).
`montarArvore` usa uma expressão regular sobre as etiquetas de abertura para
extrair `id`, `class`, `data-*`, `hidden` e `disabled`, e registra cada
elemento num mapa por id. `click()` chama os ouvintes do próprio elemento e
sobe até a raiz, com `e.target` apontando para o elemento clicado — é disso que
a delegação de eventos do app depende.

- [ ] **Passo 4: rodar e ver passar**

Roda: `node tests/dom-falso.test.js`
Esperado: PASSOU

- [ ] **Passo 5: trocar o DOM de mentira do teste de fluxo pelo novo**

`tests/test_pwa_fluxo.js` tem hoje um `domFalso()` interno que só serve ao
`escapar()`. Substitua pelo módulo novo e rode: as 40 checagens que já existem
precisam continuar passando.

Roda: `node tests/test_pwa_fluxo.js`
Esperado: PASSOU, 40 checagens

- [ ] **Passo 6: commit**

```bash
git add tests/dom-falso.js tests/dom-falso.test.js tests/test_pwa_fluxo.js
git commit -m "test: DOM de mentira com clique, para testar interacao do PWA"
```

---

### Task 1: consulta das categorias mais usadas

**Arquivos:**
- Modificar: `pwa/dados.js` (junto das demais consultas)
- Teste: `tests/test_pwa_dados.js`

**Interfaces:**
- Consome: `total`, `noIntervalo` e o `dados.lancamentos` já existentes no módulo.
- Produz: `categoriasMaisUsadas(inicio, fim) -> string[]` — categorias de **gasto** no período, da mais frequente para a menos, desempate pela ordem de `ORDEM_PADRAO`. Sempre devolve as 11 categorias, mesmo sem histórico.
- Produz: `ORDEM_PADRAO` — array exportado com a ordem fixa da seção de restrições.

- [ ] **Passo 1: escrever o teste que falha**

Em `testarCategoriasMaisUsadas()`, registrado no `main()`:

```js
const { D, cc } = cenario();
checar('sem histórico devolve a ordem fixa',
  igual(D.categoriasMaisUsadas('2026-01-01', '2026-12-31'), D.ORDEM_PADRAO));
checar('sempre devolve as 11',
  D.categoriasMaisUsadas('2026-01-01', '2026-12-31').length === 11);
// três lançamentos de lazer e um de mercado -> lazer na frente
// (lazer é o 6º da ordem fixa, mercado o 1º: só a frequência explica a troca)
for (const d of ['2026-03-01', '2026-03-02', '2026-03-03']) {
  D.registrar({ tipo: 'gasto', valorCentavos: 1000, categoria: 'lazer',
    descricao: 'x', data: d, contaId: cc });
}
D.registrar({ tipo: 'gasto', valorCentavos: 9000, categoria: 'mercado',
  descricao: 'y', data: '2026-03-04', contaId: cc });
const ordem = D.categoriasMaisUsadas('2026-03-01', '2026-03-31');
checar('mais frequente vem primeiro', ordem[0] === 'lazer', ordem[0]);
checar('conta frequência, não valor', ordem[1] === 'mercado', ordem[1]);
checar('categoria sem uso continua na lista', ordem.includes('saude'));
// fora da janela não conta
checar('gasto fora do período não reordena',
  D.categoriasMaisUsadas('2026-05-01', '2026-05-31')[0] === 'mercado');
// transferência não é gasto e não pode reordenar nada
const carteira = D.criarConta({ nome: 'Carteira', tipo: 'dinheiro' });
D.transferir({ valorCentavos: 50000, origemId: cc, destinoId: carteira,
  data: '2026-03-05' });
checar('transferência não entra na ordem',
  !D.categoriasMaisUsadas('2026-03-01', '2026-03-31').includes('transferencia'));
```

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_dados.js`
Esperado: FALHA — `D.categoriasMaisUsadas is not a function`

- [ ] **Passo 3: implementar `categoriasMaisUsadas(inicio, fim)` e `ORDEM_PADRAO` em `pwa/dados.js`**

Conta ocorrências de `tipo === 'gasto'` no intervalo por categoria; ordena por contagem decrescente e, no empate, pelo índice em `ORDEM_PADRAO`. Concatena as categorias não usadas na ordem fixa. Ambos entram no objeto devolvido por `criarDados`.

- [ ] **Passo 4: rodar e ver passar**

Roda: `node tests/test_pwa_dados.js`
Esperado: PASSOU, saída limpa

- [ ] **Passo 5: commit**

```bash
git add pwa/dados.js tests/test_pwa_dados.js
git commit -m "feat(pwa): consulta de categorias mais usadas no periodo"
```

---

### Task 2: grade de categorias na folha

**Arquivos:**
- Modificar: `pwa/index.html` (dentro de `#folha`, acima de `#form`)
- Modificar: `pwa/app.js` (renderização e troca de passo)
- Modificar: `pwa/styles.css`
- Teste: `tests/test_pwa_shell.js`

**Interfaces:**
- Consome: `categoriasMaisUsadas` e `ORDEM_PADRAO` da Tarefa 1; `Parser.ROTULOS` e `Parser.ICONES`.
- Produz: `renderGrade()` — preenche `#grade-categorias`; `irParaPasso(qual, categoria)` com `qual` em `'grade' | 'valor'`.
- Produz no HTML: `#passo-grade`, `#grade-categorias`, `#passo-valor`, e a classe `.tile-cat` com `data-cat` em cada botão.

- [ ] **Passo 1: escrever o teste que falha**

Em `tests/test_pwa_shell.js`, no grupo de containers:

```js
checar('passo da grade existe', html.includes('id="passo-grade"'));
checar('passo do valor existe', html.includes('id="passo-valor"'));
checar('grade tem container', html.includes('id="grade-categorias"'));
checar('passo do valor começa escondido',
  /id="passo-valor"[^>]*hidden/.test(html));
checar('a grade é preenchida pelo JS', app.includes('#grade-categorias'));
checar('tile tem estilo', css.includes('.tile-cat'));
// As pílulas-exemplo que gravavam valor inventado saíram.
checar('pílula-exemplo de gasto removida',
  !html.includes('data-t="gastei 45 no mercado"'));
checar('pílula-exemplo de parcelamento removida',
  !html.includes('em 12x no cartão"'));
checar('pílulas de consulta continuam',
  html.includes('data-t="qual meu saldo?"'));
```

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_shell.js`
Esperado: FALHA nos ids e na classe que ainda não existem

- [ ] **Passo 3: implementar a grade**

No `index.html`: envolver o conteúdo atual da folha num `<div id="passo-grade">` contendo `<div id="grade-categorias" role="group" aria-label="Escolha a categoria">`, o formulário de texto e as pílulas de consulta; acrescentar `<div id="passo-valor" hidden>` vazio. Remover os dois `data-t` de exemplo que gravam lançamento; manter os de consulta.

No `app.js`: `renderGrade()` monta um `<button class="tile-cat" data-cat="…">` por categoria na ordem de `categoriasMaisUsadas` dos últimos 90 dias, com ícone e rótulo. `irParaPasso(qual, categoria)` alterna o `hidden` dos dois passos. `abrirFolha()` chama `renderGrade()` e volta ao passo `'grade'` — **a ordem é calculada aqui, na abertura, e em nenhum outro lugar** (restrição da spec: a grade não se mexe embaixo do dedo).

No `styles.css`: `.grade-cat` em `grid-template-columns: repeat(3, 1fr)`, `.tile-cat` com `min-height: 72px`, ícone acima do rótulo, rótulo em duas linhas no máximo.

- [ ] **Passo 4: rodar e ver passar**

Roda: `node tests/test_pwa_shell.js` e `node tests/test_pwa_fluxo.js`
Esperado: ambos PASSOU (o fluxo não pode regredir)

- [ ] **Passo 5: commit**

```bash
git add pwa/index.html pwa/app.js pwa/styles.css tests/test_pwa_shell.js
git commit -m "feat(pwa): grade de categorias na folha de lancamento"
```

---

### Task 3: visor do valor e teclado

**Arquivos:**
- Modificar: `pwa/app.js`
- Modificar: `pwa/styles.css`
- Teste: `tests/test_pwa_fluxo.js`

**Interfaces:**
- Consome: `irParaPasso` da Tarefa 2.
- Produz: `centavosComDigito(centavos, digito) -> number` e `centavosSemDigito(centavos) -> number`, puras.
- Produz: `renderPassoValor(categoria)` — monta `#passo-valor` com `#valor-visor`, as teclas `.tecla[data-tecla]` e `#btn-lancar`.
- Nota para quem executa: acrescente `centavosComDigito` e `centavosSemDigito` à lista do `return` no carregador de `tests/test_pwa_fluxo.js` para poder testá-las.

- [ ] **Passo 1: escrever o teste que falha**

Em `tests/test_pwa_fluxo.js`, grupo `entrada de valor por dígito`:

```js
const { centavosComDigito: mais, centavosSemDigito: menos } = carregarApp();
// Entrada da direita para a esquerda, como maquininha: 4,5,9,0 -> R$ 45,90
let v = 0;
for (const d of [4, 5, 9, 0]) v = mais(v, d);
checar('acumula em centavos', v === 4590, String(v));
checar('primeiro dígito vira centavo', mais(0, 5) === 5, String(mais(0, 5)));
checar('zero à esquerda não cresce', mais(0, 0) === 0, String(mais(0, 0)));
checar('apagar remove o último dígito', menos(4590) === 459, String(menos(4590)));
checar('apagar no zero continua zero', menos(0) === 0, String(menos(0)));
// Foco de revisão 2: dígito demais não pode estourar a formatação.
let grande = 0;
for (let i = 0; i < 15; i++) grande = mais(grande, 9);
checar('para no teto em vez de estourar', grande <= 99999999999,
  String(grande));
checar('continua inteiro', Number.isInteger(grande), String(grande));
```

E, no grupo do fluxo da grade, agora pelo DOM de mentira da Tarefa 0:

```js
// Foco de revisão 3: valor não vaza entre categorias.
const a = carregarApp();              // já com o DOM falso montado
a.abrirFolha();
a.dom.clicar('tile-mercado');
for (const t of ['4', '5']) a.dom.clicar('tecla-' + t);
checar('visor acumula', a.dom.porId('valor-visor').textContent.includes('0,45'),
  a.dom.porId('valor-visor').textContent);
a.dom.clicar('btn-voltar');
a.dom.clicar('tile-lazer');
checar('categoria nova começa do zero',
  a.dom.porId('valor-visor').textContent.includes('0,00'),
  a.dom.porId('valor-visor').textContent);
checar('Lançar nasce travado', a.dom.porId('btn-lancar').disabled === true);
a.dom.clicar('tecla-1');
checar('Lançar destrava com valor', a.dom.porId('btn-lancar').disabled === false);
a.dom.clicar('tecla-C');
checar('C zera e trava de novo', a.dom.porId('btn-lancar').disabled === true);
```

Isso exige que cada botão gerado tenha id previsível: `tile-<categoria>`,
`tecla-<tecla>`, `btn-voltar`, `btn-lancar`, `valor-visor`.

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_fluxo.js`
Esperado: FALHA — `mais is not a function`

- [ ] **Passo 3: implementar o visor e o teclado**

`centavosComDigito`: `centavos * 10 + digito`, limitado a `99999999999` (R$ 999.999.999,99) — acima disso devolve o valor anterior, em vez de crescer sem limite. `centavosSemDigito`: `Math.floor(centavos / 10)`.

`renderPassoValor(categoria)` monta: cabeçalho com `‹ voltar` e a categoria escolhida; `#valor-visor` mostrando `brl(valorAtual)`; teclas `1-9`, `C`, `0`, `⌫` como `<button class="tecla" data-tecla="…">`; `#btn-lancar`. **`valorAtual = 0` a cada chamada** (foco de revisão 3). `#btn-lancar` nasce com `disabled` e só habilita quando `valorAtual > 0` (anti-objetivo: nunca gravar valor que ninguém quis). Um ouvinte único na folha trata as teclas, pelo mesmo motivo do formulário de contas: o conteúdo é remontado a cada abertura.

`styles.css`: `.teclado` em `repeat(3, 1fr)`, `.tecla` com `min-height: 56px` e `font-variant-numeric: tabular-nums`; `#valor-visor` grande, tabular, alinhado à direita.

- [ ] **Passo 4: rodar e ver passar**

Roda: `node tests/test_pwa_fluxo.js`
Esperado: PASSOU

- [ ] **Passo 5: commit**

```bash
git add pwa/app.js pwa/styles.css tests/test_pwa_fluxo.js
git commit -m "feat(pwa): visor e teclado numerico do lancamento rapido"
```

---

### Task 4: fileira de contas com memória

**Arquivos:**
- Modificar: `pwa/app.js`
- Modificar: `pwa/styles.css`
- Teste: `tests/test_pwa_fluxo.js`

**Interfaces:**
- Consome: `renderPassoValor` da Tarefa 3; `D.contas()`, `D.obterConta()`.
- Produz: `contaLembrada() -> number | null` e `lembrarConta(id)`, persistindo em `localStorage` na chave `financebot.ultima-conta`.
- Produz no HTML gerado: `.chip-conta[data-conta]`, dentro de `#fileira-contas`.

- [ ] **Passo 1: escrever o teste que falha**

```js
const { contaLembrada, lembrarConta, D } = carregarApp();
checar('sem nada lembrado devolve null', contaLembrada() === null);
const cc = D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
lembrarConta(cc);
checar('lembra a conta escolhida', contaLembrada() === cc, String(contaLembrada()));
// Foco de revisão 4: conta arquivada não pode continuar sendo a lembrada.
D.arquivarConta(cc);
checar('conta arquivada deixa de ser lembrada', contaLembrada() === null,
  String(contaLembrada()));
// Sem conta cadastrada a fileira não aparece — a maioria começa assim.
const vazio = carregarApp();
vazio.abrirFolha();
vazio.dom.clicar('tile-mercado');
checar('fileira some quando não há conta',
  vazio.dom.porId('fileira-contas') === null);

const comConta = carregarApp();
const n1 = comConta.D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
comConta.abrirFolha();
comConta.dom.clicar('tile-mercado');
checar('fileira aparece com conta',
  comConta.dom.porId('fileira-contas') !== null);
checar('a conta vem marcada',
  comConta.dom.porId('chip-conta-' + n1).classList.contains('ativo'));
```

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_fluxo.js`
Esperado: FALHA — `contaLembrada is not a function`

- [ ] **Passo 3: implementar a fileira**

`contaLembrada()` lê a chave, confere com `D.obterConta()` **e** se a conta não está arquivada; qualquer falha devolve `null` e limpa a chave. `lembrarConta(id)` grava, em try/catch (o armazenamento pode recusar). `renderPassoValor` passa a montar `#fileira-contas` com um `.chip-conta` por conta ativa, marcando a lembrada; a fileira inteira só é emitida se `D.contas().length > 0`. Tocar num chip troca a marcação, sem sair do passo.

- [ ] **Passo 4: rodar e ver passar**

Roda: `node tests/test_pwa_fluxo.js` e `node tests/test_pwa_dados.js`
Esperado: ambos PASSOU

- [ ] **Passo 5: commit**

```bash
git add pwa/app.js pwa/styles.css tests/test_pwa_fluxo.js
git commit -m "feat(pwa): fileira de contas no lancamento rapido, com memoria"
```

---

### Task 5: lançar pela grade

**Arquivos:**
- Modificar: `pwa/app.js`
- Teste: `tests/test_pwa_fluxo.js`

**Interfaces:**
- Consome: tudo das tarefas 2 a 4.
- Produz: `lancarRapido(categoria, centavos, contaId) -> string` — grava por `D.registrar` e devolve o mesmo HTML de confirmação que a frase digitada produz.
- Nota: o carregador do teste precisa devolver, além de `lancarRapido`:
  `abrirFolha`, `moverMes`, `ehMesCorrente`, `D` e o `dom` da Tarefa 0.

- [ ] **Passo 1: escrever o teste que falha**

```js
const { lancarRapido, D } = carregarApp();
const cc = D.criarConta({ nome: 'Nubank', tipo: 'corrente',
  saldoInicialCentavos: 100000 });

const r = limpo(lancarRapido('mercado', 4590, cc));
checar('grava um lançamento', D.estado().lancamentos.length === 1);
checar('grava em centavos', D.estado().lancamentos[0].valorCentavos === 4590);
checar('categoria escolhida', D.estado().lancamentos[0].categoria === 'mercado');
checar('descrição é o nome da categoria',
  D.estado().lancamentos[0].descricao === 'mercado',
  D.estado().lancamentos[0].descricao);
checar('data é hoje', D.estado().lancamentos[0].data === isoDeHoje());
checar('vai para a conta escolhida', D.estado().lancamentos[0].contaId === cc);
checar('confirmação mostra o valor', r.includes('R$ 45,90'), r);
checar('confirmação igual à da frase digitada', r.includes('Mercado'), r);
checar('baixa o saldo da conta', D.saldoConta(cc) === 100000 - 4590,
  String(D.saldoConta(cc)));

// Mesmo caminho do texto: aviso de orçamento aparece aqui também.
D.definirOrcamento('lazer', 10000);
checar('avisa estouro de orçamento',
  /estourou/i.test(limpo(lancarRapido('lazer', 15000, cc))));

// Sem conta cadastrada o lançamento nasce sem conta, e isso é válido.
const { lancarRapido: lr2, D: D2 } = carregarApp();
lr2('mercado', 1000, null);
checar('sem conta continua valendo', D2.estado().lancamentos[0].contaId === null);

// Foco de revisão 1: toque repetido não duplica.
const t = carregarApp();
t.abrirFolha();
t.dom.clicar('tile-mercado');
for (const d of ['4', '5', '0', '0']) t.dom.clicar('tecla-' + d);
t.dom.clicar('btn-lancar');
t.dom.clicar('btn-lancar');        // segundo toque, antes de qualquer render
checar('toque repetido não duplica', t.D.estado().lancamentos.length === 1,
  String(t.D.estado().lancamentos.length));

// Foco de revisão 5: a confirmação não pode sumir porque a pessoa estava
// olhando outro mês.
const m = carregarApp();
m.moverMes(-1);
m.abrirFolha();
m.dom.clicar('tile-mercado');
m.dom.clicar('tecla-5');
m.dom.clicar('btn-lancar');
checar('volta ao mês corrente depois de lançar', m.ehMesCorrente() === true);
```

- [ ] **Passo 2: rodar e ver falhar**

Roda: `node tests/test_pwa_fluxo.js`
Esperado: FALHA — `lancarRapido is not a function`

- [ ] **Passo 3: implementar a gravação**

`lancarRapido(categoria, centavos, contaId)` chama `D.registrar({ tipo: 'gasto', valorCentavos: centavos, categoria, descricao: categoria, data: isoHoje(), contaId })` e monta a confirmação pelo mesmo trecho que `registrar()` usa — extraia esse trecho para uma função comum em vez de duplicar o HTML, senão as duas confirmações divergem com o tempo.

`lancarPelaGrade()` (ouvinte do `#btn-lancar`): desabilita o botão **antes** de gravar e só reabilita no retorno ao passo da grade (foco de revisão 1); chama `lancarRapido` com a conta marcada; mostra a resposta com `bolha(...)`; chama `lembrarConta`; devolve `mesVisivel` ao mês corrente (foco de revisão 5); `renderizar()`; volta ao passo `'grade'`.

- [ ] **Passo 4: rodar a suíte inteira**

Roda: as quatro suítes Python e as quatro JS
Esperado: tudo PASSOU, saída limpa

- [ ] **Passo 5: commit**

```bash
git add pwa/app.js tests/test_pwa_fluxo.js
git commit -m "feat(pwa): lancar pela grade grava igual a frase digitada"
```

---

### Task 6: README e publicação

**Arquivos:**
- Modificar: `README.md`
- Modificar: `pwa/sw.js` (versão do cache)

- [ ] **Passo 1: subir a versão do cache**

`gastos-v3` → `gastos-v4`. Sem isso o service worker continua servindo os arquivos antigos indefinidamente (estratégia cache-first).

- [ ] **Passo 2: atualizar o README**

Na seção do PWA: descrever os dois caminhos de lançamento (grade e frase) e registrar que a ordem da grade segue o uso dos últimos 90 dias. Acrescentar à tabela "o que ainda difere" que o bot não tem a grade.

- [ ] **Passo 3: rodar tudo e conferir a amarração**

Roda: as oito suítes
Esperado: tudo PASSOU

- [ ] **Passo 4: commit**

```bash
git add README.md pwa/sw.js
git commit -m "docs: lancamento rapido no README; cache do PWA para v4"
```
