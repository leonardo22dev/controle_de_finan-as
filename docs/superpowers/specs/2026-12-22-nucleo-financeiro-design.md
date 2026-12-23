# Núcleo financeiro — design

Data: 2026-12-22 · Status: **implementado** (369 checagens passando)

## Como chegamos aqui

O parceiro pediu "aprimorar o finance-bot para vender aos clientes" e, depois de
um checklist de ~45 funções, delegou a escolha: *"pode seguir com a implementação
por onde você acha melhor começar, dou total liberdade"*. As decisões abaixo são
**minhas**, não dele — estão aqui para ele poder conferir e corrigir.

Assumi **pessoa física** como público (as categorias do código são todas
pessoais: alimentação, mercado, transporte, moradia, saúde, lazer). Se o alvo
for o caixa de um pequeno negócio, este documento precisa ser refeito.

## Intenção e porquê

Dar ao sistema o **modelo de dados que um controle financeiro brasileiro exige**:
contas, cartão de crédito com fatura, parcelas e contas fixas.

Por que isto antes de login, Postgres e cobrança (que é o que de fato bloqueia a
venda): essas quatro coisas **mudam o formato da tabela `lancamentos`**.
Construir autenticação e assinatura sobre o modelo atual — que só sabe
`gasto|receita` num único balde — obrigaria a refazer a migração com clientes
pagantes já dentro. Modelo primeiro, infraestrutura depois.

## Objetivos

- Toda despesa pertence a uma **conta** (corrente, dinheiro, poupança ou cartão).
- Compra no cartão cai na **fatura certa**, pela regra de fechamento do cartão.
- **Parcelar** distribui o valor pelas faturas seguintes sem perder um centavo.
- **Contas fixas** se lançam sozinhas, sem duplicar quando o app roda duas vezes.
- **Corrigir** um lançamento (hoje só dá pra apagar o último).
- **Orçamento** por categoria, com aviso de estouro.

## Não-objetivos (nesta rodada)

Login, Postgres, cobrança, multi-tenant, Open Finance, OCR de comprovante,
porte para o PWA. O PWA continua funcionando como está até o núcleo estabilizar.

## Anti-objetivos (fracasso mesmo se "funcionar")

- **Perder centavo em parcela.** 100,00 em 3x tem de somar exatamente 100,00.
- **Duplicar lançamento recorrente.** Rodar a materialização duas vezes no mesmo
  dia não pode gerar dois aluguéis.
- **Contar a mesma despesa duas vezes.** Pagar a fatura do cartão não é uma nova
  despesa — as compras já foram contadas.
- **Quebrar o banco que já existe.** O parceiro tem um `finance.db` com dados.

## Restrições

- Dinheiro é `INTEGER` em centavos. Nenhum float toca o banco.
- SQLite por enquanto; o schema tem que ser portável para Postgres depois.
- Migração por `ALTER TABLE` guardado — banco existente não pode ser recriado.
- Testes rodam sem chave de API e sem internet, no harness caseiro do repo
  (`checar(...)`), não em pytest.
- Código, nomes e comentários em português, como o resto do repo.

## Abordagens consideradas

**1. Tabela nova de `faturas`, com lançamento apontando para ela.**
Normalizado e explícito. Descartado: exige criar/fechar fatura como entidade de
ciclo de vida, e toda inserção vira duas escritas. Peso grande para um ganho que
só aparece quando houver juros e rotativo — que não estão no escopo.

**2. Calcular a fatura na hora da consulta, a partir da data da compra.**
Zero colunas novas. Descartado: se o cliente mudar o dia de fechamento do cartão,
**o histórico inteiro se reescreve** — faturas antigas, já pagas, mudariam de mês.

**3. (escolhida) Gravar `fatura_em` no lançamento, calculada na inserção.**
Uma coluna de data. O histórico congela: mudar o fechamento afeta só as compras
futuras, que é o comportamento correto. Consulta de fatura vira um `WHERE`
simples, e migrar para Postgres é trivial.

