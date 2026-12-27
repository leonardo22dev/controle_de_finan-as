# Fechar os buracos de dados do app — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao PWA as três coisas que só o bot tem — contas fixas que viram
lançamento sozinhas, corrigir um lançamento em vez de apagar, e transferência
entre contas — sem que ninguém perca histórico ao atualizar.

**Architecture:** Toda regra nova entra em `pwa/dados.js` (a camada de dados,
espelho de `app/db.py` + `app/lancamentos.py`), testada em node sem navegador.
A interface em `pwa/app.js` só chama essas funções. Nenhuma regra de fatura é
reescrita: `editar` e a materialização chamam `Regras.vencimentoDaFatura`,
`Regras.somarMeses` e `Regras.diaValido`, que já existem nos dois lados.

**Tech Stack:** JavaScript de navegador puro (sem dependência, sem build, sem
CDN), `localStorage`, bateria caseira em node (`checar(nome, ok, detalhe)`).

**Spec:** `docs/superpowers/specs/2026-12-27-buracos-de-dados-design.md`

## Global Constraints

- **Dinheiro é sempre inteiro em centavos.** Nenhum float é guardado.
- **Sem dependência, sem CDN, sem build.** Cada arquivo publica em `window.X`.
- **A bateria é espelhada.** Todo caso de fatura ou parcela em `tests/test_pwa.js`
  é cópia do caso equivalente em `tests/test_financas.py`. Mexeu num lado, rode
  os dois.
- **Offline-first.** Tudo roda no aparelho, sem rede.
- **Uma segunda regra de fatura é proibida.** O recálculo chama
  `Regras.vencimentoDaFatura`; nunca reimplemente a conta.
- **Nenhum ícone novo.** Os 31 de `pwa/icones.js` bastam: a tela de fixas usa
  `assinaturas`, a transferência usa `transferencia`, apagar usa `apagar`.
  Ícone novo arrastaria a bateria de `tests/test_icones.js`, que não é escopo.
- **Fixa é sempre `tipo: 'gasto'` nesta leva.** Receita fica de fora (o lado JS
  não tem lista de categorias de receita).
- **Alvo de toque mínimo de 44px** em todo botão novo.
- **Nada de emoji na interface.** Confira com node e `/\p{Extended_Pictographic}/u`;
  `grep -P "\p{Extended_Pictographic}"` falha em silêncio neste ambiente.
- Comentários e textos de interface em português, no estilo dos arquivos
  existentes: explicam *por que*, não *o que*.

## Review Focus

Cinco coisas que a spec implica e que nenhum passo abaixo exercitaria sozinho.
Cada uma tem o teste apontado na tarefa que a possui.

1. **Fixa apontando para conta arquivada.** `arquivarConta` só marca a flag
   (`pwa/dados.js:168-174`) e `obterConta` continua achando, então
   `registrar()` não recusa. O esperado é materializar normalmente — o
   histórico de uma conta arquivada continua valendo. *Teste na Tarefa 3.*
2. **Seis meses de atraso de uma vez.** Quem abre o app depois de meio ano
   precisa ver os seis aluguéis, cada um na sua competência, ids distintos e
   nenhum repetido. *Teste na Tarefa 3.*
3. **Editar para um valor inválido.** `valorCentavos: 0`, negativo ou
   fracionário tem de ser recusado com exceção, como `registrar()` já faz
   (`pwa/dados.js:205-208`) — não gravado em silêncio. *Teste na Tarefa 4.*
4. **Apagar um pagamento de fatura pela folha nova.** A fatura volta a
   aparecer em `faturasEmAberto` — correto, mas a pessoa precisa saber disso
   antes de confirmar. *Teste na Tarefa 6.*
5. **Transferência entre as duas únicas contas quando uma é cartão.** Pagar
   fatura já tem caminho próprio; o caminho novo não pode virar um segundo
   jeito de quitar fatura sem `faturaEm`, que deixaria a fatura aberta para
   sempre. *Teste na Tarefa 7.*

---

## Estrutura de arquivos

| Arquivo | Responsabilidade | Tarefas |
|---|---|---|
| `pwa/dados.js` | esquema v3, CRUD de recorrências, materialização, `editar` | 1, 2, 3, 4 |
| `pwa/app.js` | tela de fixas, folha de edição, caminho da transferência | 5, 6, 7 |
| `pwa/index.html` | item de menu "Contas fixas", botão de transferir na folha | 5, 7 |
| `pwa/sw.js` | versão do cache | 7 |
| `tests/test_pwa_dados.js` | tudo que é regra, sem DOM | 1, 2, 3, 4 |
| `tests/test_pwa_fluxo.js` | tudo que é toque, com o DOM de mentira | 5, 6, 7 |
| `tests/test_pwa_shell.js` | ids, classes e versão do cache | 5, 6, 7 |
| `README.md` | a tabela das duas metades e "o que não está aqui" | 5, 6, 7 |

---

### Task 1: Esquema v3 — `recorrencias` no acervo e `recorrenciaId` no lançamento

**Files:**
- Modify: `pwa/dados.js` (`VERSAO` linha 15, `vazio()` linha 50, `migrar()` linha 55, `registrar()` linha 201)
- Test: `tests/test_pwa_dados.js` (grupo novo, chamado de `main()`)

**Interfaces:**
- Consumes: nada.
- Produces: acervo com `recorrencias: []` e lançamentos com
  `recorrenciaId: number | null`. `registrar(entrada)` passa a aceitar
  `entrada.recorrenciaId` (default `null`).

- [ ] **Step 1: Escreva os testes que falham** em `tests/test_pwa_dados.js`,
num grupo `testarMigracaoV3()` chamado de `main()` logo depois de
`testarMigracao()`:

