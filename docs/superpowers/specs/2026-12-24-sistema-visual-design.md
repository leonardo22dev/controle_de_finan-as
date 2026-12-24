# Sistema visual do app — design

Data: 2026-12-24 · Tamanho: projeto · Status: **aprovado** em 2026-12-24
(revisado por uma checagem de construtor; as decisões que ela levantou estão
marcadas abaixo como **chamada minha** ou como resposta do parceiro)

## Intenção e porquê

O app funciona e parece feito em casa. O parceiro vai vendê-lo, e quem avalia um
app de dinheiro decide em três segundos se confia nele. Hoje três coisas
entregam que é amador, e nenhuma é estrutural:

1. **Emoji como ícone.** Os 11 tiles da grade e cada item de lançamento usam
   emoji (`🛒 🍽️ 🚗`). Eles mudam de desenho em cada sistema operacional, têm
   pesos e estilos incompatíveis entre si, e nenhum produto financeiro sério
   usa emoji como ícone primário.
2. **Tudo é a mesma caixa cinza.** Tile, tecla e chip usam a mesma borda de 1px
   sobre `--plano`. Sem hierarquia, a tela lê como formulário.
3. **Vinte tamanhos de fonte distintos**, sem escala: cada tela escolheu o seu.
   Mais duas animações no arquivo inteiro — trocar de passo é um corte seco.

Então o trabalho não é "mexer no lançamento": é dar ao app um **sistema** —
paleta, tipo, espaçamento, ícones, movimento — e aplicá-lo tela a tela.

## A direção escolhida

