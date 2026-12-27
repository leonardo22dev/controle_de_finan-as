# Armazenamento durável — desenho

**Data:** 27 de dezembro de 2026
**Ramo:** `armazenamento-duravel`
**Base:** `main` em `1d88755`

## Intenção e o porquê

O app guarda o acervo inteiro em `localStorage`, sem servidor e sem conta. Essa
decisão é deliberada e boa: custo zero, offline, e nada sai do aparelho. Mas ela
tem uma consequência que ninguém no projeto tinha olhado: **o navegador pode
apagar o acervo sozinho**, e a pessoa não tem como saber que isso vai acontecer.

A regra: o WebKit apaga todo armazenamento gravável por script — `localStorage`,
IndexedDB, registro de service worker, cache — depois de **7 dias** sem
interação com o site. App adicionado à tela de início **é isento** dessa regra,
e isso está documentado pela própria WebKit em
<https://webkit.org/tracking-prevention/>.

Dois caminhos quebram para quem usa este app:

1. **Quem usa pela aba do Safari e não instala perde tudo em 7 dias.** Hoje o app
   não exige instalação, e o único aviso é um `alert()` mostrado uma vez só
   (`pwa/app.js:1834-1836`), que diz *como* instalar e não diz que **os dados
   somem** se não instalar.
2. **Instalar não leva os dados junto.** O app instalado tem partição de
   armazenamento própria. Pelas notas da versão 17.2 do Safari, ao adicionar à
   tela de início o sistema copia os **cookies**, mas **não** copia
   `localStorage` nem IndexedDB. Quem experimentou na aba, cadastrou contas e um
   mês de gastos e instalou, abre num app vazio — e conclui que o app apagou o
   histórico dela.

Isto é o anti-objetivo nº 2 da leva anterior ("perder o histórico de quem já
usa") acontecendo **por fora do nosso código**. Não adianta 1901 checagens
defendendo a migração de esquema se o navegador descarta o acervo.

**Confiança das fontes:** o corte de 7 dias e a isenção do app instalado estão na
documentação da própria WebKit. Já a afirmação de que a instalação não carrega
`localStorage` vem de **resumo secundário** das notas da 17.2 — não li a nota
original. O desenho abaixo é deliberadamente robusto a isso estar errado (ver
Decisão 3).

## Objetivos

- Pedir persistência ao navegador em vez de torcer por ela.
- Quem tem dados a perder descobre isso **antes** de perder, numa mensagem que
  explica a consequência, não o procedimento.
- Quem instala não perde o que digitou na aba.
- Quem abre o app instalado e vazio, tendo usado a aba antes, encontra o caminho
  de volta sem precisar adivinhar.

## Não-objetivos

- **Conta de usuário e sincronização entre aparelhos.** É a solução de verdade e
  é o que todo concorrente faz, mas exige servidor e cobrança, decisão ainda não
  tomada. Esta leva é o que dá para fazer sem ela.
- Sincronizar com o bot do WhatsApp.
- Qualquer mudança no motor de dados (`pwa/dados.js`): isto é fluxo e aviso, não
  esquema. O `migrar()` e os quatro saneadores ficam como estão.

## Anti-objetivos

1. **Assustar quem está só experimentando.** Um aviso de perda de dados na
   primeira tela, antes de existir qualquer dado, espanta a pessoa e não protege
   nada. O aviso tem que ser proporcional ao que há a perder.
2. **Gravar o acervo pela metade em silêncio.** Qualquer transferência automática
   que possa truncar é pior do que não existir — é o modo de falha que a leva
   passada gastou 38 commits eliminando.
3. **Bloquear o lançamento.** Exigir instalação para deixar a pessoa lançar
   limita o único ato pelo qual o app existe. O mercado já puniu um concorrente
   por isso em 2026.

## Restrições

- Sem dependências, sem CDN, sem build. Scripts de navegador em `window.X`.
- Dinheiro é inteiro de centavos.
- Sem ícone novo: os 31 de `pwa/icones.js` bastam (`instalar` e `exportar` já
  existem).
- Sem emoji. Conferir com node e `/\p{Extended_Pictographic}/u` — `grep -P`
  falha em silêncio nesta máquina.
- Subir o cache do service worker (`pwa/sw.js`, hoje `gastos-v14`).
- Comentários em português explicando o **porquê**.
- A guarda de atributo interpolado (`tests/test_pwa_shell.js`) vale para todo
  HTML novo: valor interpolado em atributo passa por `escaparAtributo` ou ganha
  isenção com motivo escrito.

## Abordagens consideradas para a transferência aba → app instalado

**A. Ponte por cookie (descartada).** O iOS copia cookies na instalação, então o
acervo poderia atravessar invisível, picado em vários cookies, e o app instalado
semearia o `localStorage` a partir deles. Seria automático e sem passo manual.
**Descartada** porque cookie tem ~4KB e o domínio tem teto de quantidade: um
acervo grande seria gravado pela metade, sem aviso. Viola o anti-objetivo 2.

**B. Backup guiado (escolhida).** Ao instalar com dados na mão, o app baixa o
backup e diz a frase que ninguém sabe. O app instalado e vazio oferece importar
como ação principal. Usa o exportar/importar JSON que já existe. Feio, explícito,
confiável — e funciona igual se a premissa da fonte secundária estiver errada.

**C. Só avisar, sem transferir (insuficiente).** Deixa a pessoa resolver sozinha
o passo mais difícil, logo no momento em que ela mais confia no app.

## Decisões

1. **`navigator.storage.persist()` é chamado na carga**, e o resultado fica
   visível para a pessoa numa linha de "saúde do armazenamento" no menu, junto
   com o espaço estimado. Não há decisão a tomar aqui: chamar é estritamente
   melhor que não chamar.
2. **A barra de aviso só aparece depois do primeiro lançamento**, e só enquanto o
   app não estiver instalado. O texto nomeia a consequência
   ("seus dados estão só nesta aba e o navegador pode apagá-los"), não o
   procedimento. Isto atende o anti-objetivo 1.
3. **A transferência é a abordagem B.** Tocar em instalar com dados na mão baixa
   o backup antes e explica por quê. O app instalado, se estiver vazio, troca a
   tela vazia padrão por uma que oferece importar backup.
4. **O `alert()` de iOS de hoje sai** e dá lugar à barra. Um `alert()` é
   descartado e esquecido, e o atual nem diz o que está em jogo.
5. **Nada bloqueia o lançamento em momento nenhum.**

## O que fica a critério de quem constrói

- A forma exata da barra dentro do sistema visual existente (tokens, 44px de alvo
  de toque) e onde ela se encaixa sem empurrar o conteúdo.
- O texto final das três mensagens, respeitando: nomear a consequência, não o
  procedimento; e caber em tela estreita.
- Como detectar "tem dados a perder" — o critério é haver lançamento, e a
  consulta para isso já existe em `pwa/dados.js`.
- Se a linha de saúde do armazenamento entra no menu existente ou numa folha
  própria.
