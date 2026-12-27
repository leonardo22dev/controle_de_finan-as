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

1. **`navigator.storage.persist()` é pedido a partir de um gesto da pessoa, não
   na carga**, e o estado fica visível numa folha de "armazenamento" no menu,
   junto com o tamanho do acervo.

   *Corrigido em 27/12/2026, durante a execução da Tarefa 1.* A redação original
   desta decisão dizia "chamado na carga" e afirmava que não havia decisão a
   tomar. Estava errada por dois motivos, os dois confirmados em pesquisa depois
   que o implementador levantou a dúvida:

   - O **Firefox mostra diálogo de permissão** no `persist()`, enquanto Chromium
     e Safari decidem calados, e a promessa do Firefox fica *pendente* até
     alguém responder — logo um `await` nela pode travar. Um diálogo de
     permissão na primeira visita de quem ainda não tem dado nenhum é
     exatamente o anti-objetivo 1 desta spec. Entre a letra desta decisão e um
     anti-objetivo declarado, o anti-objetivo manda.
   - O **espaço estimado não serve**: `navigator.storage.estimate()` não conta
     `localStorage`, e o acervo inteiro é `localStorage`. A linha mostraria o
     cache do service worker vestido de "seus dados". O número honesto é o
     tamanho do próprio acervo, que não precisa de API nenhuma.

   Consequência que esta spec assume: quem nunca encostar no assunto não ganha
   persistência. O momento de pedir é a ação da barra de aviso (Decisão 2), que
   só existe quando já há o que proteger — e é por isso que o pedido mora lá, e
   não numa folha que quase ninguém abre.
2. **A barra de aviso só aparece depois do primeiro lançamento**, e só enquanto o
   app não estiver instalado. **A ação da barra é também onde `persist()` é
   pedido** — é o gesto que a Decisão 1 exige, e é o único momento em que a
   pessoa já tem o que proteger. Sem isto a capacidade da Decisão 1 existe e
   nunca é exercida, porque a folha do menu quase ninguém abre. O texto nomeia a consequência
   ("seus dados estão só nesta aba e o navegador pode apagá-los"), não o
   procedimento. Isto atende o anti-objetivo 1.
3. **A folha nunca diz "garantido" sem qualificar.** *(Acrescentada em
   27/12/2026, mesma revisão.)* No iOS, `persisted() === true` **não** isenta do
   corte de 7 dias: a página de prevenção de rastreamento da WebKit lista apenas
   app na tela de início como isento e não menciona a permissão de
   armazenamento persistente. A folha separa as duas proteções — persistência
   contra remoção por pressão de espaço, instalação contra o corte de 7 dias.
   Quem lesse "garantido" e deixasse o app numa aba seria induzido exatamente à
   perda que esta leva existe para evitar.

4. **A transferência é a abordagem B.** Tocar em instalar com dados na mão baixa
   o backup antes e explica por quê. O app instalado, se estiver vazio, oferece
   importar o backup.

   *Corrigido em 27/12/2026, durante a Tarefa 3:* este texto dizia "troca a tela
   vazia padrão por uma que oferece importar backup". Está errado, e o plano
   (Review Focus 5) já dizia o certo: a oferta é **aditiva, nunca substituta**.
   A tela vazia do app instalado tem dois visitantes, e trocar serve só a um.
   Quem acabou de instalar sem nunca ter usado a aba não tem backup nenhum:
   para essa pessoa a oferta é ruído, e substituir apaga o "Toque no + para
   começar", que é a única instrução que ela pode cumprir. Quem instalou e
   perdeu o acervo precisa da oferta. Somar serve aos dois; trocar quebra o
   primeiro. A implementação seguiu o plano, não esta frase.
5. **O `alert()` de iOS de hoje sai** e dá lugar à barra. Um `alert()` é
   descartado e esquecido, e o atual nem diz o que está em jogo.
6. **Nada bloqueia o lançamento em momento nenhum.**

## O que fica a critério de quem constrói

- A forma exata da barra dentro do sistema visual existente (tokens, 44px de alvo
  de toque) e onde ela se encaixa sem empurrar o conteúdo.
- O texto final das três mensagens, respeitando: nomear a consequência, não o
  procedimento; e caber em tela estreita.
- Como detectar "tem dados a perder" — o critério é haver lançamento, e a
  consulta para isso já existe em `pwa/dados.js`.
- Se a linha de saúde do armazenamento entra no menu existente ou numa folha
  própria.
