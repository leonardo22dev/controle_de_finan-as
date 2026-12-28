# A fatura só está paga quando o dinheiro cobre — desenho

**Data:** 27/12/2026
**Estado:** aprovado pelo parceiro em 27/12/2026

## A intenção, e por que agora

Hoje "paga" é definida como *existir* uma transferência para o cartão com
aquele vencimento. O valor nunca entra na conta. Está escrito assim nos dois
lados, com o mesmo texto: `app/db.py:594` e `pwa/dados.js:781`.

**O defeito é alcançável no app hoje, sem truque nenhum.** `registrar()` não
tem guarda de fatura paga. Então: pague a fatura de março, lance depois uma
compra com data de março, e a fatura continua marcada como paga — com um total
maior do que o dinheiro que saiu. Nenhum botão de Pagar aparece para a
diferença, porque `faturaPaga()` já respondeu que sim. O dinheiro falta e o app
diz que está tudo quitado.

O que torna isto urgente é que o defeito já custou **três contornos** no PWA,
cada um com o motivo escrito no próprio código:

| Onde | O que faz | O que o comentário diz |
|---|---|---|
| `pwa/dados.js:481` | `editar` recusa mexer em compra de fatura quitada | "faturaPaga() não olha o valor: mudar uma compra já quitada deixaria a fatura paga com outro total" |
| `pwa/dados.js:523` | `editar` recusa mover compra **para dentro** de fatura quitada | "Nem entrar: a compra ficaria dada como paga sem o dinheiro ter saído" |
| `pwa/dados.js:628` | conta fixa degrada para "sai sem conta" no mês de fatura quitada | "Mexer em faturaPaga() seria redesenhar a quitação" |

Os três existem para compensar a mesma fraqueza — e, como `registrar()` não tem
guarda, eles nem fecham o buraco: tapam três entradas e deixam a porta da
frente aberta. Com "paga" medida por valor, uma compra nova simplesmente
**reabre** a fatura com o restante, e dois dos três deixam de ter razão de ser.

O bot não tem nenhuma das três defesas — usa `fatura_paga` num único lugar, a
guarda de pagamento duplo em `app/lancamentos.py:147`. As duas metades
divergiram, e esta leva as reconcilia na regra certa.

## Objetivos

1. Uma fatura está paga quando a soma dos pagamentos amarrados a ela cobre o
   total devido.
2. Quem pagou parte vê **quanto falta**, e consegue pagar o restante.
3. Uma compra lançada numa fatura já quitada reabre a fatura, em vez de ser
   recusada (PWA) ou de inflar uma fatura "paga" (bot).
4. As duas metades passam a dizer a mesma coisa, defendida pela bateria
   espelhada.

## Não-objetivos

- **Juros e rotativo.** Pagar o mínimo gera encargo no mês seguinte; modelar
  isso é outro projeto e envolve taxa, que o app não guarda.
- **Parcelamento de fatura** ("pagar em 3x").
- Alertar sobre pagamento insuficiente no momento do pagamento. Mostrar o que
  falta já é a informação; julgar a escolha de quem pagou não é nosso papel.
- Mudar como a compra entra na fatura (`vencimentoDaFatura` fica como está).

## Anti-objetivos

1. **Nunca dizer "paga" quando não está** — e nunca dizer "em aberto" uma
   fatura cujo pagamento cobriu.
2. **Nunca bloquear o lançamento.** A compra entra, e a fatura reabre.
3. **Nunca cobrar duas vezes.** Pagar o restante tem de pagar o restante, não o
   total de novo — é o erro que o conserto do `/corrigir` acabou de fechar.

## Restrições

- Dinheiro é sempre inteiro de centavos. Nunca float. Cobertura é comparação
  entre inteiros.
- Sem dependências, sem CDN, sem build no PWA.
- **O espelho se aplica, e é o ponto:** a regra existe nos dois lados, então
  cada comportamento novo ganha teste em `tests/test_financas.py` **e** no lado
  JS correspondente.
- Comentários em português explicando o porquê.
- Subir o cache do service worker.

## Abordagens consideradas

**A — Somar os pagamentos e comparar com o total.** Escolhida. `faturaPaga`
deixa de perguntar "existe pagamento?" e passa a perguntar "os pagamentos
cobrem?". Não precisa de coluna nova: os pagamentos já são transferências
amarradas ao vencimento, e o total já é somável.

**B — Guardar um campo `quitada`.** Rejeitada: faturas não são linhas, são
agrupamentos derivados de `fatura_em`. Criar a entidade para guardar um booleano
introduz um estado que pode divergir do que as linhas dizem — e divergência
silenciosa é o defeito que estamos consertando.

**C — Recusar pagamento diferente do total.** Rejeitada: impede o pagamento
mínimo, que é uso real no Brasil, e empurra a pessoa a registrar um valor falso
para o app aceitar.

## Decisões

1. **Paga = soma dos pagamentos ≥ total devido.** Tomada pelo parceiro.

2. **`pagar_fatura` paga o restante, não o total.** Com pagamento parcial
   existente, o valor proposto é `total − já pago`. A guarda de pagamento duplo
   continua, mas passa a recusar só quando **não falta nada**.

3. **`faturas_em_aberto` mostra o restante.** Uma fatura parcialmente paga
   continua na lista, com o quanto falta — não com o total original, que
   mentiria para cima.