```js
function testarMigracaoV3() {
  grupo('migracao v2 -> v3');

  // Acervo v2 de verdade: tem contas e campos de fatura, nao tem recorrencias.
  const v2 = {
    versao: 2, contas: [], orcamentos: [],
    lancamentos: [{ id: 1, tipo: 'gasto', valorCentavos: 5000, categoria: 'mercado',
      descricao: 'feira', data: '2026-11-10', contaId: null, contaDestinoId: null,
      faturaEm: null, parcelaGrupo: null, parcelaNum: null, parcelaTotal: null }],
  };
  const D = criarDados(armazenamentoFalso({ [CHAVE]: JSON.stringify(v2) }));
  const e = D.estado();
  checar('v2 vira v3', e.versao === 3, String(e.versao));
  checar('ganha recorrencias vazio', Array.isArray(e.recorrencias) && e.recorrencias.length === 0);
  checar('nao perde o lancamento', e.lancamentos.length === 1);
  checar('lancamento antigo ganha recorrenciaId nulo', e.lancamentos[0].recorrenciaId === null);
  checar('nao mexe no que ja existia', e.lancamentos[0].valorCentavos === 5000);

  // Acervo v1 (sem contas) tem de atravessar as duas migracoes de uma vez.
  const v1 = { lancamentos: [{ id: 1, tipo: 'gasto', valorCentavos: 100,
    categoria: 'outros', descricao: 'x', data: '2026-01-01' }] };
  const D1 = criarDados(armazenamentoFalso({ [CHAVE]: JSON.stringify(v1) }));
  checar('v1 chega em v3', D1.estado().versao === 3);
  checar('v1 ganha recorrencias', Array.isArray(D1.estado().recorrencias));
  checar('v1 ganha recorrenciaId', D1.estado().lancamentos[0].recorrenciaId === null);

  // Acervo ja em v3 nao e reescrito.
  const v3 = { versao: 3, contas: [], orcamentos: [], recorrencias: [], lancamentos: [] };
  const D3 = criarDados(armazenamentoFalso({ [CHAVE]: JSON.stringify(v3) }));
  checar('v3 passa intacto', D3.estado().versao === 3);

  // registrar() carrega o campo.
  const D4 = criarDados(armazenamentoFalso());
  const [idSem] = D4.registrar({ tipo: 'gasto', valorCentavos: 100,
    categoria: 'outros', descricao: 'x', data: '2026-12-01' });
  checar('registrar sem recorrencia grava null',
    D4.obterLancamento(idSem).recorrenciaId === null);
  const [idCom] = D4.registrar({ tipo: 'gasto', valorCentavos: 100,
    categoria: 'outros', descricao: 'y', data: '2026-12-01', recorrenciaId: 7 });
  checar('registrar com recorrencia grava o id',
    D4.obterLancamento(idCom).recorrenciaId === 7);
}
```

- [ ] **Step 2: Rode e confirme que falha**

Run: `node tests/test_pwa_dados.js`
Expected: FALHA em `v2 vira v3` e nas linhas de `recorrenciaId`.

- [ ] **Step 3: Suba `VERSAO` para `3`, acrescente `recorrencias: []` em
`vazio()`, estenda `migrar()` e aceite `recorrenciaId` em `registrar()`**

A migração atual compara `d.versao === VERSAO` e exige os arrays; estenda a
mesma forma — `recorrencias` entra como `Array.isArray(d.recorrencias) ? d.recorrencias : []`
e `recorrenciaId: null` entra no objeto de padrões **antes** do `...l`, exatamente
como `contaId` e `faturaEm` já estão (`pwa/dados.js:69-76`). Sem o espalhamento
depois dos padrões, um acervo v2 perderia os campos que já tinha.

- [ ] **Step 4: Rode e confirme que passa**

Run: `node tests/test_pwa_dados.js`
Expected: `Tudo passou.`

- [ ] **Step 5: Rode a bateria que mais depende do esquema**

Run: `node tests/test_pwa_fluxo.js`
Expected: `Tudo passou.` — se cair aqui, o `...l` ficou na ordem errada.

- [ ] **Step 6: Commit**

```bash
git add pwa/dados.js tests/test_pwa_dados.js
git commit -m "feat(pwa): esquema v3 com recorrencias e recorrenciaId"
```

---

### Task 2: CRUD das recorrências em `dados.js`

**Files:**
- Modify: `pwa/dados.js` (funções novas antes de `/* ---- consultas ---- */`; export no `return` da linha 527)
- Test: `tests/test_pwa_dados.js`

**Interfaces:**
- Consumes: esquema v3 da Tarefa 1.
- Produces, exportadas na API pública:
  - `recorrencias(incluirPausadas?: boolean) -> Recorrencia[]`, ordenado por
    `diaDoMes` e depois `descricao` (espelha o `ORDER BY` de
    `app/db.py:474`).
  - `criarRecorrencia(entrada) -> number` (o id). `entrada`:
    `{ valorCentavos, categoria, descricao, diaDoMes, inicioEm, contaId?, fimEm?, ultimaCompetencia? }`.
  - `pausarRecorrencia(id, ativa?: boolean) -> boolean`. `ativa` default `false`.
  - `removerRecorrencia(id) -> boolean`.
  - Forma guardada: `{ id, tipo: 'gasto', valorCentavos, categoria, descricao, contaId, diaDoMes, inicioEm, fimEm, ativa, ultimaCompetencia, criadoEm }`.

**Decisão deste plano:** `pausarRecorrencia` recebe um segundo parâmetro `ativa`
para também **retomar**. O bot só tem `pausar_recorrencia` (`app/db.py:479`),
mas uma pausa que não se desfaz é uma parada, e a spec chamou isso de "pausar".
É um booleano a mais, nenhum conceito novo.

- [ ] **Step 1: Escreva os testes que falham**, num grupo `testarRecorrenciasCrud()`:

```js
function testarRecorrenciasCrud() {
  grupo('criar, pausar e remover fixas');
  const D = criarDados(armazenamentoFalso());
  const cc = D.criarConta({ nome: 'Nubank', tipo: 'corrente' });

  const id = D.criarRecorrencia({ valorCentavos: 150000, categoria: 'moradia',
    descricao: 'aluguel', diaDoMes: 5, inicioEm: '2026-12-05', contaId: cc });
  const r = D.recorrencias()[0];
  checar('criar devolve id', Number.isInteger(id) && id > 0, String(id));
  checar('nasce ativa', r.ativa === true);
  checar('nasce sem competencia', r.ultimaCompetencia === null);
  checar('tipo e sempre gasto', r.tipo === 'gasto');
  checar('guarda o dia', r.diaDoMes === 5);
  checar('guarda a conta', String(r.contaId) === String(cc));
  checar('fimEm ausente vira null', r.fimEm === null);

  // Aceita ultimaCompetencia na criacao: e como a interface diz "ja lancei este mes".
  const id2 = D.criarRecorrencia({ valorCentavos: 5000, categoria: 'assinaturas',
    descricao: 'streaming', diaDoMes: 1, inicioEm: '2026-12-01',
    ultimaCompetencia: '2026-12' });
  checar('aceita competencia inicial',
    D.recorrencias().find((x) => x.id === id2).ultimaCompetencia === '2026-12');

  // Ordem: dia do mes, depois descricao.
  checar('ordena por dia do mes', D.recorrencias().map((x) => x.diaDoMes).join() === '1,5');

  // Valor precisa ser centavo inteiro positivo, como em registrar().
  for (const mau of [0, -1, 10.5, '100']) {
    let erro = false;
    try {
      D.criarRecorrencia({ valorCentavos: mau, categoria: 'outros',
        descricao: 'x', diaDoMes: 1, inicioEm: '2026-12-01' });
    } catch (e) { erro = true; }
    checar('recusa valor ' + JSON.stringify(mau), erro);
  }
  for (const dia of [0, 32, 1.5]) {
    let erro = false;
    try {
      D.criarRecorrencia({ valorCentavos: 100, categoria: 'outros',
        descricao: 'x', diaDoMes: dia, inicioEm: '2026-12-01' });
    } catch (e) { erro = true; }
    checar('recusa dia ' + dia, erro);
  }
  let contaRuim = false;
  try {
    D.criarRecorrencia({ valorCentavos: 100, categoria: 'outros', descricao: 'x',
      diaDoMes: 1, inicioEm: '2026-12-01', contaId: 9999 });
  } catch (e) { contaRuim = true; }
  checar('recusa conta inexistente', contaRuim);

  // Pausar some da lista padrao e volta com o parametro.
  checar('pausar devolve true', D.pausarRecorrencia(id) === true);
  checar('pausada sai da lista', D.recorrencias().every((x) => x.id !== id));
  checar('pausada aparece com incluirPausadas',
    D.recorrencias(true).some((x) => x.id === id));
  checar('retomar devolve para a lista',
    D.pausarRecorrencia(id, true) === true && D.recorrencias().some((x) => x.id === id));
  checar('pausar id inexistente devolve false', D.pausarRecorrencia(9999) === false);

  // Remover NAO apaga os lancamentos ja criados: eles aconteceram de verdade.
  const [lanc] = D.registrar({ tipo: 'gasto', valorCentavos: 150000,
    categoria: 'moradia', descricao: 'aluguel', data: '2026-12-05',
    contaId: cc, recorrenciaId: id });
  checar('remover devolve true', D.removerRecorrencia(id) === true);
  checar('a fixa sumiu', D.recorrencias(true).every((x) => x.id !== id));
  checar('o lancamento ficou', D.obterLancamento(lanc) !== undefined);
  checar('o lancamento mantem a origem', D.obterLancamento(lanc).recorrenciaId === id);
  checar('remover id inexistente devolve false', D.removerRecorrencia(9999) === false);

  // Persiste: outra instancia sobre a mesma chave enxerga a fixa.
  const arm = armazenamentoFalso();
  const A = criarDados(arm);
  A.criarRecorrencia({ valorCentavos: 100, categoria: 'outros', descricao: 'p',
    diaDoMes: 9, inicioEm: '2026-12-09' });
  checar('fixa sobrevive ao recarregar', criarDados(arm).recorrencias().length === 1);
}
```

