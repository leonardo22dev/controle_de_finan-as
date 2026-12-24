# Lançamento rápido no app — design

Data: 2026-12-23 · Tamanho: mudança pequena · Status: **aprovado** em 2026-12-23

## Intenção e porquê

O app só aceita lançamento por frase digitada. O dono gosta disso e quer manter.
Mas o produto é para vender, e **o cliente que não digita não usa** — ele abre o
app, vê um campo de texto esperando uma frase, e desiste.

Então: grade de categorias para quem só quer tocar, campo de texto intacto para
quem prefere escrever. Dois caminhos, mesma gravação.

## O bug que isto conserta

As pílulas de hoje são **exemplos que agem como lançamento real**. Tocar em
"gastei 45 no mercado" registra R$ 45,00 no mercado na hora; tocar em
"geladeira 1200 em 12x no cartão" cria doze parcelas de R$ 100 de verdade
(`app.js`: o ouvinte de `#dicas` preenche o campo **e** chama `enviar()`).

Elas existem para ensinar a sintaxe, mas se comportam como atalho. Um cliente
que tocar achando que é atalho fica com valor inventado no extrato. **Saem.**

## Objetivos

- Dois toques e os dígitos: categoria → valor → lançado.
- O campo de digitar continua exatamente como está, com o mesmo poder
  (parcelas, cartão, data, receita, consulta).
- A grade se reordena pelo que a pessoa mais usa, partindo de uma ordem fixa —
  cliente novo não pode abrir num painel vazio.
- Alvo de toque confortável e uso com uma mão.

## Não-objetivos (nesta rodada)

Receita pela grade (é rara; a digitação dá conta). Parcelamento pela grade.
Escolher data pela grade (é sempre hoje; para outro dia, digita). Atalhos com
valor fixo definidos pelo cliente ("Café R$ 5") — foi considerado e descartado
na conversa, porque mercado nunca custa o mesmo e exigiria cadastro antes de
existir.

## Anti-objetivos (fracasso mesmo "funcionando")

- **Registrar valor que a pessoa não quis.** É o bug atual. Nenhum toque único
  pode gravar lançamento: a grade sempre pede o valor antes de gravar.
- **Gravar na conta errada em silêncio.** Quem tem cartão cadastrado e toca em
  Mercado não pode acabar com um lançamento solto, fora de toda conta, sem
  perceber.
- **Piorar a digitação.** Se o campo de texto ficar menor, mais escondido ou
  mais longe do polegar, a mudança é um retrocesso para o dono.
- **Quebrar a memória de posição.** Se a grade se reordenar embaixo do dedo, o
  cliente que aprendeu "Mercado é o primeiro" erra o toque.

## Restrições

- JS puro, sem dependência nova, no estilo do resto do `pwa/`.
- Valor em centavo inteiro; nenhum float.
- Offline, tema claro e escuro pelos tokens que já existem, 320px de largura.
- Testável em node — `tests/test_pwa_fluxo.js` carrega o `app.js` de verdade.

## Abordagens consideradas

**1. Grade só preenche o campo de texto.** Toca em Mercado, o campo fica com
`mercado ` e o cursor no fim. ~30 linhas, zero interface nova. **Descartada:**
devolve o cliente exatamente ao teclado de texto, que é o problema que estamos
resolvendo.

**2. Grade + campo grande com o teclado do sistema.** Metade do código, teclado
nativo que o cliente já conhece. **Descartada:** o teclado do sistema cobre
metade da tela e cada aparelho mostra um diferente, justo na tela onde a
sensação de app importa.

**3. (escolhida) Grade + teclado próprio na mesma folha.** Alvos grandes, valor
em letra grande, nada do sistema por cima. É o que banco faz. Custa ~150 linhas
e testes próprios. **O parceiro delegou a escolha; esta é a minha.**

## Como fica

A folha do **+** ganha dois passos. Mesma folha, conteúdo trocado.

