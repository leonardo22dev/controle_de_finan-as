# A fatura só está paga quando o dinheiro cobre — plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Paga" deixa de significar "existe pagamento" e passa a significar "os pagamentos cobrem o total", nas duas metades do sistema.

**Architecture:** Uma função nova soma os pagamentos amarrados ao vencimento; `faturaPaga` vira `total > 0 && pago >= total`; `pagarFatura` paga o restante e aceita um valor opcional; a lista de faturas em aberto passa a carregar o restante. Com isso, dois dos três contornos defensivos do PWA perdem a razão de existir e saem, e o terceiro encolhe para uma regra só.

**Tech Stack:** Python 3 + sqlite3 (`app/`), JavaScript de navegador sem dependências (`pwa/`). Baterias espelhadas: `tests/test_financas.py` ↔ `tests/test_pwa_dados.js`.

**Spec:** `docs/superpowers/specs/2026-12-27-quitacao-por-valor-design.md`

## Global Constraints

- Dinheiro é sempre inteiro de centavos. Nunca float. Cobertura é comparação
  entre inteiros.
- Sem dependências, sem CDN, sem build no PWA.
- **O espelho se aplica, e é o ponto:** cada comportamento novo ganha teste em
  `tests/test_financas.py` **e** em `tests/test_pwa_dados.js`. Mudou de um lado,
  mude do outro e rode as duas baterias.
- Comentários em português explicando **o porquê**, não o quê.
- **Juros, rotativo, parcelamento de fatura e troco estão fora.** Soma maior que
  o total cobre e o excedente não é modelado.
- **`/pagar` não muda de sintaxe.** Hoje o nome da conta é "tudo o que vem
  depois da data" (`app/comandos.py:300`); acrescentar valor mudaria o jeito de
  ler o comando inteiro, e o WhatsApp está adiado por decisão do parceiro. O bot
  paga o restante.
- Subir o cache do service worker (`pwa/sw.js`) e apertar o portão em
  `tests/test_pwa_shell.js`.
- Python roda no venv do projeto: `.venv/Scripts/python.exe`, não `python`.
- Linha de base verde antes da Tarefa 1, medida nesta árvore: **2077
  checagens** (1683 JS, 394 Python) em `86d6881`, com a leva das duas abas já
  mesclada.
- **Todo mutador de `pwa/dados.js` fica DENTRO de `comDadosFrescos`**, e nenhum
  passa a chamar `salvar()` direto. A leva das duas abas acabou de embrulhar os
  dezesseis mutadores numa transação que relê o armazenamento antes de gravar; a
  Tarefa 1 reabre `pagarFatura` e a Tarefa 3 reabre `editar` e
  `materializarUma`. O teste é `grep -n "salvar()" pwa/dados.js` continuar dando
  **exatamente dois** resultados: a definição e a chamada dentro do embrulho.
  Um `salvar()` solto reintroduz a sobrescrita entre abas que a leva anterior
  consertou.
- **`pagoDaFatura` e `restanteDaFatura` são consultas e NÃO entram em
  `comDadosFrescos`.** Embrulhar uma leitura faria uma leitura gravar, e a
  gravação ecoaria para a outra aba a cada desenho de tela.

## Review Focus

1. **Fatura sem compra nenhuma mas com pagamento** (backup estranho, compra
   apagada depois de paga): `total = 0`. "Coberta" com total zero é afirmação
   vazia — `faturaPaga` precisa de `total > 0` no numerador, senão fatura
   inexistente passa a constar como paga. — Tarefa 1.
2. **Pagamento acima do restante:** cobre, não vira troco, e não pode fazer o
   restante ficar negativo nem a lista mostrar valor negativo. — Tarefas 1 e 2.
3. **Fatura que já constava paga por um pagamento parcial** vira "em aberto"
   com o restante na primeira abertura depois da atualização. Nenhuma migração
   mexe nos dados — é o cálculo que mudou. — Tarefa 2, e uma linha no README.
4. **Transferência comum para o cartão**, sem `faturaEm`: não é pagamento de
   fatura e não pode entrar na soma. O `faturaEm` nulo é o que separa as duas.
   — Tarefa 1.
