# Fechar os buracos de dados do app — desenho

**Data:** 27 de dezembro de 2026
**Estado:** proposto, aguardando aprovação
**Leva anterior:** [sistema visual](2026-12-24-sistema-visual-design.md)

## Por que isto existe

O projeto tem duas metades que calculam as mesmas regras: o bot do WhatsApp
(Python, `app/`) e o app do celular (PWA, `pwa/`). Três coisas existem no bot e
não no app, e o README as lista como dívida conhecida:

| | bot | app |
|---|---|---|
| Contas fixas (aluguel todo dia 5) | sim | **não** |
| Corrigir um lançamento | sim (`/corrigir`) | **não** (só apagar) |
| Transferência entre contas | sim | **a regra existe, falta o caminho** |

A consequência não é só "falta função". É que **o app não sabe o que a pessoa
já deve.** Quem paga aluguel pelo app vê o saldo do mês inteiro como se
estivesse livre, até o dia em que lança o aluguel à mão — se lembrar. Um app de
finanças que ignora o compromisso mais previsível que a pessoa tem está dando
uma informação errada com cara de certeza, e é assim que ela para de confiar
nele.

Isto também é a fundação de um trabalho adiado: um conselheiro de compra
("posso comprar isso agora?"), que só pode existir depois que o app conhece
todos os compromissos.

## O que já existe (confira antes de escrever qualquer coisa)

Três descobertas que mudam o tamanho do trabalho. Todas verificadas no código,
não inferidas:

1. **`transferir()` já existe no app**, em `pwa/dados.js:256`, exportada na API
   pública (`pwa/dados.js:531`) e já usada internamente por `pagarFatura`
   (`pwa/dados.js:425`). A interface já sabe desenhar uma transferência: o
   `itemLancamento()` em `pwa/app.js:304-308` trata `l.tipo ===
   'transferencia'` e usa o ícone `transferencia`. **Falta só o caminho para a
   pessoa criar uma.** Não reescreva a regra.
   A linha do README que diz "app: só o pagamento de fatura" (`README.md:409`)
   **está correta e não deve ser trocada por "sim" antes da interface existir**:
   aquela tabela descreve o que a *pessoa* consegue fazer em cada metade, não o
   que o código tem. Trocar antes faria o README prometer o que o app não faz.
   Vira "sim" no mesmo commit que entrega o caminho.

2. **`editar()` não existe no app, em lugar nenhum.** A versão provada está em
   `app/lancamentos.py:225`. O miolo dela não é mexer nos campos — é o
   **recálculo da fatura**: mudar a data ou a conta de um lançamento muda a que
   fatura ele pertence, e sem recalcular ele fica preso numa fatura à qual não
   pertence mais.

3. **Recorrências não existem no app, nem no esquema guardado.** O `vazio()` em
   `pwa/dados.js:50` devolve `{ versao, lancamentos, contas, orcamentos }` — não
   há `recorrencias`. Entrar com isso exige migração de esquema, e o app já tem
   o padrão pronto: a função `migrar()` logo abaixo, que levou o acervo de v1
   para v2 sem ninguém perder histórico.

As regras de calendário que a materialização precisa **já estão nos dois
lados**: `somarMeses` e `diaValido` em `pwa/regras.js:25-37`, espelhando
`somar_meses` e `dia_valido` em `app/regras.py:7-12`.

## Objetivos

- O app conhece as contas fixas da pessoa e as transforma em lançamentos reais
  quando vencem, sem ela precisar lembrar.
- A pessoa corrige um lançamento errado em vez de apagar e relançar.
- A pessoa registra uma transferência entre as próprias contas.
- Quem já usa o app não perde nada ao atualizar.

## Não-objetivos

- **Sincronizar bot e app.** Continuam dois acervos separados. Isso exige
  servidor e é outra leva.
- **Fixas de receita, de qualquer tipo.** Nesta leva a fixa é sempre gasto,
  igual ao bot (`app/comandos.py:267` fixa `"gasto"` e valida contra
  `CATEGORIAS_GASTO`). Motivo: o lado JS não tem lista de categorias de receita —
  `pwa/parser.js:4` só define `CATEGORIAS_GASTO`, e os rótulos de receita vivem
  soltos em `ROTULOS` — então incluir receita exigiria criar e espelhar uma lista
  nova nos dois lados, que é escopo de outra leva. Salário fixo fica de fora, e
  isto está dito porque a versão anterior deste documento dava a entender o
  contrário.
- Previsão de fluxo de caixa futuro. A materialização só cria o que **já**
  venceu, igual ao bot.

## Anti-objetivos (o que faria isto falhar mesmo funcionando)

- **Lançar o aluguel em dobro.** É o pior defeito possível aqui: destrói a
  confiança no número e a pessoa não tem como saber qual dos dois apagar. A
  defesa é arquitetural, não um `if`: ver "Idempotência" abaixo.
- **Perder o histórico de quem já usa** numa migração de esquema malfeita.
- **Uma segunda regra de fatura.** Se `editar` recalcular fatura por conta
  própria em vez de chamar `Regras.vencimentoDaFatura`, as duas metades do
  projeto divergem em silêncio — exatamente o que a bateria espelhada existe
  para impedir.

