# Armazenamento durável — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer com que ninguém perca o histórico por causa de uma regra de
armazenamento do navegador que a pessoa não tem como conhecer.

**Architecture:** Três camadas independentes sobre o que já existe. (1) Pedir
persistência ao navegador e mostrar o resultado. (2) Uma barra de aviso que só
aparece quando há dado a perder e o app não está instalado. (3) O fluxo de
instalação baixa o backup antes, e a tela vazia do app instalado oferece
importar. Nada toca `pwa/dados.js`: é fluxo e aviso, não esquema.

**Tech Stack:** HTML/CSS/JS de navegador, sem dependências, sem build.
`navigator.storage` (Storage API), `matchMedia('(display-mode: standalone)')`,
`navigator.standalone`. Testes em node com o arnês próprio do repositório.

**Spec:** [2026-12-27-armazenamento-duravel-design.md](../specs/2026-12-27-armazenamento-duravel-design.md)

## Global Constraints

- Dinheiro é sempre inteiro de centavos. Nunca float.
- Sem dependências, sem CDN, sem build. Scripts de navegador publicando em `window.X`.
- **Nada muda em `pwa/dados.js`.** O `migrar()` e os quatro saneadores ficam como estão.
- Nenhum ícone novo: `instalar`, `exportar` e `importar` já existem em `pwa/icones.js`.
- Sem emoji. Conferir com node e `/\p{Extended_Pictographic}/u` — `grep -P` falha em silêncio nesta máquina.
- Subir o cache do service worker em `pwa/sw.js` (hoje `gastos-v14`) para `gastos-v15`.
- Alvo de toque de 44px, tokens do sistema visual. A cor de atenção é `--aviso` / `--aviso-bg`, e o modificador estabelecido é `.alerta` (ver `pwa/styles.css:707-715`).
- Comentários em português explicando o **porquê**, não o quê.
- **A guarda de atributo interpolado** (`tests/test_pwa_shell.js`) vale para todo HTML novo: valor interpolado em atributo passa por `escaparAtributo` ou ganha isenção com motivo escrito.
- **Proibido bloquear o lançamento** em qualquer momento (anti-objetivo 3 da spec).
- **Espelho Python não se aplica:** a bateria espelhada cobre regras de fatura e parcela, que existem nos dois lados. Armazenamento de navegador é só do PWA. Nada em `tests/test_financas.py`.

## Review Focus

1. **`navigator.storage` ausente por completo** (Safari antigo, e o DOM falso dos testes): a carga da página não pode estourar. É a API mais nova que este plano encosta — Tarefa 1 testa isso.
2. **`persist()` que REJEITA em vez de devolver `false`**: alguns navegadores rejeitam a promessa. A pessoa deve ver "não garantido", nunca um erro — Tarefa 1.
3. **`estimate()` devolvendo campo indefinido ou cota `0`**: qualquer porcentagem vira `NaN` ou divisão por zero na tela — Tarefa 1.
4. **A barra aparecendo dentro do app instalado** (falso positivo): `navigator.standalone` é `undefined` fora do iOS e `matchMedia` pode faltar no DOM falso. Um aviso de perda de dados dentro do app instalado destrói a confiança — Tarefa 2.
5. **A oferta de importar aparecendo para quem nunca usou a aba**: todo mundo instala com acervo vazio na primeira vez. A oferta tem de ser ADITIVA ao "Toque no + para começar", nunca substituí-lo, senão o primeiro uso de todo mundo sugere que falta restaurar algo — Tarefa 3.

---

## Estrutura de arquivos

- `pwa/app.js` — três funções novas de armazenamento, a barra, o fluxo de instalação e a tela vazia. É onde já vivem `jaInstalado()`, `ehIOS()`, `exportar()` e `importar()`.
- `pwa/index.html` — a barra (um elemento) e o item de menu.
- `pwa/styles.css` — o estilo da barra.
- `pwa/sw.js` — a versão do cache.
- `tests/test_pwa_shell.js` — amarração HTML/CSS/JS e as guardas.
- `tests/test_pwa_fluxo.js` — comportamento com toque de verdade no DOM falso.
- `README.md` — a seção "O preço de não ter servidor" ganha a regra dos 7 dias.

---

### Task 1: Persistência e a saúde do armazenamento

