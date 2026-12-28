# finance-bot

Controle de gastos por conversa. Você escreve _"gastei 45 no mercado"_ e ele
entende, categoriza, guarda e responde com o acumulado do mês.

Entende **contas, cartão de crédito com fatura, parcelas, contas fixas e
orçamento**: _"comprei geladeira 2400 em 12x no cartão"_ vira doze parcelas, cada
uma na fatura do seu mês.

Roda em dois modos com a **mesma lógica**:

- **CLI** (`python -m app.cli`) — funciona agora, só precisa da chave da Anthropic.
- **WhatsApp** (`uvicorn app.server:app`) — precisa da conta Meta Business configurada.

---

## Começando (2 minutos, de graça)

O ambiente virtual e as dependências já estão instalados em `.venv/`.

```powershell
Copy-Item .env.example .env          # se ainda não existir
.\.venv\Scripts\python.exe -m app.cli
```

Só isso. **Não precisa de chave de API** — sem chave, o bot usa o interpretador
por regras (`app/parser_local.py`), que custa zero e funciona offline.

### Os dois interpretadores

A variável `INTERPRETADOR` no `.env` escolhe quem lê as mensagens. Os dois
devolvem o mesmo formato, então o resto do app não muda:

| | `local` (regras) | `claude` (LLM) |
|---|---|---|
| Custo | zero | ~US$ 0,004–0,018 por mensagem |
| Internet | não precisa | precisa |
| Latência | instantâneo | 1–3 s |
| Entende | frases diretas: `gastei 45 no mercado`, `almoço 32 e uber 18`, `quanto gastei com transporte?` | praticamente qualquer forma de escrever |
| Erra em | frases criativas, gírias fora da lista, contexto implícito | pouca coisa |

`auto` (padrão) usa o Claude se houver `ANTHROPIC_API_KEY`, senão o local. Ou
seja: **funciona hoje de graça e vira LLM no dia que você puser crédito**, sem
tocar em código.

Para comparar os dois lado a lado, troque `INTERPRETADOR=local` / `claude` e
rode o CLI com as mesmas frases.

Exemplo de sessão:

```
você › gastei 45,90 no mercado e 32 no almoço
  bot │ 💸 R$ 45,90 · Mercado — compra do mercado (hoje)
  bot │ 💸 R$ 32,00 · Alimentação — almoço (hoje)
      │
  bot │ _Total do mês: R$ 77,90_

você › quanto gastei com comida esse mês?
  bot │ *Alimentação* este mês: R$ 32,00

você › resumo do mês
  bot │ *Gastos este mês: R$ 77,90*
      │
  bot │ ██████░░░░ R$ 45,90
  bot │     Mercado · 1x · 59%
  bot │ ████░░░░░░ R$ 32,00
  bot │     Alimentação · 1x · 41%
```

### Testes

Rodam sem chave de API e sem internet:

```powershell
.\.venv\Scripts\python.exe -m tests.test_smoke     # banco, moeda, períodos, respostas
.\.venv\Scripts\python.exe -m tests.test_parser    # interpretador local (regras)
.\.venv\Scripts\python.exe -m tests.test_webhook   # webhook ponta a ponta
.\.venv\Scripts\python.exe -m tests.test_financas  # contas, cartão, parcelas, fixas, orçamento
```

O lado do app (JS) roda em node, sem navegador:

```powershell
node tests\dom-falso.test.js   # o DOM de mentira que sustenta os testes de toque
node tests\test_pwa.js         # regras de fatura e parcela + interpretador
node tests\test_pwa_dados.js   # armazenamento, contas, cartão, orçamento
node tests\test_pwa_shell.js   # amarração entre app.js, index.html e CSS
node tests\test_pwa_fluxo.js   # fluxo real: toque e frase -> lançamento
node tests\test_icones.js      # moldura dos ícones, traços colados, categoria sem ícone
```

São **2150 checagens** no total — 420 em Python, 1730 em JS. Todas rodam offline,
sem chave de API.