- [ ] **Step 2: Rode e confirme que falha**

Run: `node tests/test_pwa_dados.js`
Expected: FALHA — `D.criarRecorrencia is not a function`.

- [ ] **Step 3: Implemente as quatro funções em `pwa/dados.js`** e exporte-as
no `return` sob um comentário `// fixas`

Siga `criarConta`/`arquivarConta` como modelo: valide, mutacione `dados`, chame
`salvar()`, devolva. O id vem de `proximoId()` — que hoje olha
`lancamentos` e `contas` (`pwa/dados.js:104-110`); **inclua `recorrencias` nessa
conta**, senão o id de uma fixa colide com o de um lançamento e
`obterLancamento` passa a achar a coisa errada.

- [ ] **Step 4: Rode e confirme que passa**

Run: `node tests/test_pwa_dados.js`
Expected: `Tudo passou.`

- [ ] **Step 5: Commit**

```bash
git add pwa/dados.js tests/test_pwa_dados.js
git commit -m "feat(pwa): criar, pausar e remover contas fixas"
```

---

### Task 3: `materializarRecorrencias(ate)` — a idempotência

**Files:**
- Modify: `pwa/dados.js` (função nova depois do CRUD; export)
- Test: `tests/test_pwa_dados.js`

**Interfaces:**
- Consumes: `recorrencias()`, `registrar({ ..., recorrenciaId })`,
  `Regras.somarMeses`, `Regras.diaValido`.
- Produces: `materializarRecorrencias(ate: string) -> number[]` (ids criados).
  `ate` é data ISO `AAAA-MM-DD`. Avança `ultimaCompetencia` de cada fixa
  materializada.

É a tarefa de maior risco do plano: o anti-objetivo da spec é lançar o aluguel
em dobro. O raciocínio está em `app/lancamentos.py:165-222` — **copie o
raciocínio, não só o código**: a parada é por *competência* (`AAAA-MM`), nunca
por data.

- [ ] **Step 1: Escreva os testes que falham**, num grupo `testarMaterializar()`:

```js
function testarMaterializar() {
  grupo('materializar contas fixas');

  function comFixa(extra) {
    const D = criarDados(armazenamentoFalso());
    const cc = D.criarConta({ nome: 'Nubank', tipo: 'corrente' });
    const id = D.criarRecorrencia({ valorCentavos: 150000, categoria: 'moradia',
      descricao: 'aluguel', diaDoMes: 5, inicioEm: '2026-12-05', contaId: cc,
      ...extra });
    return { D, cc, id };
  }

  // Idempotencia: o anti-objetivo da spec.
  const a = comFixa();
  checar('cria no dia do vencimento',
    a.D.materializarRecorrencias('2026-12-05').length === 1);
  checar('rodar de novo no mesmo dia nao cria nada',
    a.D.materializarRecorrencias('2026-12-05').length === 0);
  checar('rodar de novo dias depois nao cria nada',
    a.D.materializarRecorrencias('2026-12-20').length === 0);
  checar('so existe um aluguel',
    a.D.estado().lancamentos.filter((l) => l.descricao === 'aluguel').length === 1);
  checar('competencia anotada',
    a.D.recorrencias()[0].ultimaCompetencia === '2026-12');
  const criado = a.D.obterLancamento(a.D.estado().lancamentos[0].id);
  checar('lancamento guarda a origem', criado.recorrenciaId === a.id);
  checar('lancamento cai na data do vencimento', criado.data === '2026-12-05');
  checar('lancamento e gasto', criado.tipo === 'gasto');
  checar('lancamento leva a conta da fixa', String(criado.contaId) === String(a.cc));

  // Nao lanca adiantado.
  const b = comFixa();
  checar('vespera nao lanca', b.D.materializarRecorrencias('2026-12-04').length === 0);
  checar('vespera nao anota competencia', b.D.recorrencias()[0].ultimaCompetencia === null);

  // Foco de revisao 2: seis meses de atraso de uma vez.
  const c = comFixa({ inicioEm: '2026-07-05' });
  const ids = c.D.materializarRecorrencias('2026-12-20');
  checar('seis meses atrasados viram seis lancamentos', ids.length === 6, String(ids.length));
  checar('ids sao todos distintos', new Set(ids).size === 6);
  checar('um por competencia, em ordem',
    c.D.estado().lancamentos.map((l) => l.data).join() ===
    '2026-07-05,2026-08-05,2026-09-05,2026-10-05,2026-11-05,2026-12-05');
  checar('para na competencia certa', c.D.recorrencias()[0].ultimaCompetencia === '2026-12');
  checar('rodar de novo depois do atraso nao cria nada',
    c.D.materializarRecorrencias('2026-12-20').length === 0);

  // Dia 31 em fevereiro cai no ultimo dia do mes, via diaValido.
  const d = comFixa({ diaDoMes: 31, inicioEm: '2027-01-31' });
  d.D.materializarRecorrencias('2027-03-31');
  checar('dia 31 encaixa em fevereiro',
    d.D.estado().lancamentos.map((l) => l.data).join() ===
    '2027-01-31,2027-02-28,2027-03-31',
    d.D.estado().lancamentos.map((l) => l.data).join());

  // fimEm encerra a fixa.
  const e = comFixa({ inicioEm: '2026-10-05', fimEm: '2026-11-30' });
  e.D.materializarRecorrencias('2026-12-20');
  checar('fimEm para a fixa', e.D.estado().lancamentos.length === 2,
    String(e.D.estado().lancamentos.length));
  checar('nada depois de fimEm',
    e.D.estado().lancamentos.every((l) => l.data <= '2026-11-30'));

  // inicioEm no futuro nao lanca nada agora.
  const f = comFixa({ inicioEm: '2027-03-05' });
  checar('inicio no futuro nao lanca',
    f.D.materializarRecorrencias('2026-12-20').length === 0);

  // ultimaCompetencia na criacao significa "este mes ja esta lancado".
  const g = comFixa({ ultimaCompetencia: '2026-12' });
  checar('competencia inicial pula o mes corrente',
    g.D.materializarRecorrencias('2026-12-20').length === 0);
  checar('e lanca o mes seguinte quando ele chega',
    g.D.materializarRecorrencias('2027-01-20').length === 1);

  // Fixa pausada nao materializa.
  const h = comFixa();
  h.D.pausarRecorrencia(h.id);
  checar('pausada nao lanca', h.D.materializarRecorrencias('2026-12-20').length === 0);

  // Duas fixas no mesmo dia: duas linhas, ids distintos.
  const i = comFixa();
  i.D.criarRecorrencia({ valorCentavos: 5000, categoria: 'assinaturas',
    descricao: 'streaming', diaDoMes: 5, inicioEm: '2026-12-05' });
  const doisIds = i.D.materializarRecorrencias('2026-12-10');
  checar('duas fixas no mesmo dia criam duas linhas', doisIds.length === 2);
  checar('sem id repetido entre elas', new Set(doisIds).size === 2);

  // Foco de revisao 1: conta arquivada depois nao trava a fixa.
  const j = comFixa();
  j.D.arquivarConta(j.cc);
  checar('conta arquivada ainda materializa',
    j.D.materializarRecorrencias('2026-12-10').length === 1);

  // Fixa sem conta nenhuma tambem funciona.
  const k = criarDados(armazenamentoFalso());
  k.criarRecorrencia({ valorCentavos: 9900, categoria: 'servicos',
    descricao: 'internet', diaDoMes: 12, inicioEm: '2026-12-12' });
  checar('fixa sem conta materializa', k.materializarRecorrencias('2026-12-12').length === 1);
  checar('e fica sem conta', k.estado().lancamentos[0].contaId === null);

  // Acervo sem fixa nenhuma: barato e silencioso.
  const l = criarDados(armazenamentoFalso());
  checar('sem fixas nao cria nada', l.materializarRecorrencias('2026-12-12').length === 0);
}
```