**Transferência como linha única com `conta_destino_id`** (em vez de duas linhas
espelhadas ligadas por um id de grupo): editar e apagar funcionam como unidade,
sem risco de deixar meia transferência no banco. **Pagamento de fatura é uma
transferência** da conta corrente para o cartão — é o que impede a dupla
contagem, porque as compras já entraram como despesa nas suas categorias.

## O modelo

```
contas          id, usuario_id, nome, tipo(corrente|dinheiro|poupanca|cartao),
                saldo_inicial_centavos, dia_fechamento, dia_vencimento,
                limite_centavos, arquivada

lancamentos     + conta_id            -> de onde saiu / onde entrou
                + conta_destino_id    -> só em transferência
                + fatura_em           -> data de vencimento da fatura (só cartão)
                + parcela_grupo/num/total
                + recorrencia_id
                tipo agora aceita 'transferencia'

recorrencias    id, usuario_id, tipo, valor, categoria, descricao, conta_id,
                dia_do_mes, inicio_em, fim_em, ativa, ultima_competencia

orcamentos      usuario_id + categoria (único), limite_centavos
```

### Regra da fatura

Compra no dia `D`, cartão fecha em `F` e vence em `V`:

- `D < F` → entra na fatura que fecha **neste** mês.
- `D >= F` → entra na fatura que fecha no **mês seguinte** (o dia do fechamento
  já é da próxima fatura — é como os bancos fazem).
- O vencimento é `V` no mês do fechamento se `V > F`; senão, no mês seguinte ao
  fechamento (cartão que fecha dia 28 e vence dia 5 vence no mês que vem).
- Dia que não existe no mês (vencimento 31 em fevereiro) cai no último dia do mês.

### Regra da parcela

`total` em `n` vezes: cada parcela é `total // n`, e o resto é espalhado **um
centavo por parcela, a partir da primeira** — não jogado inteiro na primeira.
R$ 1,00 em 7x vira 15+15+14+14+14+14+14, e não 16+14*6. Assim a soma fecha
exata E duas parcelas nunca diferem em mais de um centavo. (A primeira versão
deste documento dizia só "o resto vai na primeira", que era ambíguo; o teste
do espalhamento forçou a definição correta.) Parcela 1 entra na
fatura da compra; as seguintes, nas faturas dos meses seguintes.

### Regra da recorrência

`materializar(usuario_id, ate)` cria os lançamentos que faltam entre
`ultima_competencia` e `ate`. Guardar a **competência** (`YYYY-MM`) já lançada,
e não a data, é o que torna a operação idempotente: rodar de novo não acha nada
pendente. Dia 31 em mês curto cai no último dia.

### Competência (decisão tomada durante a implementação)

`ocorrido_em` passa a significar **a competência do lançamento** — o mês em que
ele conta —, não necessariamente o dia da digitação. Para uma compra à vista são
a mesma coisa. Para a parcela *i*, é a data da compra somada de *i* meses.

Por quê: se as 12 parcelas de uma geladeira ficassem todas com a data da compra,
"gastos de março" somaria os R$ 3.000 inteiros e o relatório mentiria. A
alternativa — manter a data real e fazer todo relatório usar
`COALESCE(fatura_em, ocorrido_em)` — mudaria todas as consultas existentes para
ganhar uma honestidade que ninguém consulta. A data real da compra continua em
`mensagem_bruta`.

### Saldo

`saldo_inicial + receitas + transferências recebidas - despesas - transferências
enviadas`. Para cartão, o "saldo" é a dívida em aberto: soma das compras cuja
fatura ainda não foi paga.

## O que fica a critério de quem implementa

- Nomes exatos de função e organização dos módulos (`db.py` vai crescer; se
  passar de ~600 linhas, quebrar em `db/` por assunto).
- Textos das respostas no `brain.py`.
- Se o CLI ganha comandos novos ou se tudo passa pelo interpretador.