5. **Compra lançada numa fatura já coberta** (`registrar`, que nunca teve
   guarda): a fatura tem de reabrir com a diferença e aparecer na lista com
   botão de Pagar. É o defeito que a leva existe para consertar. — Tarefa 2.

---

### Task 1: Cobertura e restante, nas duas metades

**Files:**
- Modify: `pwa/dados.js` — `faturaPaga` (`:876-881`) e `pagarFatura` (`:901`,
  já embrulhado em `comDadosFrescos`; a guarda de pagamento duplo está em
  `:909`). `totalFatura` (`:860`) e `itensFatura` (`:866`) ficam como estão e
  são o que a soma nova reusa.
- Modify: `app/db.py` — `fatura_paga` (`:594`)
- Modify: `app/lancamentos.py` — `pagar_fatura` (`:127`)
- Test: `tests/test_pwa_dados.js` (grupo novo `testarQuitacaoPorValor`),
  `tests/test_financas.py` (função nova `testar_quitacao_por_valor`,
  registrada antes de `testar_recorrencias()`)

**Interfaces:**
- Consumes: nada de tarefas anteriores.
- Produces, e as tarefas seguintes usam estes nomes:
  - PWA: `pagoDaFatura(contaId, faturaEm) -> number` (soma, em centavos, das
    transferências para o cartão com aquele `faturaEm`);
    `restanteDaFatura(contaId, faturaEm) -> number` (nunca negativo);
    `faturaPaga(contaId, faturaEm) -> boolean` (mesma assinatura de hoje);
    `pagarFatura(cartaoId, origemId, faturaEm, data, valorCentavos)` — o
    quinto parâmetro é opcional e o padrão é o restante.
  - Bot: `db.pago_da_fatura(usuario_id, conta_id, fatura_em) -> int`;
    `db.restante_da_fatura(usuario_id, conta_id, fatura_em) -> int`;
    `db.fatura_paga(...) -> bool` (mesma assinatura);
    `lancamentos.pagar_fatura(usuario_id, cartao_id, conta_origem_id,
    fatura_em, ocorrido_em, valor_centavos=None)`.
  - Os três exportados do PWA entram no objeto de retorno de `criarDados`, na
    linha do comentário `// cartão` (`pwa/dados.js:1043`), junto de
    `faturaPaga`.

- [ ] **Step 1: Write the failing tests, both sides, the same cases**

Dez casos, com os mesmos nomes e os mesmos números nas duas suítes. Cartão com
fechamento dia 10 e vencimento dia 17; uma compra de R$ 500,00 na fatura.

- `fatura paga pela metade não está paga` — paga 25000 de 50000:
  `faturaPaga` falso, `restante` 25000.
- `fatura paga por inteiro está paga` — `restante` 0, `faturaPaga` verdadeiro.
- `dois pagamentos parciais que somam o total quitam` — 20000 + 30000:
  `faturaPaga` verdadeiro.
- `pagamento acima do restante cobre e não vira troco` — paga 60000 em 50000:
  `faturaPaga` verdadeiro, `restante` 0 (**não** −10000).
- `fatura sem compra não está paga` — nenhuma compra, uma transferência com
  aquele `faturaEm`: `faturaPaga` falso (total 0).
- `transferência sem faturaEm não conta como pagamento` — transferência comum
  para o cartão: `pagoDaFatura` 0 e a fatura segue em aberto.
- `pagar sem valor paga o restante` — com 20000 já pagos de 50000, pagar sem
  informar valor cria um lançamento de 30000 e quita.
- `pagar de novo uma fatura já coberta é recusado` — a mensagem continua
  dizendo que a fatura já foi paga.
- `pagar com valor informado registra esse valor` — pagar 20000 de uma fatura
  de 50000 cria um lançamento de 20000 e deixa 30000 de restante. **Este caso
  existe nas duas suítes**, inclusive na Python, mesmo o `/pagar` não usando o
  parâmetro: parâmetro que nenhum teste exerce é por onde as duas metades voltam
  a se afastar.