Mostrei três direções em maquete
([canvas](https://claude.ai/artifact/57ghwrdjgbvzCB8Zd3cqtn)). O parceiro
escolheu a **B — Confiança**: contraste alto, painel escuro para o valor, azul
como acento, tipos maiores e mais pesados (Plus Jakarta Sans), profundidade
suave. É a mais memorável das três e a que melhor se defende numa loja de
aplicativos.

E escolheu o **caminho em fatias**: tokens primeiro, depois a folha de
lançamento, depois Início e Transações. Cada fatia é publicável.

## Objetivos

- Nenhum emoji na interface do app.
- Uma escala tipográfica, uma de espaçamento, uma de raio — todas em tokens.
- A folha de lançamento na linguagem B, e em seguida Início e Transações, para
  o app não ficar com duas caras.
- O que já é acessível continua: alvo ≥44px, texto 4,5:1, estado nunca só por
  cor.

## Não-objetivos

Mudar o que o app *faz*. Nenhum fluxo novo, nenhuma tela nova, nenhuma função a
mais. Também não entra: tema escolhido à mão (o app segue o do sistema),
animação de celebração, ilustração, e o visual do bot — no WhatsApp e no CLI o
emoji **é** o ícone certo, porque é texto.

## Anti-objetivos (fracasso mesmo "funcionando")

- **Repintar categoria.** Quem aprendeu "mercado é laranja" não pode abrir o app
  e achar outra cor. O README já proíbe isso por princípio.
- **Invalidar a paleta validada.** O README afirma PASS em faixa de
  luminosidade, piso de croma e separação sob daltonismo (ΔE 9,1 claro / 8,4
  escuro) contra branco e `#1e1e1e`. Mudar a superfície onde o gráfico vive
  tornaria essas afirmações falsas.
- **Azul que significa duas coisas.** Se o acento de ação e a cor da primeira
  categoria forem o mesmo azul, "azul" para de querer dizer "dá pra tocar".
- **Perder contraste ganhando bonito.** Cinza-claro sobre branco é o jeito mais
  comum de um app parecer elegante e ficar ilegível no sol.
- **Quebrar o que foi consertado.** Piso de 44px, foco que acompanha a troca de
  passo, chip que não depende só de cor, visor sem `aria-label` competindo.

## Restrições

- JS e CSS puros, sem dependência nem CDN de biblioteca. O app funciona offline.
- **Fontes hospedadas no próprio app — chamada minha.** O `sw.js` só guarda em
  cache respostas da mesma origem, então um `<link>` para o Google Fonts
  significa que **toda abertura offline depois da primeira** cai na fonte do
  sistema, com métricas diferentes nos tamanhos novos. Num app que se define
  por funcionar offline, uma fonte que só funciona online não faz parte do
  design. Entram ~100KB de `woff2` (400/600/700/800, subconjunto latino) em
  `pwa/`, na lista do service worker, com a cadeia do sistema como reserva.
- Tokens nos dois temas: todo token novo precisa de valor no claro **e** no
  escuro.
- `pwa/sw.js` sobe de versão a cada leva, senão o cache-first serve o antigo.
- **O cromo do app instalado acompanha — chamada minha.** `theme-color` no
  `index.html`, `theme_color` e `background_color` no `manifest.json`, e os três
  PNG de ícone, que o `pwa/gerar_icones.py` desenha hoje em teal. Sem isso o
  ícone na tela inicial e a tela de abertura continuam teal enquanto o app é
  azul — justo nas duas superfícies que alguém vê antes de abrir. **Desenhar uma
  marca de verdade é outra conversa**, não este projeto: aqui só muda a cor.
- Testes rodam em node, sem navegador.

## Abordagens consideradas

**1. Só a folha de lançamento.** Azul dentro da folha, teal no resto.
**Descartada:** o app passa a ter duas cores de marca, e o `+` azul abre uma
folha azul dentro de um app teal. Fica pior do que está.

**2. (escolhida) Tokens primeiro, telas em fatias.** Paleta, tipo, espaçamento e
ícones nos tokens; depois lançamento; depois Início e Transações. Coerente ao
fim, corrigível no meio.

**3. Tudo numa entrega só.** Menos idas e vindas, mas o parceiro só vê o
resultado no fim, e um erro de gosto custa a leva inteira.

## O sistema

### O alcance do painel escuro — **decidido pelo parceiro**

O painel escuro aparece **só no teclado do lançamento**. A tela de Início segue
com cartões claros.

Foram consideradas duas alternativas mais ousadas: estender o painel também ao
"Saldo do mês" (os dois números-herói com o mesmo tratamento), e estendê-lo a
todo número grande, fatura e dívida de cartão incluídas. A terceira foi
descartada por um motivo concreto: o gráfico de categorias **tem** de ficar em
fundo branco, porque é contra o branco que a paleta foi validada — num mar de
cartões escuros ele viraria a única ilha clara. O parceiro escolheu a primeira:
o escuro é o sinal de "você está digitando um valor", e aparece uma vez.

Consequência para a fatia 3: Início muda só em cor, tipo, ícones e
espaçamento. Nenhuma reestruturação.

### Cor

A superfície onde o gráfico vive **não muda**: `--superficie` continua
`#ffffff` no claro e `#1e1e1e` no escuro. É o que preserva a validação da
paleta categórica — e os slots `--s1`..`--s8` ficam exatamente como estão.

O que muda é o **cromo**: fundo, acento e profundidade.

| token | hoje | passa a ser | por quê |
|---|---|---|---|
| `--plano` | `#f2f4f7` | `#e8edf3` | fundo mais frio e um grau mais escuro, para o card branco se destacar sem sombra pesada |
| `--marca` | `#0f766e` (teal) | `#1e40af` | o acento de ação |
| `--marca-forte` | — | `#1e3a8a` | estados pressionados e sombra do botão |
| `--escuro` | — | `#0b1220` | o painel do valor |
| `--escuro-tinta` | — | `#f1f5f9` | texto sobre o painel |
| `--escuro-fraca` | — | `#94a3b8` | rótulo sobre o painel |

**Por que `#1e40af` e não o `#2563eb` da maquete:** `--s1` é `#2a78d6`, a cor
fixa da primeira categoria do gráfico. `#2563eb` é praticamente o mesmo tom — na
tela de Início o segmento azul do gráfico e o botão `+` ficariam idênticos.
`#1e40af` é visivelmente mais escuro, então "azul de ação" e "azul de categoria"
se separam por luminosidade, que é o que sobrevive ao daltonismo. **A
alternativa seria rodar `--s1` para outro matiz, e isso repinta uma categoria —
anti-objetivo declarado.** No escuro o acento clareia para `#60a5fa`, pelo mesmo
motivo de contraste que o teal já clareava.

**Correção de uma tabela minha:** a primeira versão deste documento dava
`#1d4ed8` para `--marca-forte`, que é mais **claro** que `#1e40af` — um toque
que clareia em vez de escurecer. Foi resíduo do par `a:hover` da maquete, escrito
quando o acento ainda era `#2563eb`. O pressionado escurece.

No tema escuro cada token do cromo precisa do seu próprio valor: `--marca`
`#60a5fa`, `--marca-forte` `#93c5fd` (no escuro o pressionado clareia, porque
o fundo é escuro), e `--marca-tinta` deixa de ser `#052e2b` — uma tinta teal que
ficaria errada sobre azul.

`--receita`, `--despesa` e `--aviso` ficam: são semânticas e já passam
contraste.

**A rampa de tinta esfria, e `--tinta-fraca` é consertada — chamada minha.**
Os cinzas de hoje são quentes (`#0b0b0b / #52514e / #898781`); tudo o mais
passa a ser frio. Tinta quente sobre fundo frio é exatamente o desalinho que
este documento abre reclamando.

E há um defeito a corrigir junto: **`--tinta-fraca` dá 3,6:1 sobre branco** —
abaixo dos 4,5:1 que os objetivos deste documento afirmam manter. Ela pinta
quase todo texto pequeno do app (`.card-titulo`, `.lanc-cat`, `.cat-qtd`,
`.cat-pct`, `.dia-rotulo`, `.orc-nota`, `.vazio`). Então o objetivo não é
verdade hoje, e a tabela acima não o consertava.

| token | hoje | passa a ser | contraste sobre a superfície |
|---|---|---|---|
| `--tinta` | `#0b0b0b` | `#0f172a` | 16,8:1 claro |
| `--tinta-2` | `#52514e` | `#475569` | 7,5:1 claro |
| `--tinta-fraca` | `#898781` | `#5b6b7f` | 4,6:1 claro (era 3,6:1) |

No escuro a rampa clareia na mesma proporção, e quem implementa confere os três
contra `#1e1e1e` antes de fechar a fatia.

### Tipo

Plus Jakarta Sans (400/600/700/800) por `<link>`, com
`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif` de reserva.

Os vinte tamanhos viram **nove**, em tokens:

```
--t-micro  11px   rótulos em caixa alta
--t-xs     12px   legenda, nota
--t-sm     13px   texto secundário
--t-md     15px   corpo
--t-lg     17px   botão, item
--t-xl     20px   título de cartão
--t-2xl    26px   saldo do mês
--t-3xl    34px   —
--t-4xl    44px   o valor no teclado
```

Quem implementa troca cada `font-size` existente pelo token mais próximo. Onde
dois tamanhos vizinhos caem no mesmo token, é porque não precisavam ser dois.

### Espaçamento e forma

```
--e1 4px  --e2 8px  --e3 12px  --e4 16px  --e5 20px  --e6 24px  --e7 32px
--raio-sm 8px  --raio 14px  --raio-lg 20px  --raio-pill 999px
```

Sombra em três níveis (`--sombra-1` cartão, `--sombra-2` folha, `--sombra-acao`
o brilho azul sob o botão principal), em vez da única de hoje. **Os três
precisam de valor próprio no tema escuro**, porque hoje `--sombra` é `none` lá e
`--plano` (`#121212`) e `--superficie` (`#1e1e1e`) quase não se distinguem: um
cartão sem borda e sem sombra simplesmente sumiria.

**A borda fica onde é estrutura, e sai só do que se toca — chamada minha.** A
maquete da direção B é inteira sem borda, mas a reclamação deste documento era
"tudo é a mesma caixa cinza de 1px", não "borda é ruim". Então:

- **Sai** de tile, tecla, chip e campo — superfícies tocáveis, que passam a ser
  carregadas pelo preenchimento.
- **Fica** nos divisores de linha e no contorno de cartão (`.lanc`,
  `.linha-cat`, `.conta-linha`, `.fatura-linha`, `.orc-linha`, `.form-conta`,
  `.card`, `#menu`) — ali a linha é o que separa um registro do seguinte.

### Ícones

Um mapa em `pwa/icones.js` publicando `window.Icones`: chave de categoria →
corpo do `<svg>` (só os `<path>`/`<circle>`), todos em caixa 24 e traço 1,9.
`Icones.svg(nome, tamanho)` devolve a marcação pronta, com
`aria-hidden="true"`.

**O ícone nunca carrega a cor da categoria — chamada minha.** Ele herda
`currentColor` do texto ao redor. A maquete pintava todos os ícones da grade com
o acento, mas o acento mudou justamente por colidir com `--s1`; e pintar cada
ícone com a cor do seu slot poria um ícone `#2a78d6` ao lado de um botão
`#1e40af`, reabrindo o "azul que significa duas coisas". A cor de categoria já
vive no gráfico, que é onde ela informa alguma coisa. Por isso `Icones.svg()`
não recebe cor.

**Vinte e quatro ícones, não treze — chamada minha.** O objetivo diz "nenhum
emoji na interface", e treze não cobrem o que o app desenha:

| grupo | ícones |
|---|---|
| categorias de gasto (11) | mercado, alimentação, transporte, moradia, saúde, lazer, compras, assinaturas, educação, serviços, outros |
| categorias de receita (4) | salário, freelance, vendas, rendimentos |
| tipos de conta (4) | corrente, cartão, dinheiro, transferência |
| cromo (5) | enviar, voltar, menu, instalar, apagar |

As de receita são obrigatórias porque `itemLancamento()` usa o mesmo mapa para
**todo** lançamento: sem elas, uma linha de receita fica com buraco no lugar do
ícone.
`Parser.ICONES` deixa de ser usado pela interface — mas **fica no arquivo**,
porque o `parser.js` é compartilhado conceitualmente com o bot e remover
exportação é mudança de contrato sem necessidade.

Para a tela de Contas e o menu ainda faltariam os emoji do cabeçalho e da
navegação, que não cabem em nenhuma das quatro fatias — daí a fatia 5, abaixo.

Por que mapa em JS e não sprite nem biblioteca: o app monta HTML por template
string, então o mapa cai no mesmo lugar que o resto; sprite exigiria um arquivo
a mais no service worker e uma indireção por id; biblioteca quebra o offline e
a regra de zero dependência.

### As respostas dentro do app — **chamada minha**

O não-objetivo isenta o bot "no WhatsApp e no CLI, porque é texto". Mas o
`app.js` escreve as mesmas frases com emoji **dentro do app**, na folha: a
confirmação do lançamento começa com o emoji da categoria, e `verSaldo`,
`verFaturas` e `verOrcamento` emitem `💳`, `💵`, `🏦`.

Decidi que essas saem. Motivo concreto: a confirmação aparece a dois centímetros
da grade que acabou de mostrar a **mesma** categoria com ícone de traço — um
carrinho desenhado em cima e um emoji de carrinho embaixo, na mesma folha.

Como, sem enfiar SVG no meio de uma frase (que nunca alinha direito na linha de
base): a confirmação é remontada como **selo de ícone + texto**, o mesmo arranjo
do cabeçalho do passo do valor. As três frases de ajuda que dizem
"Toque em ⋯ → Nova conta" passam a dizer "no menu", porque o `⋯` vira ícone e a
referência literal deixa de fazer sentido.

### Movimento

Transição de 160ms em estados tocáveis e de 220ms na troca de passo da folha,
tudo encerrado em `@media (prefers-reduced-motion: reduce)`. Nada entra na tela
invisível esperando animação.

## A ordem das fatias

1. **Tokens e ícones** — `styles.css`, `icones.js`, as fontes, o manifesto.
   **Esta fatia reescreve todo `font-size` do arquivo para token — chamada
   minha.** A alternativa seria trocar os tamanhos tela a tela, o que deixaria
   Início com a escala velha durante duas fatias e obrigaria a tocar cada regra
   duas vezes. Consequência a saber de antemão: ao fim desta fatia o app já está
   azul, com tipo e ícones novos em tudo que usa token, mas com o traçado antigo
   — um app meio-B. É publicável, e é o que você vai revisar.
2. **Folha de lançamento** — grade, teclado, painel escuro do valor, chips.
   **Inclui a segunda folha** (`#folha-form`: contas, orçamentos, pagar fatura)
   — **chamada minha**. Não por ambição: `.btn-principal` é o mesmo botão do
   "Lançar" e do "Salvar", então mexer num reestiliza metade do outro de
   qualquer jeito. Deixar para depois entregaria a folha de contas com meia
   cara — e é justamente a folha que você mostra ao configurar um cartão.
3. **Início** — saldo, contas, faturas, orçamento, composição.
4. **Transações** — itens, marcas de parcela e conta, cabeçalho de dia.
5. **Cromo** — cabeçalho, menu (⋯), navegação, botão de instalar, setas de mês.
   **Fatia nova — chamada minha.** É onde moram os emoji mais evidentes
   (`🗑 Apagar tudo`, `🎯 Orçamentos`, `🏦 Contas`) e não cabia em nenhuma das
   quatro. Sem ela o projeto fecharia contra o próprio objetivo.

Cada fatia sobe a versão do `sw.js` e é publicável sozinha.

## O que fica a critério de quem implementa

Nome exato dos tokens de sombra, o desenho de cada um dos 13 ícones dentro da
caixa de 24 e traço 1,9, a curva das transições, e se o painel escuro do valor
usa `--escuro` fixo ou acompanha o tema.

## O que mudou na execução (2026-12-24)

O corpo acima é o texto aprovado e não foi retocado. O app entregue diverge dele
em três pontos:

| a spec dizia | o que foi entregue | por quê |
|---|---|---|
| 24 ícones | 31 | O cromo (fatia 5) não fechava com 24. Faltavam avançar, o `+` de novo lançamento, Orçamentos, Exportar, Importar e os dois itens da navegação. Os sete novos seguem o mesmo contrato dos outros (caixa 24, traço 1,9, `currentColor`, `aria-hidden`) e passam pelas mesmas guardas geométricas. |
| no escuro, `--marca` `#60a5fa` e `--marca-forte` `#93c5fd` | `--marca` `#93c5fd` e `--marca-forte` `#bfdbfe` | Com o valor escrito, o acento ficava a 1,43:1 da primeira categoria do gráfico no escuro (`--s1`, `#3987e5`): o "azul que significa duas coisas" que a própria spec proíbe. Os dois tokens subiram um degrau (o acento passa a 2,02:1). O princípio venceu o hex. |
| cerca de 100KB de `woff2` | 47,0 KB (48.144 bytes) | Divergência a favor: a estimativa era conservadora. São os mesmos quatro pesos, no subconjunto latino. |