`test_pwa_fluxo.js` carrega o `app.js` e o `index.html` **de verdade** num DOM
de mentira que recebe clique, e dispara o `DOMContentLoaded`. Então o que ele
testa é o caminho que o dedo percorre: tocar na categoria, apertar as teclas,
ver o visor mudar, tocar em Lançar. Testar só as camadas de baixo deixaria
passar erro de amarração — e deixou, duas vezes, até este arranjo existir.

---

## Como está montado

```
mensagem  ──►  ai.py       Claude classifica a intenção e extrai os campos
                           (sempre via tool use — nunca texto livre)
               │
               ▼
               brain.py    aplica no banco e REDIGE a resposta
               │           a partir de dados reais
               ▼
               db.py       SQLite · valores em centavos (int), nunca float
```

**O modelo não escreve números.** Ele só devolve `{valor: 45.9, categoria: "mercado", ...}`;
todos os totais e textos saem do `brain.py` lendo o banco. É o que impede o bot de
inventar um saldo.

| Arquivo | Responsabilidade |
|---|---|
| `app/ai.py` | Seletor de interpretador + ferramentas e chamada ao Claude |
| `app/parser_local.py` | Interpretador por regras (custo zero) |
| `app/brain.py` | Regras de negócio, períodos, textos de resposta |
| `app/comandos.py` | Comandos de configuração (`/conta`, `/pagar`, `/orcamento`…) |
| `app/regras.py` | Regras puras: fatura do cartão, parcelas, dia do mês |
| `app/lancamentos.py` | Criação de lançamentos, transferência, contas fixas |
| `app/orcamento.py` | Situação dos orçamentos por categoria |
| `app/db.py` | Esquema e consultas SQLite |
| `app/fmt.py` | Moeda em BRL, datas, mini-gráfico de barras |
| `app/whatsapp.py` | Cloud API + validação de assinatura HMAC |
| `app/server.py` | Webhook FastAPI |
| `app/cli.py` | Simulador local |

### Decisões que valem saber

- **Dinheiro é `INTEGER` em centavos.** Float acumula erro e some com centavos
  ao longo de centenas de lançamentos.
- **Idempotência de webhook.** A Meta reentrega quando não recebe `200` em ~20s.
  A tabela `mensagens_processadas` impede que uma reentrega lance o mesmo gasto
  duas vezes. Está coberto por teste.
- **Assinatura HMAC obrigatória.** Sem isso, quem descobrisse a URL do webhook
  conseguiria injetar lançamentos na conta de outra pessoa.
- **`apaga o último` é LIFO por ordem de inserção**, não por data do gasto — é o
  que "último" significa para quem acabou de digitar errado.
- **Vários lançamentos numa mensagem só** funcionam: o modelo emite uma chamada
  de ferramenta por lançamento.

---

## Contas, cartão e parcelas

### Configurar (comandos, não conversa)

Criar conta errada atrapalha todo o histórico, então ajuste é explícito —
começa com `/`. Digite `/ajuda` para a lista completa.

```
/conta nova Nubank corrente 2500          # conta com saldo inicial
/conta nova Visa cartao 0 10 17           # cartão: fecha dia 10, vence dia 17
/orcamento mercado 800                    # limite mensal da categoria
/fixa nova aluguel 1500 moradia 5 Nubank  # conta fixa, todo dia 5
```

### Usar (conversa normal)

```
você › comprei geladeira 2400 em 12x no cartao
  bot │ 💸 R$ 2.400,00 em 12x de R$ 200,00 · Compras — geladeira · Visa
  bot │ _Da fatura que vence 17 de janeiro de 2027 até 17 de dezembro de 2027_

você › qual meu saldo?
  bot │ 💳 Visa · devendo R$ 2.400,00
  bot │ 🏦 Nubank · R$ 2.500,00

você › como esta minha fatura?
  bot │ 💳 *Visa*
  bot │     vence 17 de janeiro de 2027: R$ 200,00 · 1 compra(s)
```