**Files:**
- Modify: `pwa/app.js`, `pwa/index.html` (item de menu)
- Test: `tests/test_pwa_shell.js`, `tests/test_pwa_fluxo.js`

**Interfaces:**
- Consumes: nada de tarefas anteriores.
- Produces: `async function pedirPersistencia(): Promise<boolean>` e
  `async function saudeDoArmazenamento(): Promise<{persistido: boolean, usado: number|null, cota: number|null}>`.
  A Tarefa 2 não usa nenhuma das duas; a Tarefa 3 também não. São independentes.

- [ ] **Step 1: Write the failing tests**

Em `tests/test_pwa_fluxo.js`, com `navigator.storage` ausente, presente-e-concedendo, presente-e-recusando, e presente-e-rejeitando:

```js
checar('sem Storage API o app carrega mesmo assim', !estourou, detalhe);
checar('persist concedido devolve true', await a.pedirPersistencia() === true);
checar('persist recusado devolve false', await a.pedirPersistencia() === false);
checar('persist que rejeita devolve false em vez de estourar', await a.pedirPersistencia() === false);
checar('sem Storage API a saude diz nao persistido e nao sabe o espaco',
  s.persistido === false && s.usado === null && s.cota === null);
checar('cota zero nao vira NaN na tela', !/NaN/.test(textoDaFolha));
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node tests/test_pwa_fluxo.js`
Expected: FAIL — `a.pedirPersistencia is not a function`

- [ ] **Step 3: Implement `pedirPersistencia()` and `saudeDoArmazenamento()` in `pwa/app.js`**

Ambas toleram a API inteira ausente e toleram promessa rejeitada. `usado` e
`cota` são `null` quando `estimate()` não existe ou não traz o campo — `null`
e não `0`, porque "não sei" e "zero bytes" são coisas diferentes na tela.

- [ ] **Step 4: Chamar `pedirPersistencia()` na carga, sem travar o desenho**

O resultado não bloqueia nada: é uma promessa solta cujo valor só interessa à
folha de saúde. Um `await` na carga atrasaria a primeira pintura.

- [ ] **Step 5: Item de menu "Armazenamento" abrindo uma folha com o estado**

Usa `abrirForm` e o ícone `exportar`, já existentes. A folha diz se está
garantido, e o espaço quando souber. Quando `cota` é `null` ou `0`, a folha
omite a linha de espaço em vez de calcular porcentagem.

- [ ] **Step 6: Run the full battery**

Run: as dez suítes
Expected: todas verdes

- [ ] **Step 7: Commit**

```bash
git commit -m "feat(pwa): pedir persistencia e mostrar a saude do armazenamento"
```

---

### Task 2: A barra de aviso, proporcional ao que há a perder

**Files:**
- Modify: `pwa/app.js` (remover o `alert()` de iOS em `pwa/app.js:1834-1838`), `pwa/index.html`, `pwa/styles.css`
- Test: `tests/test_pwa_shell.js`, `tests/test_pwa_fluxo.js`

**Interfaces:**
- Consumes: `jaInstalado()` e `ehIOS()`, que já existem em `pwa/app.js:1667-1669`.
- Produces: `function temLancamentos(): boolean` (existe pelo menos um lançamento no acervo inteiro),
  `function deveAvisarArmazenamento(): boolean` (`!jaInstalado() && temLancamentos()`) e
  `function renderAvisoArmazenamento(): void`. A Tarefa 3 consome `temLancamentos()`, não o predicado
  da barra: no fluxo de instalação o "não instalado" já é verdade por construção.

- [ ] **Step 1: Write the failing tests**

```js
checar('sem lancamento nenhum a barra nao aparece', barra.hidden === true);
checar('depois do primeiro lancamento a barra aparece', barra.hidden === false);
checar('a barra nomeia a consequencia, nao o procedimento',
  /apagar|apagá-los/i.test(barra.textContent) && !/^Para instalar/.test(barra.textContent), barra.textContent);
checar('no app instalado a barra nunca aparece', barra.hidden === true);
checar('o alert() de iOS saiu', !/Para instalar no iPhone/.test(fonteDoApp));
checar('a barra tem alvo de toque de 44px', /min-height:\s*44px/.test(regraDaBarra));
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node tests/test_pwa_fluxo.js && node tests/test_pwa_shell.js`
Expected: FAIL — o elemento não existe