- `valor zero ou negativo é recusado` — nos dois lados, como em qualquer
  lançamento.

- [ ] **Step 2: Run both suites to verify they fail**

Run: `node tests/test_pwa_dados.js` e `.venv/Scripts/python.exe tests/test_financas.py`
Expected: FALHA nos casos 1, 3, 4, 5, 7 dos dois lados — hoje qualquer
pagamento marca a fatura como paga e `pagar` sempre paga o total.

- [ ] **Step 3: Implement the sum and the remainder on both sides**

No PWA, `pagoDaFatura` filtra pelos mesmos três critérios que o `faturaPaga` de
hoje usa (`tipo === 'transferencia'`, `contaDestinoId` igual, `faturaEm` igual)
e soma `valorCentavos`. `restanteDaFatura` é `Math.max(0, totalFatura − pago)` —
o `max` é o que impede restante negativo quando alguém paga a mais.
`faturaPaga` passa a ser `total > 0 && pago >= total`; o comentário explica que
o `total > 0` está ali porque "coberta" com total zero não afirma nada.

No bot, `pago_da_fatura` é a mesma consulta do `fatura_paga` de hoje trocando
`SELECT 1 … LIMIT 1` por `SUM(valor_centavos)` com o `_soma` que `total_fatura`
já usa. `restante_da_fatura` e `fatura_paga` seguem a mesma fórmula do PWA.

- [ ] **Step 4: Make `pagarFatura` / `pagar_fatura` pay the remainder**

A guarda de pagamento duplo passa a olhar o restante: recusa só quando não
falta nada. O valor pago é o parâmetro novo quando ele vem, e o restante quando
não vem. Valor zero ou negativo é recusado como em qualquer lançamento. A
recusa de `total <= 0` continua.

- [ ] **Step 5: Run both suites to verify they pass**

Run: as duas suítes do passo 2.
Expected: `Tudo passou.` nos dois.

- [ ] **Step 6: Prove the fix with mutation, not just with green**

Volte `faturaPaga` para a forma antiga (`some(...)`) sem mexer no resto e rode
as duas suítes. Expected: vermelho nos dois lados, nomeando os casos de
cobertura. Desfaça a mutação e confirme `git status` limpo antes de seguir.

- [ ] **Step 7: Run the whole battery and commit**

Run: as seis suítes JS e as quatro Python.
Expected: `Tudo passou.` / `ok` em todas.

```bash
git add pwa/dados.js app/db.py app/lancamentos.py tests/test_pwa_dados.js tests/test_financas.py
git commit -m "fix: fatura so esta paga quando a soma dos pagamentos cobre o total"
```

---

### Task 2: A lista de faturas mostra quanto falta

**Files:**
- Modify: `pwa/dados.js` — `faturasEmAberto` (`:882-899`; o `filter` que
  descarta fatura paga está em `:894`)
- Modify: `app/db.py` — `faturas_em_aberto` (`:608-624`)
- Modify: `pwa/app.js` — os dois lugares que leem a lista (`:236` e `:711`)
- Modify: `app/brain.py:324` — o texto do bot
- Test: `tests/test_pwa_dados.js` e `tests/test_financas.py` (mesmos grupos da
  Tarefa 1), e `tests/test_pwa_fluxo.js` para o texto do cartão

**Interfaces:**
- Consumes: `restanteDaFatura` / `db.restante_da_fatura` da Tarefa 1.
- Produces: cada item da lista ganha o campo `restante` (`restante` também no
  `sqlite3.Row` do bot). **`total` continua significando "soma das compras"** —
  os dois consumidores do PWA e o do bot já leem `total` e `qtd`, e trocar o
  sentido deles em silêncio é como as metades se afastam.

- [ ] **Step 1: Write the failing tests**

Quatro casos, espelhados:

- `fatura paga pela metade continua na lista` — com o `restante` certo.
- `fatura coberta sai da lista`.
- `compra lançada depois do pagamento reabre a fatura` — pague por inteiro,
  lance mais uma compra naquele vencimento, e a fatura volta para a lista com
  `restante` igual à compra nova. É o defeito do Review Focus 5.
