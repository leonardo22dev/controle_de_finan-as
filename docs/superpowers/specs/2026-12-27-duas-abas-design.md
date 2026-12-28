# Duas abas abertas não podem apagar o lançamento uma da outra — desenho

**Data:** 27/12/2026
**Estado:** aprovado pelo parceiro em 27/12/2026

## A intenção, e por que agora

Abrir o app em duas abas hoje perde lançamento em silêncio. `pwa/dados.js:71`
lê o acervo **uma vez**, quando a aba abre (`let dados = carregar()`), e
`pwa/dados.js:233` grava o **objeto inteiro**
(`setItem(CHAVE, JSON.stringify(dados))`). Então a segunda aba grava por cima
de tudo que a primeira lançou depois que ela abriu — sem erro, sem aviso, sem
jeito de perceber antes de dar falta.

Não é cenário raro. É o que acontece com quem deixa o app fixado numa aba e
abre outra pelo atalho. E com o PWA instalado ao lado da aba do navegador, são
duas abas por construção.

Vale para o acervo todo, não só para lançamentos: contas, contas fixas e
orçamentos moram no mesmo objeto e somem do mesmo jeito. Uma aba velha pode
apagar uma conta criada na outra e deixar os lançamentos dela apontando para o
nada, ou recuar o `ultimaCompetencia` de uma conta fixa e fazer o aluguel ser
lançado de novo.

## Objetivos

1. Nenhum lançamento se perde porque havia outra aba aberta.
2. A proteção vale para o acervo inteiro — contas, contas fixas e orçamentos
   junto com os lançamentos.
3. A aba parada se atualiza sozinha, sem precisar recarregar.
4. A reconciliação não custa tempo perceptível.

## Não-objetivos

- **Sincronizar entre aparelhos.** Isso é servidor, e o app é offline-first por
  decisão. Duas abas do mesmo navegador é outro problema, e é este.
- Preservar a intenção de duas edições simultâneas do **mesmo** lançamento. A
  última gravação vale.
- Histórico, desfazer, ou registro de conflito.

## Anti-objetivos

1. **Nunca travar o lançamento.** Nada de "feche a outra aba para continuar".
2. **Nunca ressuscitar um lançamento apagado de propósito.**
3. **Nunca perder o lançamento recém-feito** para evitar uma duplicata.

## Restrições

- Sem dependências, sem CDN, sem build.
- Dinheiro continua inteiro de centavos.
- Comentários em português explicando o porquê.
- Subir o cache do service worker.
- **O formato guardado não muda.** É o mesmo JSON que os backups exportados
  usam, e mudá-lo quebraria importação de backup antigo.

## Abordagens consideradas

**A — Só o ouvinte de `storage`.** O navegador avisa a outra aba quando a chave
muda. Resolve a tela desatualizada, mas **não resolve a perda**: o evento chega
*depois* da gravação, quando o dado da outra aba já foi sobrescrito.
Necessário, insuficiente.

**B — Travar a segunda aba.** "Este app já está aberto em outra aba." Hostil,
precisa de batimento para saber que a primeira aba morreu, e quebra o
anti-objetivo 1.

**C — Reler antes de cada gravação, e o ouvinte junto. Escolhida.** Toda
operação que grava relê o armazenamento primeiro, valida e aplica a mudança
sobre o estado fresco, e grava. O que a outra aba escreveu já está lá quando a
mudança é aplicada, então nada é sobrescrito.

**D — Gravar lançamento por lançamento, uma chave cada.** Resolveria na raiz,
mas reescreve o formato guardado e a migração — e o formato é o que os backups
exportados usam.

**E — Unir os dois acervos por id na hora de gravar, com lista de apagados.**
Considerada e **rejeitada na análise**, por dois motivos que o código decide:

- `proximoId()` (`pwa/dados.js:248`) é "maior id já usado + 1". Duas abas que
  abriram com o mesmo acervo dão o **mesmo id** a lançamentos **diferentes**.
  Numa união por id, um dos dois some calado — exatamente o objetivo 1.
- O mesmo "maior + 1" **reaproveita o id** do último lançamento apagado. A
  marca de apagado desse id mataria o próximo lançamento novo — anti-objetivo
  3.

Consertar isso pediria um esquema de id novo que conviva com os dados e os
backups já existentes. A releitura não precisa de nada disso: o `proximoId()` é
calculado **depois** da releitura, então ele enxerga o id que a outra aba usou.

## Decisões

1. **A releitura fica na entrada de cada operação que grava, não dentro do
   `salvar()`.** A validação precisa rodar sobre o estado fresco também —
   senão uma aba velha paga uma fatura que a outra já pagou, ou cria a segunda
   conta com o mesmo nome. São as 16 chamadas de `salvar()` em `pwa/dados.js`,
   cada uma embrulhada na sua função pública.

2. **Tudo síncrono, de ponta a ponta.** Um `await` no meio reabriria a janela
   que estamos fechando. `localStorage` é síncrono; não há motivo para outra
   coisa.

3. **Sem união e sem lista de apagados** — pelos dois motivos de id acima. Isso
   também mantém o formato guardado intacto: `migrar()` não muda, e backup
   antigo continua importável.

4. **"Apagar tudo" e "Importar backup" ganham da aba velha.** As duas trocam o
   acervo inteiro (`substituir` e `limpar`, `pwa/dados.js:915` e `:921`) e
   gravam. Uma aba velha que mexer depois relê antes, então ela **não consegue**
   regravar o acervo antigo. É o anti-objetivo 2 resolvido pela mesma mecânica.

5. **Operação cujo alvo sumiu falha limpo.** Se a outra aba importou um backup,
   o lançamento que esta aba ia editar pode não existir mais. Vale o caminho de
   "não encontrei" que as funções já têm; o ouvinte redesenha e tira o
   formulário velho da frente.

6. **O ouvinte de `storage` relê e redesenha, e não grava nada.** Um ouvinte que
   grava fica ecoando entre as abas.

7. **Gravação que falhou segura a releitura.** Hoje, quando o armazenamento
   recusa a escrita (cota cheia, modo privado), `salvar()` devolve `false`, o
   lançamento fica na memória, aparece na tela e sai na próxima gravação que
   der certo. Reler antes da próxima operação jogaria esse lançamento fora em
   silêncio — anti-objetivo 3. Então, enquanto houver mudança não gravada, a
   releitura é pulada e a gravação é tentada de novo com o estado acumulado.
   Custa um sinalizador. O preço é que, nesse estado, aquela gravação ainda
   pode passar por cima da outra aba — aceitável: é um estado já degradado, com
   aviso na tela.

## O que fica a critério de quem constrói

- O nome e a forma do embrulho (uma função `comDadosFrescos(fn)`, ou a
  releitura no começo de cada função pública).
- Se o ouvinte redesenha tudo ou só o que mudou.
- Como provar duas abas no teste: dois `carregarApp()` sobre o **mesmo** objeto
  `armazenamento` injetado é o caminho que a bateria já permite
  (`tests/test_pwa_fluxo.js:42`).

**Armadilha conhecida:** `estado()` devolve o objeto `dados` por referência, e a
releitura troca esse objeto. Hoje ninguém guarda a referência numa variável que
sobreviva a uma gravação — todos os usos chamam `D.estado()` na hora
(`pwa/app.js:644`, `:1059`, `:1130`, `:1194`, `:1639`) — e `substituir`/`limpar`
já trocavam o objeto. Conferir que continua assim ao mexer.