4. **Duas das três defesas do PWA saem; a primeira não some, encolhe.**
   Nomeado aqui para que a mudança dos testes que as fixam não pareça uma
   guarda sendo afrouxada por tarefa posterior — ela é intencional, e este
   parágrafo é a autorização.
   *As guardas vão nomeadas pela função que as contém, não por número de
   linha: duas delas deixaram de existir e a terceira já mudou de lugar duas
   vezes desde que este parágrafo foi escrito.*
   - Em `editar()`, a que não deixava **entrar** em fatura quitada (o
     `throw` de "a fatura de … já foi paga" no recálculo de `faturaEm`)
     **sai**: agora a fatura reabre com a diferença.
   - Em `materializarUma()`, a degradação `emFaturaPaga` que fazia a conta fixa
     "sair sem conta" **sai**: o mês volta a cair no cartão certo e a fatura
     reabre.
   - Em `editar()`, a guarda de fatura paga **encolhe** para uma regra só: não deixa **tirar
     dinheiro** de uma fatura que já tem pagamento. Aumentar o valor passa a
     poder (a fatura reabre com a diferença). O motivo de manter esse pedaço é
     o anti-objetivo 3: tirar uma compra deixa sobra na origem, que não é
     modelada (decisão 6), e faz o destino pedir dinheiro que já saiu. A
     mensagem manda desfazer o pagamento primeiro.

     **Emenda de 28/12/2026, durante a execução.** Este parágrafo dizia
     "de uma fatura já **coberta**", e esse teste tem buraco: uma compra nova
     reabre a fatura sem devolver o pagamento, então, com a fatura reaberta, dava
     para baixar a compra antiga abaixo do que já tinha sido pago. Reproduzido
     por sonda: compra de R$ 500, paga R$ 500, chega compra de R$ 100, baixar a
     de R$ 500 para R$ 100 era aceito e deixava total R$ 200 com R$ 500 pagos —
     R$ 300 que saíram da conta sem nada dever. O teste correto não é "está
     coberta" e sim **"o pago passaria do devido depois da mudança"**, e só
     conta mudança que **diminui** o devido (senão pagar a mais travaria até a
     descrição). Vale nas duas metades. Quem for simplificar esta guarda:
     voltar para a versão por cobertura reabre o buraco.

     **O alcance desta invariante é o caminho de _corrigir_, não o de
     _apagar_.** `apagarId` e `apagarGrupo` continuam sem guarda nenhuma e
     ainda conseguem encolher o devido abaixo do que já foi pago — isso é
     anterior a esta leva (a mesma sonda reproduz em `86d6881`) e ficou de
     fora de propósito, porque consertar exige decidir o que acontece com o
     pagamento órfão: recusar o apagar, apagar o pagamento junto, ou avisar e
     deixar passar. **É a próxima decisão de desenho**, e com `editar` fechado
     nas duas metades o apagar é o único caminho que resta para criar o
     problema.

5. **O acervo existente não é migrado.** Uma fatura hoje marcada como paga com
   valor insuficiente passa a constar em aberto com o restante. Isso é a
   verdade aparecendo, não uma regressão — mas é mudança visível em dado
   existente, e precisa estar dita no README.

6. **Pagamento a mais não vira troco.** Soma maior que o total também cobre; o
   excedente não é modelado, e é por isso que a decisão 4 segura o movimento que
   criaria excedente.

## Decisão 7: dá para digitar quanto você pagou, no PWA

Hoje **nenhum dos dois lados** deixa registrar um pagamento parcial de
propósito: `pagarFatura`/`pagar_fatura` não recebem valor e sempre pagam o total
calculado; o formulário do PWA só tem o botão "Pagar R$ X"
(`pwa/app.js:1613`); e `/pagar <cartão> <venc> <conta>` não tem argumento de
valor (`app/comandos.py:278`). Quem pagou o mínimo no banco não tem como contar
isso para o app.

O conserto central desta spec **não depende disso** — ele vale por si, porque o
defeito chega pela compra lançada depois do pagamento. Mas o objetivo 2 ficaria
pela metade sem um campo de valor, então o campo entra: **só no PWA.**

- As duas funções centrais (`pagarFatura` e `pagar_fatura`) passam a aceitar um
  valor opcional. Vale para as duas, e não só para a que ganha interface, porque
  o espelho de testes exige que a regra seja a mesma dos dois lados — divergir
  na assinatura é exatamente como as metades se afastaram da primeira vez.
- O formulário do PWA ganha o campo, já preenchido com o restante, e a
  validação que ele pede.
- **O `/pagar` fica como está** e paga o restante. Acrescentar um valor ali não
  seria acrescentar um argumento: hoje o nome da conta é "tudo o que vem depois
  da data", então o jeito de ler o comando inteiro mudaria — e o WhatsApp está
  adiado por decisão anterior.
- Valor acima do restante cobre, e não vira troco (decisão 6). Valor zero ou
  negativo é recusado, como em qualquer lançamento.

## O que fica a critério de quem constrói

- Se `faturaPaga` ganha uma irmã (`restanteDaFatura`) ou se o restante sai de
  uma função só que devolve o par. A segunda evita somar duas vezes.
- Como a interface mostra o restante dentro do padrão visual existente.
- A ordem em que as defesas saem, e se cada uma vira um teste novo de "agora
  reabre" no lugar do teste de "recusa".