## Restrições

- **Sem dependência, sem CDN, sem build.** O PWA é browser puro: cada arquivo
  publica em `window.X`. Ver `pwa/regras.js:87`.
- **Dinheiro é sempre centavos inteiros.** Nunca float.
- **A bateria é espelhada.** Todo caso de fatura ou parcela em
  `tests/test_pwa.js` é cópia do caso equivalente em `tests/test_financas.py`.
  Mexeu num lado, mexa no outro, e rode os dois.
- **Offline-first.** Tudo roda no aparelho, sem rede.
- O service worker (`pwa/sw.js`) precisa subir a versão do cache. Está em
  `gastos-v10`.

## Abordagens consideradas

**Quando as contas fixas viram lançamento de verdade?**

- **A — materializar na abertura do app.** É o que o bot faz (a cada mensagem),
  e o docstring de `materializar_recorrencias` diz textualmente que é barato e
  seguro chamar assim. O saldo está certo no instante em que a pessoa abre.
- **B — materializar só quando ela abre a tela de fixas.** Mais preguiçoso, mas
  o saldo fica errado até ela entrar lá — que é justamente o problema que
  estamos resolvendo.
- **C — não materializar: mostrar fixas como previsão, nunca como lançamento.**
  Mais simples e sem risco de duplicar, mas aí o saldo nunca bate com a
  realidade e o conselheiro de compra, quando existir, mentiria por construção.

**Escolhida: A.** Copia o comportamento já provado do bot e é a única que deixa
o saldo correto sem a pessoa fazer nada. Decisão minha, não do parceiro.

## Como funciona

### Idempotência: por competência, não por data

Cada recorrência guarda a **última competência materializada** no formato
`AAAA-MM` — não a última data. A próxima execução começa no mês *seguinte* a
essa competência. Por isso rodar duas vezes no mesmo dia não acha nada
pendente, e o aluguel não entra em dobro. A mesma escolha está em
`app/lancamentos.py:165-222`; copie o raciocínio, não só o código.

Regras de parada, as mesmas do bot: não lança adiantado (se o dia do mês ainda
não chegou, para), respeita `fimEm` quando existe, e nunca lança antes de
`inicioEm`. Dia 31 em fevereiro cai no último dia do mês, via `diaValido`.

### Corrigir

Porta `editar()` com a mesma assinatura em espírito: cada campo é opcional e
`null`/ausente significa "não mexe neste campo". Quando a **data** ou a
**conta** mudam, recalcula `faturaEm` chamando `Regras.vencimentoDaFatura` —
e zera para `null` quando a conta final não é cartão.

**Atenção, o gesto já está ocupado.** `pwa/app.js:1320-1324` registra um ouvinte
de clique em `main` que pega `.lanc` em **qualquer tela** e chama
`apagarPorId()`, que confirma e apaga (`pwa/app.js:952-969`). A resposta visual
também existe (`.lanc:active`, `pwa/styles.css:390-391`). Hoje **tocar numa
linha apaga o lançamento**, e esse é o único caminho de exclusão individual que
o app tem — inclusive a regra de que uma parcela não se apaga sozinha
(`pwa/app.js:957-963`).

Logo, pôr a edição no toque não acrescenta comportamento: **substitui o único
jeito de apagar.** A superfície de edição e o novo caminho de exclusão estão
decididos em "Decisões fechadas depois da revisão", abaixo.

### Transferência

Só interface. A folha de lançamento ganha o caminho; a regra é a `transferir()`
que já está lá.

### Fixas e o bot: a duplicação que fica

Os dois acervos não conversam. Quem cadastrar o aluguel no bot **e** no app vai
ter dois aluguéis, em dois lugares, e nenhum dos dois sabe do outro. Isso não é
defeito novo — é a dívida "As duas metades" que o README já declara — mas as
fixas a tornam mais visível, porque passam a aparecer sozinhas. **Decisão: não
resolver agora**, porque resolver é dar servidor ao app, que é a leva seguinte.
O README deve dizer isto com todas as letras, na tabela das duas metades.

## Decisões fechadas depois da revisão

Um programador externo leu este documento, conferiu as afirmações dele no código
e levantou nove pontos. Dois foram para o dono do produto, que decidiu os dois.
Os outros estão decididos por mim, e cada um diz o que custa se estiver errado.

### As duas que o dono do produto decidiu

**A. O toque abre a edição, e o Apagar fica dentro da folha.** Decisão dele, em
27/12/2026. O ouvinte de `pwa/app.js:1320-1324` deixa de apagar e passa a abrir
a folha de edição; o botão Apagar nasce no rodapé dessa folha, e **é ele que
carrega a regra do parcelamento** que hoje mora em `apagarPorId`
(`pwa/app.js:952-969`) — a confirmação de "apagar o parcelamento inteiro" vai
junto, não some. Efeito colateral desejado: apagar deixa de ser acidente de
toque errado na lista.