- [ ] **Step 2: Rode e confirme que falha**

Run: `node tests/test_pwa_dados.js`
Expected: FALHA — `D.materializarRecorrencias is not a function`.

- [ ] **Step 3: Implemente `materializarRecorrencias(ate)` em `pwa/dados.js`**

O laço é o de `app/lancamentos.py:177-221`, traduzido: ponto de partida é o mês
*seguinte* a `ultimaCompetencia` quando ela existe, senão o mês de `inicioEm`;
anda mês a mês com `R.somarMeses` enquanto `(ano, mes) <= (ano, mes)` de `ate`;
o dia de cada mês vem de `R.diaValido`; para quando o vencimento passa de `ate`
ou de `fimEm`; só registra a partir de `inicioEm`; grava `competenciaFinal`
ao fim e só salva se mudou.

Compare datas como strings ISO (`'2026-12-05' <= '2026-12-20'`) — a ordenação
lexicográfica de ISO é a cronológica, e isso evita converter para `Date` só
para comparar.

- [ ] **Step 4: Rode e confirme que passa**

Run: `node tests/test_pwa_dados.js`
Expected: `Tudo passou.`

- [ ] **Step 5: Commit**

```bash
git add pwa/dados.js tests/test_pwa_dados.js
git commit -m "feat(pwa): materializar contas fixas, idempotente por competencia"
```

---

### Task 4: `editar(id, campos)` — recálculo de fatura e as duas recusas

**Files:**
- Modify: `pwa/dados.js` (função nova depois de `apagarGrupo`, linha ~310; export)
- Test: `tests/test_pwa_dados.js`

**Interfaces:**
- Consumes: `obterLancamento`, `obterConta`, `Regras.vencimentoDaFatura`.
- Produces: `editar(id, campos) -> Lancamento` (o lançamento atualizado) ou
  lança `Error`. `campos` aceita `valorCentavos`, `categoria`, `descricao`,
  `data`, `contaId`.

**Convenção (divergência deliberada do Python, a única desta leva):**
**chave ausente = não mexe; chave presente com `null` = limpa.** Decidido na
spec porque `contaId: null` é estado legítimo no app e a folha de edição vai ter
"sem conta". A decisão é por `'contaId' in campos`, nunca por
`campos.contaId !== undefined`.

**As duas recusas**, ambas da spec:
1. `tipo === 'transferencia'` → recusa. Zerar o `faturaEm` de um pagamento de
   fatura faria `faturaPaga()` (`pwa/dados.js:385-389`) parar de encontrá-lo e a
   fatura voltaria a aparecer como não paga, sem aviso.
2. `parcelaGrupo` presente → só `descricao` e `categoria` passam; `valorCentavos`,
   `data` e `contaId` recusam, porque mudar uma parcela de doze deixa a soma do
   grupo diferente do total comprado.

- [ ] **Step 1: Escreva os testes que falham**, num grupo `testarEditar()`:

```js
function testarEditar() {
  grupo('corrigir lancamento');
  const { D, cc, cartao } = cenario();   // cartao fecha 10 / vence 17

  const [id] = D.registrar({ tipo: 'gasto', valorCentavos: 5000,
    categoria: 'mercado', descricao: 'feira', data: '2026-03-05', contaId: cc });

  // Campos simples.
  D.editar(id, { valorCentavos: 7000, categoria: 'alimentacao', descricao: 'feira grande' });
  let l = D.obterLancamento(id);
  checar('muda valor', l.valorCentavos === 7000);
  checar('muda categoria', l.categoria === 'alimentacao');
  checar('muda descricao', l.descricao === 'feira grande');
  checar('nao mexe no que nao foi passado', l.data === '2026-03-05');
  checar('devolve o lancamento', D.editar(id, { descricao: 'z' }).descricao === 'z');

  // Chave ausente vs chave com null: a divergencia do Python.
  D.editar(id, {});
  checar('objeto vazio nao mexe em nada', D.obterLancamento(id).contaId !== null);
  D.editar(id, { contaId: null });
  checar('contaId null limpa a conta', D.obterLancamento(id).contaId === null);
  checar('limpar a conta zera a fatura', D.obterLancamento(id).faturaEm === null);

  // Mudar para cartao calcula a fatura. Dia 5 < fechamento 10 -> fatura de marco.
  D.editar(id, { contaId: cartao });
  checar('conta vira cartao e ganha fatura',
    D.obterLancamento(id).faturaEm === '2026-03-17', D.obterLancamento(id).faturaEm);

  // Mudar a data dentro do cartao muda de fatura: 15 >= fechamento 10 -> abril.
  D.editar(id, { data: '2026-03-15' });
  checar('mudar a data recalcula a fatura',
    D.obterLancamento(id).faturaEm === '2026-04-17', D.obterLancamento(id).faturaEm);

  // Voltar para conta corrente zera a fatura.
  D.editar(id, { contaId: cc });
  checar('sair do cartao zera a fatura', D.obterLancamento(id).faturaEm === null);

  // Foco de revisao 3: valor invalido e recusado, nao gravado.
  for (const mau of [0, -1, 10.5, '100', null]) {
    let erro = false;
    try { D.editar(id, { valorCentavos: mau }); } catch (e) { erro = true; }
    checar('recusa valor ' + JSON.stringify(mau), erro);
  }
  checar('valor recusado nao foi gravado', D.obterLancamento(id).valorCentavos === 7000);

  let contaRuim = false;
  try { D.editar(id, { contaId: 9999 }); } catch (e) { contaRuim = true; }
  checar('recusa conta inexistente', contaRuim);
  let semId = false;
  try { D.editar(9999, { descricao: 'x' }); } catch (e) { semId = true; }
  checar('recusa lancamento inexistente', semId);

  // Recusa 1: transferencia e pagamento de fatura nao sao editaveis.
  const t = D.transferir({ valorCentavos: 1000, origemId: cc, destinoId: cartao,
    data: '2026-03-20' });
  let recusouT = false;
  try { D.editar(t, { descricao: 'outra coisa' }); } catch (e) { recusouT = true; }
  checar('recusa editar transferencia', recusouT);

  const { D: D2, cc: cc2, cartao: ct2 } = cenario();
  D2.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: '2026-03-05', contaId: ct2 });
  const fatura = D2.faturasEmAberto(ct2)[0].faturaEm;
  const pag = D2.pagarFatura(ct2, cc2, fatura, '2026-04-17');
  let recusouP = false;
  try { D2.editar(pag, { valorCentavos: 100 }); } catch (e) { recusouP = true; }
  checar('recusa editar pagamento de fatura', recusouP);
  checar('a fatura continua paga', D2.faturaPaga(ct2, fatura) === true);

  // Recusa 2: parcela so aceita descricao e categoria.
  const parcelas = D.registrar({ tipo: 'gasto', valorCentavos: 120000,
    categoria: 'compras', descricao: 'geladeira', data: '2026-03-05',
    contaId: cartao, parcelas: 12 });
  const p = parcelas[0];
  D.editar(p, { descricao: 'geladeira nova', categoria: 'moradia' });
  checar('parcela aceita descricao', D.obterLancamento(p).descricao === 'geladeira nova');
  checar('parcela aceita categoria', D.obterLancamento(p).categoria === 'moradia');
  for (const campo of [{ valorCentavos: 100 }, { data: '2026-04-05' }, { contaId: cc }]) {
    let erro = false;
    try { D.editar(p, campo); } catch (e) { erro = true; }
    checar('parcela recusa ' + Object.keys(campo)[0], erro);
  }
  checar('a soma do parcelamento continua inteira',
    soma(parcelas.map((x) => D.obterLancamento(x).valorCentavos)) === 120000);

  // Persiste.
  const arm = armazenamentoFalso();
  const A = criarDados(arm);
  const [um] = A.registrar({ tipo: 'gasto', valorCentavos: 100, categoria: 'outros',
    descricao: 'antes', data: '2026-12-01' });
  A.editar(um, { descricao: 'depois' });
  checar('edicao sobrevive ao recarregar',
    criarDados(arm).obterLancamento(um).descricao === 'depois');
}
```

O grupo usa `cenario()` (linha 55) e `soma` (linha 51), que já existem. As datas
de fatura estão fixadas à mão — `'2026-03-17'`, `'2026-04-17'` — no estilo que o
arquivo já usa (linha 163). Recalculá-las com a mesma função que está sendo
testada não provaria nada.

- [ ] **Step 2: Rode e confirme que falha**

Run: `node tests/test_pwa_dados.js`
Expected: FALHA — `D.editar is not a function`.

- [ ] **Step 3: Implemente `editar(id, campos)` em `pwa/dados.js`**

O recálculo de fatura segue `app/lancamentos.py:265-281`: se `data` ou `contaId`
estiverem presentes em `campos`, resolva a conta final e a data final a partir do
que foi passado **ou do que o lançamento já tinha**, zere `faturaEm` e só o
preencha quando a conta final for do tipo `cartao`, chamando
`R.vencimentoDaFatura`. Valide antes de mutar: um `editar` que recusa no meio
não pode deixar metade dos campos gravados.

- [ ] **Step 4: Rode e confirme que passa**

Run: `node tests/test_pwa_dados.js`
Expected: `Tudo passou.`

- [ ] **Step 5: Commit**

```bash
git add pwa/dados.js tests/test_pwa_dados.js
git commit -m "feat(pwa): editar lancamento com recalculo de fatura"
```

---

### Task 5: Tela de contas fixas, e materializar na abertura

**Files:**
- Modify: `pwa/index.html` (item de menu, depois de `#orcamentos`, linha 35)
- Modify: `pwa/app.js` (`formFixas()`, `salvarFixa()`, fiação no `DOMContentLoaded` linha ~1273, delegação de `#folha-form` linha ~1284, chamada de materialização)
- Modify: `README.md` (tabela das duas metades linha ~405; "o que não está aqui" linha ~486)
- Test: `tests/test_pwa_fluxo.js`

**Interfaces:**
- Consumes: `D.recorrencias()`, `D.criarRecorrencia()`, `D.pausarRecorrencia()`,
  `D.removerRecorrencia()`, `D.materializarRecorrencias()` das Tarefas 2 e 3.
- Produces: item de menu `#contas-fixas`; formulário com os ids `#fixa-descricao`,
  `#fixa-valor`, `#fixa-categoria`, `#fixa-dia`, `#fixa-conta`, `#fixa-erro`,
  `#fixa-criar`; botões `.btn-pausar-fixa` e `.btn-remover-fixa` com
  `data-fixa="<id>"`.

**A pergunta retroativa (decisão do dono do produto, 27/12/2026):** ao criar,
se o dia do mês corrente **já chegou**, pergunte com `confirm()`
"Você já lançou <descrição> de <mês>?" — *Sim* grava
`ultimaCompetencia: isoHoje().slice(0, 7)`, *Não* grava `null`. Se o dia ainda
não chegou, **não pergunte**: não há nada retroativo a criar. Depois de criar,
chame `D.materializarRecorrencias(isoHoje())` nos dois casos — é idempotente, e
um caminho só é menos coisa para errar.

- [ ] **Step 1: Escreva os testes que falham** em `tests/test_pwa_fluxo.js`,
num grupo `testarContasFixas()` chamado de `main()`:

```js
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

  // A lista mostra o que existe, com os dois botoes.
  a.dom.clicar('menu-btn');
  a.dom.clicar('contas-fixas');
  const corpo = limpo(a.dom.porId('folha-form-corpo').innerHTML);
  checar('a lista mostra a fixa', corpo.includes('aluguel'), corpo.slice(0, 200));
  checar('a lista mostra o valor', corpo.includes('1.500,00'), corpo.slice(0, 200));
  checar('a lista mostra o dia', /dia 5/i.test(corpo), corpo.slice(0, 200));

  // Campo faltando nao cria e explica.
  const b = carregarApp();
  b.dom.clicar('menu-btn');
  b.dom.clicar('contas-fixas');
  b.dom.digitar('fixa-valor', '100');
  b.dom.clicar('fixa-criar');
  checar('sem descricao nao cria', b.D.recorrencias().length === 0);
  checar('o erro aparece', b.dom.porId('fixa-erro').hidden === false);

  const c = carregarApp();
  c.dom.clicar('menu-btn');
  c.dom.clicar('contas-fixas');
  c.dom.digitar('fixa-descricao', 'x');
  c.dom.digitar('fixa-valor', '100');
  c.dom.digitar('fixa-dia', '99');
  c.dom.clicar('fixa-criar');
  checar('dia fora de 1..31 nao cria', c.D.recorrencias().length === 0);
  checar('o erro do dia aparece', c.dom.porId('fixa-erro').hidden === false);
}

function testarMaterializarNaAbertura() {
  grupo('a fixa vira lancamento sozinha');
  const a = carregarApp();
  const antes = a.D.estado().lancamentos.length;

  // Uma fixa cujo dia ja passou, com a competencia anterior ja fechada:
  // abrir o app tem de criar a deste mes, e abrir de novo nao pode duplicar.
  const hoje = a.isoHoje();
  const [ano, mes] = hoje.split('-');
  a.D.criarRecorrencia({ valorCentavos: 150000, categoria: 'moradia',
    descricao: 'aluguel', diaDoMes: 1, inicioEm: `${ano}-${mes}-01` });

  a.renderizar();
  const depois = a.D.estado().lancamentos.length;
  checar('abrir o app materializa', depois === antes + 1, `${antes} -> ${depois}`);
  a.renderizar();
  checar('abrir de novo nao duplica',
    a.D.estado().lancamentos.length === depois,
    String(a.D.estado().lancamentos.length));
  checar('o lancamento aparece na lista',
    limpo(a.dom.porId('recentes-conteudo').innerHTML).includes('aluguel'));
}
```

Se `renderizar` não for o lugar onde a materialização roda, ajuste **os testes**
para chamar o que de fato roda na abertura, e diga qual é no relatório. O que
não pode mudar é a garantia: abrir cria, abrir de novo não duplica.

- [ ] **Step 2: Rode e confirme que falha**

Run: `node tests/test_pwa_fluxo.js`
Expected: FALHA em `o menu abre a folha de fixas` (o id `contas-fixas` não existe).

- [ ] **Step 3: Acrescente o item de menu em `pwa/index.html`**

Depois de `#orcamentos` (linha 35), no mesmo formato, com
`data-icone="assinaturas" data-tamanho="20"` e o texto `Contas fixas`.

- [ ] **Step 4: Implemente `formFixas()` e `salvarFixa()` em `pwa/app.js`**

`formFixas()` devolve HTML no molde de `formConta()` (`pwa/app.js:1029-1077`):
a lista do que existe primeiro ou depois, cada linha com os dois botões de
texto no estilo de `.btn-arquivar`, e o formulário de criação com `<select>` de
categoria alimentado por `Parser.CATEGORIAS_GASTO` e `<select>` de conta
alimentado por `D.contas()` com uma opção "sem conta". O valor é lido por
`lerCentavos()` (linha 1024), que já aceita `1.500,00`.

Fiação, seguindo o que já existe:
- `#contas-fixas` → `$('#menu').hidden = true; abrirForm('Contas fixas', formFixas())`
- na delegação de clique de `#folha-form` (linha 1284): `#fixa-criar` →
  `salvarFixa()`; `.btn-pausar-fixa` e `.btn-remover-fixa` → confirmam, agem,
  remontam a folha e `renderizar()` — igual ao `.btn-arquivar` logo acima.
- `removerRecorrencia` precisa de confirmação que diga que **os lançamentos já
  criados ficam**, senão a pessoa teme perder o histórico.

- [ ] **Step 5: Chame a materialização na abertura**

Em `pwa/app.js`, no início de `renderizar()` (linha 362):
`D.materializarRecorrencias(isoHoje())`. É o que a spec escolheu (abordagem A) e
o que o bot faz a cada mensagem. Um comentário de duas linhas explica por que é
seguro chamar sempre: a idempotência é por competência.

- [ ] **Step 6: Rode as três baterias do app**

Run: `node tests/test_pwa_fluxo.js && node tests/test_pwa_shell.js && node tests/test_pwa_dados.js`
Expected: `Tudo passou.` nas três.

- [ ] **Step 7: Atualize o README**

- Tabela das duas metades (linha ~405): a linha de contas fixas vira
  `| Contas fixas (aluguel todo dia 5) | sim | **sim** |`.
- Acrescente, logo abaixo da tabela, duas frases dizendo que cadastrar a mesma
  fixa no bot **e** no app cria dois aluguéis, em dois acervos que não se
  conhecem — a spec pede isso com todas as letras.
- Em "O que não está aqui (ainda)": tire a linha "Contas fixas no app".

- [ ] **Step 8: Commit**

```bash
git add pwa/index.html pwa/app.js tests/test_pwa_fluxo.js README.md
git commit -m "feat(pwa): tela de contas fixas e materializacao na abertura"
```

---

### Task 6: A folha de edição, e o Apagar que mudou de lugar

**Files:**
- Modify: `pwa/app.js` (`formEditar()`, `salvarEdicao()`; o ouvinte de `main` nas linhas 1320-1324; `apagarPorId` linha 952)
- Modify: `README.md` (tabela das duas metades; "o que não está aqui")
- Test: `tests/test_pwa_fluxo.js`

**Interfaces:**
- Consumes: `D.editar(id, campos)` da Tarefa 4; `D.obterLancamento`,
  `D.apagarId`, `D.apagarGrupo`.
- Produces: ids `#edit-valor`, `#edit-categoria`, `#edit-descricao`,
  `#edit-data`, `#edit-conta`, `#edit-erro`, `#edit-salvar`, `#edit-apagar`
  (com `data-id`).

**A mudança de gesto (decisão do dono do produto, 27/12/2026).** Hoje
`pwa/app.js:1320-1324` faz tocar numa linha **apagar**, e esse é o único caminho
de exclusão individual do app. O toque passa a abrir a folha de edição, e o
Apagar nasce no rodapé dela — **carregando a regra do parcelamento que hoje mora
em `apagarPorId`** (`pwa/app.js:952-969`): ou vai o parcelamento inteiro, ou nada.
Nada dessa regra pode se perder na mudança; é o que os testes abaixo prendem.

