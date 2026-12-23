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

São 369 checagens no total. Todas rodam offline.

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

### Migração do banco existente

O esquema antigo tinha `CHECK (tipo IN ('gasto','receita'))`, e o SQLite não
sabe alterar um `CHECK` — sem reconstruir a tabela, toda transferência seria
rejeitada num banco que já existia. O `init()` detecta o formato velho,
reconstrói `lancamentos` copiando os dados, recria os índices e confere
`foreign_key_check`. É idempotente e está coberto por teste com um banco antigo
de verdade, incluindo a idempotência do webhook.

## App no celular (PWA) — `pwa/`

<img src="pwa/preview.png" width="300" alt="Tela inicial do app: saldo do mês, pílulas de receitas e despesas, barra de composição e categorias ranqueadas">

Uma segunda interface, **independente do bot**: roda no Android e no iPhone,
instala na tela inicial com ícone, funciona offline e **não usa servidor
nenhum**. Os dados ficam no próprio aparelho (`localStorage`).

Duas telas + folha de lançamento:

| | |
|---|---|
| **Início** | saldo do mês, pílulas receitas/despesas, composição por categoria, últimos lançamentos |
| **Transações** | tudo do mês agrupado por dia; tocar num item apaga (com confirmação) |
| **Folha (+)** | entrada em linguagem natural — a mesma do bot, com atalhos sugeridos |

O seletor de mês no topo vale para as duas telas.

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

- **Android/Chrome:** aparece um botão ⬇︎ no cabeçalho, ou *menu → Instalar app*.
- **iPhone/Safari:** *Compartilhar → Adicionar à Tela de Início*. O app avisa
  isso sozinho ao detectar iOS. (Não funciona pelo Chrome no iPhone — tem que
  ser o Safari.)

### O preço de não ter servidor

| | |
|---|---|
| ✅ | Custo zero, offline, privado — nada sai do aparelho |
| ⚠️ | Os dados vivem **só naquele aparelho**. Não sincroniza com o bot do WhatsApp nem com outro celular |
| ⚠️ | Limpar os dados do navegador apaga tudo — use *menu → Exportar* de vez em quando |

O menu (⋯) tem exportar/importar JSON, que é o backup manual e também o jeito
de levar os dados para outro aparelho.

### As regras eram as mesmas do bot — e hoje divergem

`pwa/parser.js` nasceu como porte fiel de `app/parser_local.py`. Desde o núcleo
financeiro **os dois divergiram**: o lado Python passou a entender parcelas
("em 12x"), conta de origem ("no cartão", "em dinheiro") e as consultas de
saldo, fatura e orçamento. O `parser.js` não entende nada disso, e o PWA não tem
onde guardar — não existe conta nem cartão no `localStorage`.

Portar só o parser não resolveria: sem o modelo de contas do outro lado, o app
entenderia "no cartão" e não teria o que fazer com a informação. Fechar essa
diferença é o trabalho de dar um servidor ao PWA — o mesmo trabalho de login e
conta de usuário. Até lá, as duas metades são produtos diferentes, e o README
assume isso em vez de fingir paridade.

Mexeu nas regras comuns (categorias, valores, datas)? Mexa nos dois e rode os
dois conjuntos de teste.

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
- **O PWA não conhece nada disto.** Contas, cartão, parcelas, contas fixas e
  orçamento existem só no núcleo Python. O app do celular continua com o modelo
  antigo (gasto/receita em `localStorage`) e **não sincroniza** com o bot. Para
  o PWA alcançar o núcleo é preciso dar a ele um servidor — que é o mesmo
  trabalho de login e conta de usuário.
- **Login, conta de usuário e cobrança.** O núcleo já isola tudo por
  `usuario_id` e toda consulta é feita no escopo do dono, mas não há
  autenticação: hoje o identificador é o número de telefone, sem prova. É o
  próximo passo obrigatório antes de vender.

## LGPD

Dado financeiro é dado sensível. Se isso for além de uso pessoal, você precisa de
política de privacidade, criptografia em repouso e um fluxo de exclusão de dados.
O `.gitignore` já bloqueia `.env` e `*.db` — não versione nenhum dos dois.