- `o total da lista continua sendo o das compras` — numa fatura parcialmente
  paga, `total` é a soma das compras e `restante` é o que falta, e os dois são
  diferentes.
- `o cartão de fatura parcialmente paga diz quanto falta` — em
  `tests/test_pwa_fluxo.js`, sobre o HTML desenhado. O passo 4 muda string de
  interface, e string de interface sem teste é exatamente o defeito que a
  revisão do ramo anterior achou (um botão prometendo um total que ele não
  controlava).

- [ ] **Step 2: Run both suites to verify they fail**

Run: as duas suítes.
Expected: FALHA nos quatro — hoje a fatura some da lista no primeiro pagamento.

- [ ] **Step 3: Rewrite both queries**

No PWA, o `filter` que descarta fatura paga passa a calcular o restante e a
descartar só quem tem restante zero.

No bot, o `NOT IN` sai: a consulta agrupa as compras, subtrai a soma dos
pagamentos daquele vencimento e fica só com restante positivo, expondo
`restante` ao lado de `total` e `qtd`. A soma dos pagamentos é subconsulta
correlacionada pelo `fatura_em` do grupo; `COALESCE` para a fatura sem
pagamento nenhum, senão o restante vira nulo e a fatura some da lista.

- [ ] **Step 4: Show the remainder in both interfaces**

PWA: os cartões de fatura em aberto passam a dizer quanto falta quando há
pagamento parcial, dentro do padrão visual que já existe. Bot: o mesmo no texto
de `app/brain.py:324`. Fatura sem pagamento nenhum continua mostrando só o
total — dizer "faltam R$ 500 de R$ 500" é ruído.

- [ ] **Step 5: Run both suites to verify they pass, then the whole battery**

Run: as seis suítes JS e as quatro Python.
Expected: `Tudo passou.` / `ok` em todas.

- [ ] **Step 6: Commit**

```bash
git add pwa/dados.js pwa/app.js app/db.py app/brain.py tests/test_pwa_dados.js tests/test_financas.py
git commit -m "feat: a fatura parcialmente paga continua na lista, com o restante"
```

---

### Task 3: Duas guardas saem, uma encolhe

**Files:**
- Modify: `pwa/dados.js` — a guarda de `editar` em `:566-571` (encolhe), a de
  `:608-612` (sai), e a degradação de `materializarUma`, que são três pedaços:
  o comentário `:718-726`, o ajudante `emFaturaPaga` `:727-729` e o uso dele em
  `:754` — saem os três, e o `contaId` do lançamento volta a ser `contaId` seco.
- Test: `tests/test_pwa_fluxo.js` — os testes vão por **título**, não por linha,
  porque a linha anda: `mover para fatura paga mostra o motivo` (`:1922`),
  `fatura paga: valor, data e conta travados` (`:1950`), `a folha diz que a
  fatura ja foi paga` (`:1953`) e `fatura paga: descricao e categoria gravam`
  (`:1958`, **este não se mexe**). Também `tests/test_pwa_dados.js` (grupos
  `testarMaterializar` em `:959` e `testarEditarFaturaPaga` em `:1556`)

**Interfaces:**
- Consumes: `faturaPaga` e `restanteDaFatura` da Tarefa 1.
- Produces: nada novo.

**Autorização explícita:** a spec nomeia esta remoção na Decisão 4. Trocar teste
que fixa uma guarda é, em regra, o padrão de apodrecimento que esta base
policia — aqui é intencional, e a Decisão 4 é a autorização. Não remova nada
além do que esta tarefa lista.

- [ ] **Step 1: Write the failing tests**

Cinco casos novos, no lugar das três recusas:

- `mover compra para dentro de fatura coberta reabre a fatura` — era a recusa
  de `:523`. A fatura volta a ter restante igual à compra que entrou.
- `aumentar o valor de compra em fatura coberta reabre a fatura` — a guarda de
  `:481` passa a deixar, porque sobe o devido e não tira dinheiro.