```
PASSO 1 — grade                      PASSO 2 — valor
┌─────────────────────────────┐      ┌─────────────────────────────┐
│            ───              │      │            ───              │
│                             │      │  ‹ voltar      🛒 Mercado   │
│  🛒        🍽️        🚗      │      │                             │
│ Mercado  Aliment.  Transp.  │      │  [ Nubank ] [ Visa ]        │
│                             │      │                             │
│  🏠        💊        🎬      │      │        R$ 45,90             │
│ Moradia   Saúde    Lazer    │      │                             │
│                             │      │    1       2       3        │
│  🛍️        📺        ✂️      │      │    4       5       6        │
│ Compras  Assinat.  Serviços │      │    7       8       9        │
│                             │      │    C       0       ⌫        │
│  📚        📦               │      │                             │
│ Educação  Outros            │      │    [    Lançar    ]         │
│                             │      │                             │
│ ┌───────────────────────┐ ➤ │      └─────────────────────────────┘
│ │ ou escreva: gastei... │   │
│ └───────────────────────┘   │
│  qual meu saldo?  fatura    │
└─────────────────────────────┘
```

### Decisões, com o motivo

**Valor digitado da direita para a esquerda, em centavos.** Teclar `4 5 9 0`
mostra `R$ 45,90`. Não existe tecla de vírgula. É como maquininha de cartão —
e elimina a dúvida de onde vai a vírgula, que é o erro mais comum em campo de
dinheiro. `C` zera, `⌫` apaga o último dígito.

**Lançar fica desabilitado enquanto o valor for zero.** Fecha o anti-objetivo de
gravar valor que ninguém quis.

**As 11 categorias aparecem, nenhuma escondida atrás de "mais".** Grade de 3
colunas, 4 linhas. Esconder categoria empurra a pessoa para "Outros", e
"Outros" grande é um relatório inútil.

**A ordem é calculada quando a folha abre, e nunca enquanto está aberta.**
Critério: mais usadas nos últimos 90 dias primeiro; empate e histórico vazio
caem na ordem fixa (mercado, alimentação, transporte, moradia, saúde, lazer,
compras, assinaturas, educação, serviços, outros). Assim a grade se adapta ao
longo das semanas sem se mexer embaixo do dedo na mesma sessão — é o meio-termo
entre "se personaliza" e "memória de posição".

**A fileira de contas só aparece se houver conta cadastrada**, e já vem na
última conta usada (guardada no aparelho). Sem conta cadastrada, some — e a
maioria dos clientes começa sem nenhuma. Isso fecha o anti-objetivo da conta
errada: quem tem cartão escolhe de onde saiu, quem não tem nem vê o controle.
**Esta é a decisão que mais cresceu o escopo; sem ela o caminho rápido grava
sempre fora de conta e o saldo do cartão nunca se mexe.**

**A descrição vira o nome da categoria em minúsculas** ("mercado"). O extrato
precisa de alguma palavra, e inventar texto seria pior.

**As pílulas de consulta ficam** ("qual meu saldo?", "minha fatura"), menores e
separadas do campo, abaixo dele. Elas não gravam nada, então são seguras — e
são o único lugar onde o cliente descobre que dá para perguntar.

**O campo de texto continua no mesmo lugar**, embaixo, ao alcance do polegar,
com o mesmo tamanho. A grade entra acima dele.

### Por onde o código passa

| Arquivo | O quê |
|---|---|
| `pwa/index.html` | grade, passo do valor, fileira de contas; saem as pílulas-exemplo |
| `pwa/app.js` | troca de passo, teclado, ordem das categorias, conta lembrada |
| `pwa/styles.css` | grade, teclas, visor do valor |
| `pwa/dados.js` | consulta de categorias mais usadas no período |
| `tests/test_pwa_fluxo.js` | lançar pela grade grava igual ao digitado |
| `tests/test_pwa_shell.js` | ids e classes novas amarradas |

## O que fica a critério de quem implementa

Ícone exato de cada categoria, animação da troca de passo, quebra da grade em
telas largas, e se o visor do valor usa `aria-live` ou um rótulo descritivo.