**B. Ao cadastrar uma fixa, o app pergunta se a competência corrente já foi
lançada.** Decisão dele, em 27/12/2026. Cadastrar "aluguel dia 5" no dia 27
abre a pergunta "você já lançou o aluguel de dezembro?". *Sim* grava
`ultimaCompetencia` como a competência corrente, e a fixa passa a valer do mês
seguinte. *Não* materializa a competência corrente na hora. Isto é um desvio
deliberado do bot, que sempre lança o retroativo
(`app/comandos.py:259-262`), e existe porque o app não tem como saber se a
pessoa já lançou o aluguel à mão — e chutar errado aqui produz exatamente o
aluguel em dobro, que é o anti-objetivo desta leva. A pergunta não aparece
quando não há nada retroativo a criar.

**1. Transferências e pagamentos de fatura NÃO são editáveis nesta leva.**
Este é o ponto mais importante do documento. `faturaPaga()`
(`pwa/dados.js:385-389`) decide que uma fatura está quitada procurando uma
transferência com `contaDestinoId` = cartão **e o mesmo `faturaEm`**. A regra de
recálculo descrita acima — "zera `faturaEm` quando a conta final não é cartão" —
aplicada a um pagamento de fatura **zeraria o `faturaEm` dele**, porque a
`contaId` de um pagamento é a conta de *origem*, que não é cartão. A fatura
voltaria a aparecer em `faturasEmAberto` como não paga, sem aviso nenhum.
Mudar o valor também o descolaria de `totalFatura`. Além disso, `editar()` não
tem parâmetro para `contaDestinoId`, então metade de uma transferência seria
ineditável de qualquer forma. Decisão: a folha de edição recusa lançamentos com
`tipo === 'transferencia'`, e isso é coberto por teste.
*Custo se errado:* quem erra o valor de um pagamento de fatura ainda precisa
apagar e refazer.
*Nota para o repositório:* o `/corrigir` do bot tem o mesmo defeito latente, e lá
só não aparece porque é preciso digitar o id do lançamento. Fica registrado como
dívida conhecida, não consertado nesta leva.

**2. Parcelas: só descrição e categoria são editáveis.** Valor, data e conta
ficam travados numa linha com `parcelaGrupo`. Motivo: `editar()` no Python edita
uma linha só (`app/lancamentos.py:250-281`), mas o app já decidiu o oposto para
apagar — "ou vai o parcelamento inteiro, ou nada" (`pwa/app.js:957`). Editar uma
parcela isolada deixaria a soma do grupo diferente do total comprado; propagar ao
grupo exigiria redividir com `dividirParcelas` e recalcular cada `faturaEm`, que
é uma leva inteira. Travar os três campos que mexem na matemática mantém a mesma
promessa que o apagar já faz.
*Custo se errado:* quem digitou o valor errado num parcelamento apaga o grupo e
refaz.

**3. O lançamento materializado guarda `recorrenciaId`.** O bot guarda
(`app/db.py:80`, com teste em `tests/test_financas.py:634`) e o app não tem o
campo — `registrar()` em `pwa/dados.js:201` não aceita e `migrar()` não cria.
Entra agora, na mesma migração. Motivo decisivo: `categoriasMaisUsadas()`
(`pwa/dados.js:442`) ordena a grade de toque por **frequência**
(`pwa/app.js:744`); sem distinguir o que foi lançado automaticamente, aluguel e
assinaturas empurrariam para baixo justamente as categorias que a pessoa digita
todo dia. Acrescentar depois seria outra migração de esquema.
*Custo se errado:* um campo a mais no acervo de quem não usa fixas.

**4. Limpar um campo é "chave presente com `null`"; não mexer é "chave
ausente".** A convenção do Python ("`null` = não mexe", `app/lancamentos.py:259`)
torna impossível *remover* a conta de um lançamento — mas no app `contaId: null`
é estado normal e legítimo, e a folha de edição vai ter a opção "sem conta".
Em JavaScript dá para distinguir as duas coisas sem sentinela: `'contaId' in
campos` decide. Esta é uma divergência deliberada do lado Python, e é a única
deste documento.
*Custo se errado:* um programador acostumado ao lado Python passa `undefined`
esperando limpar, e o campo não muda. Mitigado por teste dos dois casos.

**5. Ciclo de vida da fixa: criar, pausar e remover. Editar fica de fora.** O bot
só tem pausar (`app/db.py:479`), e editar uma fixa levanta a pergunta de o que
acontece com as competências já materializadas. **Remover não apaga os
lançamentos já criados** — eles aconteceram de verdade; some só a regra que
criaria os próximos.
*Custo se errado:* quem muda de aluguel pausa o antigo e cria o novo, em vez de
editar.

## O que fica a critério de quem implementa

- O desenho da tela de fixas e da folha de edição, dentro do sistema visual que
  já existe (tokens em `pwa/styles.css`, ícones em `pwa/icones.js`).
- Onde exatamente mora a entrada de transferência, desde que o alvo de toque
  respeite o piso de 44px.
- Se a tela de fixas mostra a próxima data de vencimento calculada (útil, mas
  não pedido).
- Os nomes das funções novas em `pwa/dados.js`, seguindo o estilo em português
  do arquivo.