Quitar: `/pagar Visa 2027-01-17 Nubank`.

### As quatro regras que sustentam isso

**1. A fatura é gravada no lançamento, não calculada na consulta.**
Compra no dia `D`, cartão fecha em `F`: se `D >= F`, a compra já é da fatura
seguinte. O vencimento é no mês do fechamento quando `V > F`, senão no mês
seguinte (cartão que fecha dia 28 e vence dia 5). Gravar em vez de recalcular
congela o histórico: mudar o dia de fechamento afeta só as compras futuras, não
reescreve faturas antigas já pagas.

**2. A parcela anda com a competência.** Cada parcela entra na fatura do seu mês
*e* tem `ocorrido_em` um mês à frente da anterior. Sem isso, "gastos de março"
somaria os R$ 2.400 inteiros e o relatório mentiria. O resto da divisão é
espalhado um centavo por parcela a partir da primeira — R$ 1,00 em 7x vira
15+15+14+14+14+14+14 e fecha exato.

**3. Pagar a fatura é transferência, não despesa.** As compras já foram contadas
nas suas categorias; se o pagamento virasse gasto, todo mês contaria em dobro.
Por isso transferência tem `tipo = 'transferencia'` e fica fora de todo
relatório de gasto — inclusive do orçamento.

**4. Conta fixa guarda a competência, não a data.** `materializar_recorrencias`
roda a cada mensagem e é idempotente: como cada recorrência anota até que mês
(`AAAA-MM`) já foi lançada, rodar duas vezes no mesmo dia não acha nada
pendente. É o que impede o aluguel de entrar em dobro.

**5. Id em atributo HTML passa por `escaparAtributo`, sempre.** O id da conta e
do lançamento vem do acervo, e o saneamento de `dados.js` não reescreve id que
serve — um backup editado à mão traz `a"b`. Interpolado cru num atributo, a
aspa fecha o atributo cedo, o `dataset` (ou o `value`) devolve só `a`, e a ação
cai na linha errada: o gasto sai da conta do vizinho, o arquivar arquiva a conta
de baixo, a fatura é paga por outra conta — tudo sem erro na tela. Note que
`escapar()` **não** serve dentro de atributo: ele monta por `textContent` e a
aspa atravessa inteira. A regra não depende de ninguém lembrar: a guarda
`todo id em atributo passa por escaparAtributo`, em `test_pwa_shell.js`, varre
o `app.js` e exige que toda interpolação em atributo passe por
`escaparAtributo` ou esteja numa tabela de isenções em que cada linha diz por
que aquele valor **não pode** conter aspas — e as constantes citadas nesses
motivos são conferidas no próprio teste.

### Migração do banco existente

O esquema antigo tinha `CHECK (tipo IN ('gasto','receita'))`, e o SQLite não
sabe alterar um `CHECK` — sem reconstruir a tabela, toda transferência seria
rejeitada num banco que já existia. O `init()` detecta o formato velho,
reconstrói `lancamentos` copiando os dados, recria os índices e confere
`foreign_key_check`. É idempotente e está coberto por teste com um banco antigo
de verdade, incluindo a idempotência do webhook.

## App no celular (PWA) — `pwa/`

<img src="pwa/preview.png" width="260" alt="Tela inicial do app no tema claro: cartões brancos sobre fundo cinza-azulado com o saldo do mês, receitas e despesas, barra de composição e categorias ranqueadas; botão azul de novo lançamento entre as abas Início e Transações">
<img src="pwa/preview-grade.png" width="260" alt="Folha de novo lançamento aberta sobre a tela inicial: grade com as onze categorias, cada uma com ícone de traço e nome, e o campo para escrever o lançamento em frase">
<img src="pwa/preview-valor.png" width="260" alt="Passo do valor para Mercado: painel azul quase preto mostrando R$ 45,90 em branco, teclado numérico e o botão azul Lançar">