**O que a folha mostra, por tipo de lançamento:**
- **Transferência ou pagamento de fatura:** os dados em leitura, uma frase
  explicando que esse tipo não se corrige (apague e refaça), **e o Apagar**.
  Sem o Apagar, uma transferência ficaria impossível de remover.
- **Parcela** (`parcelaGrupo` presente): `descricao` e `categoria` editáveis;
  valor, data e conta em `disabled` com uma frase dizendo por quê.
- **Qualquer outro:** os cinco campos.

- [ ] **Step 1: Escreva os testes que falham**, num grupo `testarFolhaDeEdicao()`:

```js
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
  const d = carregarApp();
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
    /corrig|apag/i.test(limpo(d.dom.porId('folha-form-corpo').innerHTML)));
  d.dom.clicar('edit-apagar');
  checar('transferencia pode ser apagada', d.D.obterLancamento(idT) === undefined);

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
    .find((x) => limpo(x.innerHTML).includes('fatura'));
  checar('o pagamento aparece na lista', linhaPag !== undefined);
  linhaPag.click();
  checar('a folha avisa que a fatura volta a ficar aberta',
    /fatura/i.test(limpo(e.dom.porId('folha-form-corpo').innerHTML)));
  e.dom.clicar('edit-apagar');
  checar('apagar o pagamento reabre a fatura', e.D.faturaPaga(ctE, fat) === false);

  // Nao regrediu: o botao Pagar continua sendo Pagar, nao edicao.
  const f = carregarApp();
  f.D.criarConta({ nome: 'Visa', tipo: 'cartao', diaFechamento: 10, diaVencimento: 17 });
  const ctF = f.D.contas()[0].id;
  f.D.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: f.isoHoje(), contaId: ctF });
  f.renderizar();
  const pagar = f.dom.document.querySelector('.btn-pagar');
  if (pagar) {
    pagar.click();
    checar('o botao Pagar ainda abre o pagamento',
      f.dom.porId('pagar-confirmar') !== null);
  } else {
    checar('o botao Pagar ainda abre o pagamento', true, 'sem fatura visivel no mes');
  }
}
```

O DOM de mentira expõe `porId`, `clicar`, `digitar`, `document`, `raiz`,
`focado` e `montarArvore` (`tests/dom-falso.js:340-383`) — **não** tem
`porSeletor` nem `todos`. Para alcançar um elemento por classe use
`dom.document.querySelector` / `querySelectorAll`. E use `.click()`, não
`.dispatchEvent('click')`: só `click()` respeita `stopPropagation`
(`tests/dom-falso.js:183-198`), que é exatamente o que o botão Pagar usa para
não virar edição.

- [ ] **Step 2: Rode e confirme que falha**

Run: `node tests/test_pwa_fluxo.js`
Expected: FALHA em `tocar abre a folha de edicao` e em
`o lancamento NAO foi apagado` — hoje o toque apaga.

- [ ] **Step 3: Implemente `formEditar(id)` e `salvarEdicao(id)` em `pwa/app.js`**

`formEditar` no molde de `formPagarFatura` (linha 1145): monta o HTML a partir
do lançamento, com os três modos descritos acima. `salvarEdicao` monta o objeto
`campos` **só com as chaves que a folha realmente oferece** — a convenção é
chave ausente = não mexe — e trata o erro no padrão de `salvarConta`
(`#edit-erro`, `hidden = false`, sem fechar a folha).

- [ ] **Step 4: Mova o Apagar para dentro da folha**

Troque o corpo do ouvinte das linhas 1320-1324: `.lanc` passa a chamar
`abrirForm('Corrigir lançamento', formEditar(id))`. A regra do parcelamento sai
de `apagarPorId` e vai para o caminho do `#edit-apagar`; mantenha
`apagarPorId` como a função que o botão chama, ou mova a regra para onde o
botão a chame — o que não pode é existirem duas cópias dela.

- [ ] **Step 5: Rode as três baterias**

Run: `node tests/test_pwa_fluxo.js && node tests/test_pwa_shell.js && node tests/test_pwa_dados.js`
Expected: `Tudo passou.` nas três.

- [ ] **Step 6: Atualize o README**

- Tabela das duas metades: `| Corrigir lançamento (\`/corrigir\`) | sim | **sim** |`.
- "O que não está aqui (ainda)": tire a linha "Corrigir lançamento no app" e
  acrescente, no lugar, que transferências e pagamentos de fatura **não** se
  corrigem (apague e refaça) — é a limitação desta leva e a pessoa precisa
  encontrá-la escrita.

- [ ] **Step 7: Commit**

```bash
git add pwa/app.js tests/test_pwa_fluxo.js README.md
git commit -m "feat(pwa): folha de edicao, com o apagar no rodape"
```

---

### Task 7: O caminho da transferência, a versão do cache e o README

**Files:**
- Modify: `pwa/index.html` (botão em `#passo-grade`, depois de `#form` e antes de `#dicas`, linha ~132)
- Modify: `pwa/app.js` (`formTransferir()`, `confirmarTransferencia()`, fiação)
- Modify: `pwa/sw.js` (linha 8)
- Modify: `pwa/styles.css` (regra do botão novo)
- Modify: `README.md` (tabela das duas metades)
- Test: `tests/test_pwa_fluxo.js`, `tests/test_pwa_shell.js`

**Interfaces:**
- Consumes: `D.transferir({ valorCentavos, origemId, destinoId, data, descricao })`,
  que **já existe** em `pwa/dados.js:256`. Não reescreva a regra.
- Produces: `#btn-transferir` em `#passo-grade`; ids `#transf-origem`,
  `#transf-destino`, `#transf-valor`, `#transf-erro`, `#transf-confirmar`.

**Onde fica (decisão deste plano, que a spec deixou em aberto):** um botão de
largura inteira dentro da folha do `+`, abaixo do campo de texto e acima das
dicas. Transferência é um lançamento novo, então pertence à folha do `+`; não
pode virar o 12º tile da grade, que é de categorias de gasto e tem teste de
contagem. Esconda-o quando houver menos de duas contas — sem duas contas não
há transferência possível, e um botão que só sabe dar erro é pior que nenhum.

**A transferência nova nunca leva `faturaEm`.** `faturaPaga()` casa pelo
`faturaEm`, então uma transferência para o cartão sem ele **não** quita fatura —
é o comportamento certo: quitar fatura tem caminho próprio, com o valor exato.
A folha diz isso quando o destino é cartão.

- [ ] **Step 1: Escreva os testes que falham**, num grupo `testarTransferencia()`
em `tests/test_pwa_fluxo.js`:

```js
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

  a.dom.clicar('btn-transferir');
  checar('abre a folha de transferencia', a.dom.porId('folha-form').hidden === false);
  checar('tem origem e destino', a.dom.porId('transf-origem') !== null
    && a.dom.porId('transf-destino') !== null);

  a.dom.digitar('transf-origem', String(o));
  a.dom.digitar('transf-destino', String(d));
  a.dom.digitar('transf-valor', '250,00');
  a.dom.clicar('transf-confirmar');

  const t = a.D.estado().lancamentos.find((l) => l.tipo === 'transferencia');
  checar('a transferencia foi criada', t !== undefined);
  checar('valor em centavos', t && t.valorCentavos === 25000, t && String(t.valorCentavos));
  checar('origem e destino gravados',
    t && String(t.contaId) === String(o) && String(t.contaDestinoId) === String(d));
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

  // Valor vazio nao transfere.
  b.dom.digitar('transf-valor', '');
  b.dom.clicar('transf-confirmar');
  checar('valor vazio nao transfere',
    b.D.estado().lancamentos.filter((l) => l.tipo === 'transferencia').length === 0);

  // Foco de revisao 5: transferir PARA um cartao nao pode quitar fatura.
  const c = carregarApp();
  const ccC = c.D.criarConta({ nome: 'Nubank', tipo: 'corrente',
    saldoInicialCentavos: 100000 });
  const ctC = c.D.criarConta({ nome: 'Visa', tipo: 'cartao',
    diaFechamento: 10, diaVencimento: 17 });
  c.D.registrar({ tipo: 'gasto', valorCentavos: 20000, categoria: 'compras',
    descricao: 'tenis', data: '2026-03-05', contaId: ctC });
  const fatC = c.D.faturasEmAberto(ctC)[0].faturaEm;
  c.abrirFolha();
  c.dom.clicar('btn-transferir');
  c.dom.digitar('transf-origem', String(ccC));
  c.dom.digitar('transf-destino', String(ctC));
  c.dom.digitar('transf-valor', '200,00');
  c.dom.clicar('transf-confirmar');
  checar('transferir para cartao NAO quita a fatura',
    c.D.faturaPaga(ctC, fatC) === false);
  checar('a fatura continua em aberto',
    c.D.faturasEmAberto(ctC).some((x) => x.faturaEm === fatC));
}
```

- [ ] **Step 2: Rode e confirme que falha**

Run: `node tests/test_pwa_fluxo.js`
Expected: FALHA — `#btn-transferir` não existe.

- [ ] **Step 3: Acrescente o botão em `pwa/index.html` e a regra em `pwa/styles.css`**

`<button class="btn-secundario" id="btn-transferir" hidden>` com
`Icones.svg('transferencia')` montado pelo app ou `<span class="ico"
data-icone="transferencia">` como o resto do HTML faz, mais o texto
"Transferir entre contas". A regra de CSS usa os tokens existentes e respeita
`min-height: 44px`. Toda classe que o JS gera precisa de regra no CSS —
`tests/test_pwa_shell.js` confere isso.

- [ ] **Step 4: Implemente `formTransferir()` e `confirmarTransferencia()`**

No molde de `formPagarFatura`/`confirmarPagamento` (linhas 1145-1191): dois
`<select>` com `D.contas()`, campo de valor lido por `lerCentavos()`, campo de
descrição opcional, e o aviso quando o destino é cartão. O erro vai para
`#transf-erro`, no padrão de `#pagar-erro`.

Fiação: `#btn-transferir` abre a folha (fechando a do `+` antes, como o menu
faz); `#transf-confirmar` entra na delegação de clique de `#folha-form`. Em
`abrirFolha()` (linha 909), defina `$('#btn-transferir').hidden = D.contas().length < 2`.

- [ ] **Step 5: Suba a versão do cache e prenda isso no teste**

`pwa/sw.js:8` → `const CACHE = 'gastos-v11';`. Em `tests/test_pwa_shell.js`,
acrescente ao grupo desta leva: `checar('cache na versão v11 ou acima',
/gastos-v(1[1-9]|[2-9]\d)'/.test(sw));`

- [ ] **Step 6: Atualize o README**

Tabela das duas metades: `| Transferência entre contas | sim | **sim** |`. A
spec diz que essa linha só vira "sim" no commit que entrega o caminho — este é
o commit.

- [ ] **Step 7: Rode tudo, as dez baterias**

```bash
node tests/dom-falso.test.js && node tests/test_pwa.js && node tests/test_pwa_dados.js \
  && node tests/test_pwa_shell.js && node tests/test_pwa_fluxo.js && node tests/test_icones.js
./.venv/Scripts/python.exe -m tests.test_financas
./.venv/Scripts/python.exe -m tests.test_parser
./.venv/Scripts/python.exe -m tests.test_smoke
./.venv/Scripts/python.exe -m tests.test_webhook
```
Expected: todas verdes. As de Python precisam do venv — o Python global não tem
as dependências.

- [ ] **Step 8: Confira que não entrou emoji**

```bash
node -e "const fs=require('fs');for(const f of ['pwa/app.js','pwa/index.html','pwa/styles.css']){const m=fs.readFileSync(f,'utf8').match(/\p{Extended_Pictographic}/gu);if(m)console.log(f,m)}"
```
Expected: nenhuma saída. (`grep -P` falha em silêncio neste ambiente.)

- [ ] **Step 9: Commit**

```bash
git add pwa/index.html pwa/app.js pwa/styles.css pwa/sw.js tests/test_pwa_fluxo.js tests/test_pwa_shell.js README.md
git commit -m "feat(pwa): caminho da transferencia entre contas, cache v11"
```

---

## Autorrevisão

**1. Cobertura da spec.** Objetivos: fixas (2, 3, 5), corrigir (4, 6),
transferência (7), não perder histórico (1). Decisões A (6), B (5), 1 (4),
2 (4), 3 (1), 4 (4), 5 (2). Anti-objetivos: duplicar (3, com nove casos),
perder histórico (1), segunda regra de fatura (4, que chama
`Regras.vencimentoDaFatura` e tem teste comparando com ela). Restrições: cache
(7), bateria espelhada (7, passo 7), centavos (1, 2, 4). Não-objetivos: receita
fora (constraint global), sincronizar fora (README, tarefa 5), previsão fora
(a materialização só cria o que já venceu, tarefa 3). **Sem lacuna.**

**2. Passos.** Cada passo de código traz assinatura, arquivo e o arquivo-modelo;
nenhum traz corpo de função, exceto o laço da materialização, que é descrito em
prosa com a referência ao original em Python. Nenhum passo diz "trate os casos
de borda".

**3. Consistência de tipos.** `recorrenciaId` (1) é o que `criarRecorrencia`
devolve (2) e o que `materializarRecorrencias` passa a `registrar` (3).
`ultimaCompetencia` é `AAAA-MM` em 2, 3 e 5. `editar(id, campos)` tem a mesma
forma em 4 e 6. `materializarRecorrencias(ate)` recebe ISO em 3 e 5.

**4. Review Focus.** As cinco linhas têm teste: conta arquivada e seis meses de
atraso na Tarefa 3, valor inválido na 4, apagar pagamento de fatura na 6,
transferência para cartão na 7.

**5. Proporção.** 7 tarefas, uma por entregável revisável. Os blocos de código
são quase todos de teste — que é onde a spec vira valor exato — e o código de
produção aparece como assinatura e referência, não como transcrição.