- [ ] **Step 3: Implement `deveAvisarArmazenamento()`**

`temLancamentos()` é verdadeiro quando existe pelo menos um lançamento no
acervo inteiro; `deveAvisarArmazenamento()` é `!jaInstalado() && temLancamentos()`.
O acervo inteiro — não no mês visível. Navegar para um mês vazio não pode
fazer o aviso sumir.

- [ ] **Step 4: Implement the bar in `pwa/index.html` + `pwa/styles.css`, rendered by `renderAvisoArmazenamento()`**

Tokens `--aviso` / `--aviso-bg`, modificador `.alerta`. O texto nomeia a
consequência; o botão leva ao caminho de instalar (o `prompt` no Android, a
instrução no iPhone). Não empurra o conteúdo de forma a mover o `+`.

- [ ] **Step 5: A ação da barra também pede `pedirPersistencia()` (Tarefa 1)**

É o gesto que a Decisão 1 da spec exige, e é o único momento em que a pessoa já
tem o que proteger — a folha do menu quase ninguém abre, então sem isto a
capacidade da Tarefa 1 nunca é exercida. `pedirPersistencia()` já checa
`persisted()` por dentro, então tocar de novo não repergunta.

Teste: `checar('a acao da barra pede persistencia', pediu === true)` e
`checar('e nao repergunta a quem ja tem', pediu === false)`.

- [ ] **Step 6: Chamar `renderAvisoArmazenamento()` de dentro de `renderizar()` e remover o `alert()` de iOS**

- [ ] **Step 7: Run the full battery**

Expected: todas verdes

- [ ] **Step 8: Commit**

```bash
git commit -m "feat(pwa): barra de aviso so quando ha dado a perder"
```

---

### Task 3: Transferência guiada e a tela vazia do app instalado

**Files:**
- Modify: `pwa/app.js` (o ouvinte de `#instalar` em `pwa/app.js:1826-1831`, e `renderRecentes()` em `pwa/app.js:340-346`), `pwa/sw.js`, `README.md`
- Test: `tests/test_pwa_fluxo.js`, `tests/test_pwa_shell.js`

**Interfaces:**
- Consumes: `exportar()` (`pwa/app.js:1012`), `jaInstalado()`, e `temLancamentos()` da Tarefa 2.
- Produces: nada que tarefas posteriores consumam — é a última.

- [ ] **Step 1: Write the failing tests**

```js
checar('instalar com dados na mao baixa o backup antes', exportouAntesDoPrompt === true);
checar('e explica que o aparelho nao leva os dados junto',
  /não leva os dados|nao leva os dados/i.test(mensagem), mensagem);
checar('instalar sem dado nenhum nao baixa backup', exportou === false);
checar('app instalado e vazio oferece importar backup',
  /Já usava pelo navegador/i.test(vazio.innerHTML), vazio.innerHTML);
checar('e mantem o convite de comecar do zero',
  /Toque no \+ para começar/.test(vazio.innerHTML), vazio.innerHTML);
checar('app instalado COM dados mostra a tela vazia normal do mes',
  !/Já usava pelo navegador/i.test(vazio.innerHTML), vazio.innerHTML);
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node tests/test_pwa_fluxo.js`
Expected: FAIL

- [ ] **Step 3: No ouvinte de `#instalar`, exportar antes quando há dados**

A ordem importa: baixa o backup, depois explica, depois chama o `prompt`. Se a
pessoa desistir do `prompt` nativo, ter um backup a mais é inofensivo — mas a
mensagem não pode afirmar que a instalação aconteceu.

- [ ] **Step 4: Na tela vazia, acrescentar a oferta de importar quando instalado e sem lançamento**

**Aditivo, nunca substituto** (Review Focus 5): o "Toque no + para começar"
continua, e a oferta entra abaixo como ação secundária.

- [ ] **Step 5: Subir o cache para `gastos-v15` e atualizar o README**

A seção "O preço de não ter servidor" ganha a regra dos 7 dias e o fato de a
instalação não carregar o `localStorage`. A contagem de checagens do README
sobe para o número real medido.

- [ ] **Step 6: Run the full battery**

Expected: todas verdes

- [ ] **Step 7: Commit**

```bash
git commit -m "feat(pwa): transferencia guiada no instalar e oferta de importar"
```