Uma segunda interface, **independente do bot**: roda no Android e no iPhone,
instala na tela inicial com ícone, funciona offline e **não usa servidor
nenhum**. Os dados ficam no próprio aparelho (`localStorage`).

O app tem **contas, cartão de crédito com fatura, parcelamento e orçamento** —
as mesmas regras do núcleo Python (ver "As duas metades", abaixo).

### Dois jeitos de lançar

| | |
|---|---|
| **Grade** | toca na categoria, digita o valor no teclado, Lançar. Dois toques e os dígitos. |
| **Frase** | `comprei geladeira 2400 em 12x no cartão` — parcelas, cartão, data, receita e consulta. |

A grade mostra as 11 categorias, nenhuma escondida, e se **reordena pelo que a
pessoa mais usa nos últimos 90 dias**. A ordem é calculada quando a folha abre e
em nenhum outro lugar: reordenar com a folha aberta moveria o alvo embaixo do
dedo de quem já decorou onde fica "Mercado".

O valor entra **da direita para a esquerda, em centavos**, como maquininha de
cartão: teclar `4 5 9 0` mostra `R$ 45,90`. Não existe tecla de vírgula, e com
isso some o erro mais comum em campo de dinheiro — não saber onde ela vai.
*Lançar* só destrava acima de zero.

Se houver conta cadastrada, aparece uma fileira para escolher de onde saiu, já
na última usada. Sem conta nenhuma, a fileira some. O padrão nunca é o cartão:
pré-selecioná-lo jogaria gasto na fatura de quem só tocou na categoria.

Duas telas + folhas:

| | |
|---|---|
| **Início** | saldo do mês, contas e cartões, faturas em aberto, orçamento, composição por categoria, últimos lançamentos |
| **Transações** | tudo do mês agrupado por dia, com marca de parcela (3/12) e conta; tocar num item abre a folha para corrigir, com o Apagar no rodapé (pede confirmação) |
| **Folha (+)** | grade de categorias + teclado, e o campo de frase logo abaixo |
| **⋯ → Contas e cartões** | criar conta corrente, dinheiro, poupança ou cartão (com fechamento e vencimento); arquivar |
| **⋯ → Orçamentos** | limite por categoria, com aviso em 80% e no estouro |

O seletor de mês no topo vale para as duas telas.

### Aparência

A direção é contraste alto, azul como acento e um painel escuro que aparece num
lugar só: o valor sendo digitado no teclado. O app segue o tema claro ou escuro
do sistema. O porquê de cada escolha está na
[spec](docs/superpowers/specs/2026-12-24-sistema-visual-design.md); o que
mudou na execução está no fim dela.

- **Tokens** no topo de `pwa/styles.css`: paleta (com valores para os dois
  temas), uma escala de tipo com 9 tamanhos, uma de espaçamento, uma de raio e
  três níveis de sombra.
- **Tipo em `rem`**, de 11 a 44px numa raiz de 16px. Quem aumenta a fonte no
  navegador vê o app acompanhar.
- **31 ícones de traço** em `pwa/icones.js`, em caixa 24 e traço 1,9. Herdam a
  cor do texto ao redor (`currentColor`), nunca a da categoria: cor de categoria
  é informação do gráfico.
- **Fonte no próprio app:** Plus Jakarta Sans (400, 600, 700 e 800), em
  `pwa/fontes/` e no cache do service worker. Sem CDN, funciona offline. Licença
  SIL OFL, que vai junto dos arquivos.
- **Movimento** curto (toque e troca de passo), desligado para quem pede menos
  movimento no sistema (`prefers-reduced-motion`).

Ficou de fora de propósito:

- **O bot continua com emoji.** No WhatsApp e no CLI a resposta é texto, e ali o
  emoji é o ícone certo. "Sem emoji" vale só para a interface do app.
- **`Parser.ICONES` continua em `pwa/parser.js`.** A interface não usa; fica
  porque o `parser.js` é compartilhado conceitualmente com o bot.