- `tirar compra de fatura coberta é recusado` — é o que sobra da guarda `:481`:
  mover para fora, ou baixar o valor, deixaria sobra na origem (que não é
  modelada) e faria o destino cobrar dinheiro que já saiu. A mensagem manda
  desfazer o pagamento primeiro.
- `baixar o valor de compra em fatura coberta é recusado` — o mesmo motivo.
- `conta fixa cai no cartão mesmo com a fatura coberta` — era a degradação de
  `:628`. O lançamento sai **com** `contaId`, a fatura reabre, e nada de "sai
  sem conta".

- [ ] **Step 2: Run the suites to verify they fail**

Run: `node tests/test_pwa_dados.js && node tests/test_pwa_fluxo.js`
Expected: FALHA nos cinco casos novos, **e** vermelho nos testes antigos que
fixavam as recusas — eles descrevem o comportamento que esta tarefa remove por
decisão, e é aqui que eles são reescritos.

- [ ] **Step 3: Narrow the first guard and delete the other two**

A guarda de `:566-571` deixa de olhar "mexeu na fatura" (hoje o predicado
`mexeNaFatura`, montado em `:561`, que a guarda de parcelas em `:563` também
usa e que **continua precisando dele**) e passa a olhar uma coisa só: a mudança **tira dinheiro** de uma fatura coberta? São três jeitos de tirar,
e os três contam — baixar o `valorCentavos`, mudar a data para outro vencimento,
e **mudar a conta** (para outro cartão, ou para uma conta corrente, onde a
compra deixa de ter fatura). Esquecer o terceiro é fácil, porque hoje a guarda
olha "mexeu na fatura" de um jeito que o pegava de graça. O comentário novo explica o porquê pelo anti-objetivo 3, e diz que o
que sumiu sumiu porque a fatura agora reabre sozinha. As outras duas saem com
os comentários delas — incluindo o `"Mexer em faturaPaga() seria redesenhar a
quitação"`, que era verdade e acabou de ser feito.

- [ ] **Step 4: Rewrite the tests that pinned the removed refusals**

São dois movimentos diferentes, e confundi-los é o jeito de apagar uma recusa
que a Decisão 4 manda **manter**:

- `mover para fatura paga mostra o motivo` **inverte**: vira "agora reabre",
  porque era a guarda de `:608-612`, que sai inteira.
- `fatura paga: valor, data e conta travados` **racha**: a direção "aumentar o
  valor" vira "agora reabre"; baixar o valor, mudar a data para outro
  vencimento e mudar a conta **continuam recusados**, e cada uma ganha a sua
  checagem. O título velho mente depois da mudança — renomeie.
- `a folha diz que a fatura ja foi paga` acompanha a checagem acima a que ele
  pertence.
- `fatura paga: descricao e categoria gravam` **não se mexe**: continua
  verdadeiro, e continuar passando é a prova de que a guarda encolheu em vez de
  sumir.

Nenhum teste órfão pode sobrar afirmando a recusa antiga.

- [ ] **Step 5: Run the whole battery**

Run: as seis suítes JS e as quatro Python.
Expected: `Tudo passou.` / `ok` em todas.

- [ ] **Step 6: Verify nothing else still leans on the old meaning**

Run: `grep -rn "faturaPaga\|fatura_paga" pwa/ app/`
Expected: só os usos que esta leva deixou de pé. Qualquer outro que signifique
"existe pagamento" é um resto da regra antiga.

- [ ] **Step 7: Commit**

```bash
git add pwa/dados.js tests/test_pwa_dados.js tests/test_pwa_fluxo.js
git commit -m "refactor(pwa): tira os contornos que existiam porque faturaPaga ignorava o valor"
```

---

### Task 4: O campo de valor no formulário do PWA

**Files:**
- Modify: `pwa/app.js` — `formPagarFatura` (`:1590`) e `confirmarPagamento`
  (`:1627`)
- Modify: `pwa/sw.js` — subir o cache
- Modify: `tests/test_pwa_shell.js` — apertar o portão do cache
- Modify: `README.md:92` — a contagem de checagens
- Test: `tests/test_pwa_fluxo.js` (grupo novo)