- Tema escolhido à mão, animação de celebração e ilustração.

**Dívida conhecida:** a 320px de largura, o cabeçalho só cabe com a fonte do
navegador em 16px. Com 17px o botão ⋯ já passa da borda, e com 20px (125%) fica
inteiro fora da tela — e é o único caminho para contas, orçamentos, exportar,
importar e apagar tudo.

### Como está dividido

```
regras.js   fatura do cartão, parcelas, dia do mês — puro, sem estado
   ↑
dados.js    localStorage + consultas (contas, saldo, fatura, orçamento)
   ↑
parser.js   interpretador por regras
   ↑
app.js      só interface: renderização, folhas, eventos
```

A separação não é enfeite: `dados.js` roda em node, então fatura, parcela e
saldo têm bateria de teste sem precisar de navegador. Antes disso, tudo morava
no `app.js` e só dava para testar à mão.

### Cartão e parcelas no app

Escreva **"comprei geladeira 2400 em 12x no cartão"** e o app cria doze
parcelas, cada uma na fatura do seu mês. A resposta diz de qual fatura até
qual, com o ano quando o parcelamento cruza o fim do ano.

Sem cartão cadastrado, o app **avisa** em vez de registrar em silêncio no lugar
errado. Pagar a fatura é um botão no cartão de faturas — e é uma transferência,
não uma despesa nova (as compras já foram contadas nas categorias delas).
A folha vem com o que falta pagar e aceita outro valor; o que sobrar continua
em aberto.

**Quem está atualizando:** fatura que constava paga com valor insuficiente
passa a aparecer em aberto com o restante. Nenhum dado se perdeu — o cálculo é
que ficou honesto.

### Sobre o gráfico

A composição é uma **barra empilhada horizontal**, não uma rosca. Rosca só
funciona para parte-do-todo "de relance" com poucas fatias — para comparar
categorias de valor próximo (o caso normal aqui) ela engana; barra e números
não. As linhas abaixo trazem nome, valor e % de cada categoria, então nenhum
dado depende de enxergar cor.

As cores são a paleta categórica validada, e cada categoria tem uma **cor fixa**
— nunca por posição no ranking, senão trocar de mês repintaria tudo e quem
aprendeu "mercado é laranja" seria enganado. São 8 cores; as três categorias
menos frequentes usam cinza e sempre aparecem escritas. A barra mostra no
máximo 6 segmentos, com um único cinza.

Validado com o script de paleta contra as superfícies reais do app (branco e
`#1e1e1e`): faixa de luminosidade, piso de croma, separação sob daltonismo
(ΔE 9,1 claro / 8,4 escuro) e piso de visão normal — todos PASS. Três cores
ficam abaixo de 3:1 no claro, o que exige rótulos visíveis; as linhas com nome
e valor cumprem esse papel.

A validação sobreviveu ao redesenho porque ele trocou fundo, acento, tinta e
sombra, mas não mexeu nos oito slots de categoria nem nas superfícies onde o
gráfico vive. Mudar qualquer um dos dois pede validar de novo — e repintar
categoria está fora de questão pelo motivo acima. Pelo mesmo motivo o azul de
ação é mais escuro que o da primeira categoria (mais claro, no tema escuro):
"dá para tocar" e "é Alimentação" não podem ter a mesma cor.

```powershell
cd pwa
..\.venv\Scripts\python.exe -m http.server 8321
# abra http://127.0.0.1:8321 no navegador
```

`pwa/teste.html` roda 70 testes do interpretador direto no navegador — abra
para conferir depois de mexer nas regras.

### Publicar de graça (GitHub Pages)

PWA exige HTTPS (é o que libera o service worker). Você **não precisa comprar
domínio** — o host te dá um subdomínio com certificado:

1. Crie um repositório público e suba a pasta `pwa/`.
2. *Settings → Pages → Source: Deploy from a branch*, escolha `main` e a pasta.
3. Em ~1 minuto o app está em `https://SEU-USUARIO.github.io/SEU-REPO/`.

Cloudflare Pages, Netlify e Vercel funcionam igual, com o mesmo custo: zero.

### Instalar no celular

- **Android/Chrome:** aparece um botão de instalar (seta para baixo) no cabeçalho, ou *menu → Instalar app*.
- **iPhone/Safari:** *Compartilhar → Adicionar à Tela de Início*. Depois do
  primeiro lançamento o app mostra uma barra que explica esse caminho e pede o
  backup ao navegador junto. (Não funciona pelo Chrome no iPhone — tem que ser o
  Safari.)

### O preço de não ter servidor

| | |
|---|---|
| ✅ | Custo zero, offline, privado — nada sai do aparelho |
| ⚠️ | Os dados vivem **só naquele aparelho**. Não sincroniza com o bot do WhatsApp nem com outro celular |
| ⚠️ | Limpar os dados do navegador apaga tudo — use *menu → Exportar* de vez em quando |
| ⚠️ | **No Safari, 7 dias sem abrir o site apagam tudo sozinho.** É regra do WebKit, e nenhuma permissão isenta: só o app instalado na tela de início fica de fora |
| ⚠️ | **Instalar na tela de início não leva o `localStorage` junto** no iPhone — o app instalado abre vazio, com os dados ainda na aba |

O menu (⋯) tem exportar/importar JSON, que é o backup manual e também o jeito
de levar os dados para outro aparelho.

Nas duas últimas é o navegador que apaga sozinho, sem ninguém pedir — e são as
duas que o app trata por conta própria: tocar em instalar com lançamentos na mão
**pede o backup ao navegador antes** e diz onde usá-lo (e o que fazer se o
download não aparecer — o JS não tem como saber se o arquivo foi salvo), e o app
instalado, se abrir vazio, oferece importar na própria tela vazia. A barra de
aviso que puxa esse caminho só aparece depois do primeiro lançamento — antes
disso não há o que perder. O
*menu → Armazenamento* mostra em qual das duas situações o aparelho está.

### As duas metades: mesma regra, dados separados

As regras de fatura e parcela existem **duas vezes** no projeto: `app/regras.py`
e `pwa/regras.js`. Isso é dívida conhecida, não descuido — enquanto o app não
tiver servidor, as duas metades precisam calcular sozinhas.

A defesa contra elas divergirem em silêncio é **a mesma bateria dos dois
lados**: os casos de fatura e parcela em `tests/test_pwa.js` são cópia dos de
`tests/test_financas.py`, caso a caso. Mexeu num, mexa no outro e rode as duas.
No dia em que o app virar cliente de uma API, `pwa/regras.js` e `pwa/dados.js`
somem.

**O que ainda difere de propósito:**

| | bot (Python) | app (PWA) |
|---|---|---|
| Contas, cartão, fatura, parcelas, orçamento | sim | sim |
| Grade de categorias com teclado | não | **sim** |
| Contas fixas (aluguel todo dia 5) | sim | **sim** |
| Corrigir lançamento (`/corrigir`) | sim | **sim** |
| Transferência entre contas | sim | **sim** |
| Onde ficam os dados | SQLite no servidor | `localStorage` do aparelho |

Cadastrar a mesma conta fixa no bot **e** no app cria dois aluguéis, um em cada
acervo. Os dois não se conhecem, então nenhum deles tem como avisar da repetição.

**Os dados não sincronizam.** O que você lança no WhatsApp não aparece no app e
vice-versa. Isso não se resolve portando mais código: é o trabalho de dar um
servidor ao app, que é o mesmo trabalho de login e conta de usuário.

---

## Ligando no WhatsApp

O modo CLI não precisa de nada disso. Faça quando quiser sair do seu terminal.