**Interfaces:**
- Consumes: `pagarFatura(cartaoId, origemId, faturaEm, data, valorCentavos)` e
  `restanteDaFatura` da Tarefa 1; o campo `restante` da Tarefa 2.
- Produces: nada que outra tarefa consuma.

- [ ] **Step 1: Write the failing tests**

Cinco casos, no estilo dos testes de folha que já existem:

- `o campo vem preenchido com o restante`.
- `pagar sem mexer no campo quita a fatura`.
- `pagar menos que o restante deixa a fatura em aberto com a diferença`.
- `valor zero é recusado com mensagem` — e a folha não fecha.
- `o botão diz quanto vai sair` — o texto acompanha o campo. **Numa fatura
  parcialmente paga isso quer dizer o restante, não o total.** Desde a Tarefa 1
  `pagarFatura` sem valor paga o restante, mas a folha continua desenhando
  "Pagar R$ {total}": com R$ 200 já pagos de R$ 500, a pessoa toca em "Pagar
  R$ 500,00" e saem R$ 300,00. O campo preenchido com o restante e o botão
  seguindo o campo é o que fecha isso — a checagem tem de prender os dois.

- [ ] **Step 2: Run the suite to verify they fail**

Run: `node tests/test_pwa_fluxo.js`
Expected: FALHA nos cinco — não há campo de valor hoje.

- [ ] **Step 3: Add the field**

Campo de valor na folha, preenchido com o restante, no mesmo padrão de entrada
de dinheiro que o resto do app já usa (centavos inteiros, nada de float).
`confirmarPagamento` passa o valor para `D.pagarFatura` e mostra o erro em
`#pagar-erro` como já faz. **Todo valor interpolado em atributo passa por
`escaparAtributo`** — é regra da casa, com guarda em `tests/test_pwa_shell.js`.

- [ ] **Step 4: Stop the button promising a total it no longer controls**

A revisão do ramo das duas abas achou isto aqui, e mandou para cá porque é esta
tarefa que reabre as duas funções: `formPagarFatura` desenha "Pagar R$ X" a
partir de um `D.totalFatura(...)` da hora do desenho, e `pagarFatura` recalcula o
total dentro da transação. Com a folha aberta, uma compra feita na outra aba faz
a pessoa tocar em "Pagar R$ 100,00" e saírem R$ 150,00 da conta. O valor pago é o
certo — o botão é que mente. Com o campo de valor desta tarefa o problema muda de
forma, mas não some sozinho: o campo também vem preenchido com um restante da
hora do desenho. Use a mesma forma que o ramo das duas abas estabeleceu
(`data-inicial` / `data-total` no botão) e, quando o total mudou, **redesenhe a
folha com a cifra nova em vez de pagar**.

- [ ] **Step 5: Bump the cache and tighten the gate**

`pwa/sw.js` para a versão seguinte, e o portão de
`tests/test_pwa_shell.js` acompanhando.

- [ ] **Step 6: Run the whole battery and update the README**

Run: as seis suítes JS e as quatro Python; some as contagens.
Expected: `Tudo passou.` / `ok` em todas. Escreva o total real em
`README.md:92` e acrescente uma linha dizendo que **fatura que constava paga
com valor insuficiente passa a aparecer em aberto com o restante** — é mudança
visível em dado que já existe, e quem atualiza precisa saber que não perdeu
nada: o cálculo é que ficou honesto.

Mais uma linha do README ficou falsa e vem da revisão da Tarefa 3:
**`README.md:517`** diz que "numa parcela, ou numa compra de fatura já paga, só
dá para mudar descrição e categoria". Na parcela continua verdade; na compra de
fatura paga não, porque **aumentar o valor passa a poder** — o que é recusado é
tirar dinheiro de uma fatura que já tem pagamento. Corrija a segunda metade da
frase sem mexer na primeira.

- [ ] **Step 7: Commit**

```bash
git add pwa/app.js pwa/sw.js tests/test_pwa_fluxo.js tests/test_pwa_shell.js README.md
git commit -m "feat(pwa): da para dizer quanto voce pagou da fatura"
```