**1. Conta e app na Meta**
Em [developers.facebook.com](https://developers.facebook.com) crie um app do tipo
_Business_ e adicione o produto **WhatsApp**. Em _API Setup_ você recebe um número
de teste, o `PHONE_NUMBER_ID` e um token temporário (24h) — suficiente para testar.

**2. Preencha o `.env`**
`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`
(em _Configurações do app > Básico_) e um `WHATSAPP_VERIFY_TOKEN` que você inventa.

**3. Exponha o servidor**
A Meta precisa de uma URL HTTPS pública. Em desenvolvimento:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.server:app --port 8000
# noutro terminal:
ngrok http 8000
```

**4. Cadastre o webhook**
Em _WhatsApp > Configuration_, informe `https://SEU-DOMINIO/webhook` e o mesmo
`verify_token` do `.env`. Assine o campo **`messages`**. A Meta faz um `GET` de
verificação na hora — se o token bater, valida na hora.

**5. Mande uma mensagem** para o número de teste.

> ⚠️ **Confira a versão da Graph API.** O `.env.example` traz `v23.0`, mas a Meta
> descontinua versões depois de ~2 anos. Veja a atual no
> [changelog](https://developers.facebook.com/docs/graph-api/changelog) e ajuste
> `GRAPH_API_VERSION` — uma versão morta falha com erro pouco óbvio.

### Para produção

- Token permanente via _System User_ (o de _API Setup_ expira em 24h).
- Verificação do negócio na Meta para sair do número de teste.
- Migre `DB_PATH` para Postgres se for ter mais de um usuário sério — o SQLite
  atual segura bem um uso pessoal, mas não escrita concorrente pesada.
- Deploy: Railway, Fly.io ou Render rodam isso direto com `uvicorn app.server:app --host 0.0.0.0 --port $PORT`.

---

## Custos

**Claude** — o `.env.example` usa `claude-opus-5`, que é o modelo mais capaz.
Para lançamentos simples, `claude-haiku-4-5` custa uma fração e a diferença é
pequena nesta tarefa; troque `ANTHROPIC_MODEL` e compare no CLI. O código já
ajusta os parâmetros automaticamente conforme o modelo escolhido.

**WhatsApp** — conversas iniciadas pelo usuário (janela de 24h) são gratuitas.
Como aqui é sempre você que fala primeiro, quase tudo cai na faixa sem custo.
Só alertas proativos fora da janela são cobrados.

---

## O que não está aqui (ainda)

- **Conexão com bancos.** Fora do escopo desta versão. Quando quiser, o caminho é
  [Pluggy](https://pluggy.ai) ou [Belvo](https://belvo.com) — ambos já são
  participantes regulados do Open Finance Brasil, então você não precisa ser.
- **Áudio e imagem.** O `whatsapp.py` ignora mensagens que não são texto. Comprovante
  Pix por foto é um próximo passo natural — o Claude já lê imagem, então é
  basicamente baixar a mídia da Meta e mandar junto no `ai.py`.
- **Exportar CSV / dashboard web.**
- **Sincronizar o app com o bot.** Hoje são dois acervos separados (ver "As duas
  metades"). Exige servidor — o mesmo trabalho de login e conta de usuário.
- **Corrigir transferência ou pagamento de fatura no app.** Esses dois não se
  corrigem: apague e refaça (apagar o pagamento reabre a fatura). Numa parcela
  só dá para mudar descrição e categoria; numa compra de fatura já paga, data e
  conta não mudam e o valor pode aumentar, mas não dá para tirar dinheiro de uma
  fatura que já tem pagamento.
- **Login, conta de usuário e cobrança.** O núcleo já isola tudo por
  `usuario_id` e toda consulta é feita no escopo do dono, mas não há
  autenticação: hoje o identificador é o número de telefone, sem prova. É o
  próximo passo obrigatório antes de vender.

## LGPD

Dado financeiro é dado sensível. Se isso for além de uso pessoal, você precisa de
política de privacidade, criptografia em repouso e um fluxo de exclusão de dados.
O `.gitignore` já bloqueia `.env` e `*.db` — não versione nenhum dos dois.
