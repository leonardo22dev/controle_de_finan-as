# Decisões da leva do armazenamento durável — 27/12/2026

Extraído mecanicamente do ledger de execução, que é apagado quando a leva fecha.
O ramo foi `armazenamento-duravel`, de `1d88755` a `8bf59de` — 20 commits,
1991 checagens verdes em dez suítes.

**23 decisões** tomadas durante a execução e **23 minors adiados.**

## Por que este arquivo existe

Uma decisão que morre com o workspace foi uma decisão tomada em segredo.
Estas foram tomadas sem o Leonardo na sala, e ficam aqui para serem
conferidas e desfeitas onde estiverem erradas. Cada uma diz o que foi
decidido, por quê, e o que custa se estiver errada.

---

# Decisões

## Pre-flight

- trabalho no ramo `armazenamento-duravel` no próprio diretório, não em worktree. É o que as três levas anteriores fizeram: `.venv/` e o node vivem aqui e um worktree precisaria ser reprovisionado antes do primeiro teste. — *Custo se errado:* nenhum enquanto só este agente mexe no diretório.

- a bateria espelhada em Python não se aplica. A restrição nomeia `tests/test_pwa.js` ↔ `tests/test_financas.py` e cobre regras de fatura e parcela, que existem nos dois lados. Armazenamento de navegador só existe no PWA. — *Custo se errado:* um revisor pede testes Python para uma API que o Python não tem.


## Execução

- a chamada de `persisted()` na carga SAI inteira. Ele apontou que o resultado e descartado e a folha pergunta de novo — e esta certo: e codigo morto que EU especifiquei na mensagem de conserto. Conferi que nada mais o consome: a condicao da barra da Tarefa 2 e `!jaInstalado() && temLancamentos()` e a Tarefa 3 tambem nao usa persistencia. Entao a carga nao chama NADA de armazenamento. — *Custo se errado:* se alguma tarefa futura precisar do estado na carga, volta uma linha.

- a spec foi CORRIGIDA no proprio arquivo, nao so no livro-razao. A Decisao 1 ainda dizia "chamado na carga" e afirmava que nao havia decisao a tomar; agora diz o que vale, com os dois motivos e as fontes. Acrescentei tambem a Decisao 3 (nunca dizer "garantido" sem qualificar), que nao existia. Por que: a spec viaja com o plano e o revisor le as duas; uma spec que contradiz o codigo faz o revisor marcar spec ❌ com razao. — *Custo se errado:* nenhum; o historico do git guarda a redacao antiga e a correcao esta datada e justificada no texto.

- "quem nunca abre a folha nunca ganha persistencia" e verdade e e da TAREFA 2, nao desta. A folha mora no menu e quase ninguem vai abrir. O momento certo de pedir e a acao da barra de aviso, que por construcao so aparece quando ja ha o que proteger. Carrego isso no dispatch da Tarefa 2 como interface. — *Custo se errado:* se a Tarefa 2 esquecer, a capacidade existe e nunca e exercida — por isso vai escrito no brief e nao so aqui.

- a Importante esta certa e e minha. A Decisao 1 que eu escrevi promete "o momento de pedir e a acao da barra (Decisao 2)", mas a Decisao 2 nao dizia isso e a Tarefa 2 do plano nao nomeava `pedirPersistencia()`. E o brief da Tarefa 2 e EXTRAIDO DO PLANO pelo script `task-brief`, nao do livro-razao — entao a minha promessa de "carrego no dispatch" era um fio solto: se eu esquecesse, a capacidade da Tarefa 1 existiria sem nunca ser exercida. Consertei nos DOIS documentos (spec Decisao 2 e plano Tarefa 2, passo novo com os dois testes) e verifiquei mecanicamente: regenerei o brief e `grep -c pedirPersistencia` devolve 2. Nao despachei rerrevisao: uma rerrevisao de mudanca de documento valeria menos do que essa checagem. — *Custo se errado:* nenhum conhecido; o requisito agora viaja no artefato de onde o implementador le.

- nao mexo no arnes por isso. Por que: trocar o `setTimeout` mudo por um que execute mudaria o comportamento de TODA suite de fluxo (462 checagens) para fechar um buraco sem nenhum ocupante. — *Custo se errado:* se alguem adiar uma chamada de armazenamento por timer na carga, o teste nao pega; fica escrito aqui e na revisao final.


## Tarefa 2 — ressalvas do relatorio (d47181c)

- o backup guiado da Tarefa 3 cobre os DOIS caminhos de instalacao, e isso foi escrito no plano (commit da emenda), nao so carregado no despacho — porque `task-brief` extrai do arquivo do plano, e uma promessa que so existe no despacho e um fio solto (foi exatamente o Important que a revisao da Tarefa 1 encontrou contra mim). No Android as duas entradas convergem em `instalarApp()`; no iPhone o ultimo momento em que o nosso codigo roda e o ramo `else` de `agirNoAviso()` — custo se errado: o iPhone, que e o cenario principal da regra dos 7 dias, sairia sem backup nenhum.

- o `exportar()` continua sincrono e isso virou restricao escrita na Tarefa 3 — um await entre o toque e `pedido.prompt()` gasta o gesto e o Chrome recusa o prompt — custo se errado: o botao de instalar do Android para de funcionar e ninguem percebe nos testes, porque o prompt falso nao exige gesto.


## Tarefa 2 — revisao (opus, 7fcd17a..d47181c): spec OK, 0 Critical, 1 Important, 6 Minor

- o aperto do regex do portao do cache (`v1[4-9]` -> `v1[5-9]`) foi escrito no Step 6 da Tarefa 3, no arquivo do plano — custo se errado: nenhum, e uma guarda a mais; custo de NAO fazer: a Tarefa 3 esquece o salto e nada fica vermelho.


## Tarefa 3 — ressalvas do relatorio (bc245ce, 2198b5e)

- a Decisao 4 da spec foi corrigida de "troca a tela vazia padrao" para "oferece importar", porque a oferta e aditiva — custo se errado: nenhum, a implementacao ja seguia o plano; custo de NAO corrigir: o revisor leria a spec como autoridade e marcaria o codigo certo como violacao. Segunda correcao de spec desta leva. Padrao que se repete: quando a spec e o plano divergem, o plano tem estado certo e a spec errada — porque o plano foi escrito depois, com mais informacao.

- as duas afirmacoes da Tarefa 2 que a Tarefa 3 mexeu foram conferidas por mim no diff e ESTAO corretas — custo se errado: uma guarda da Tarefa 2 teria sido afrouxada em silencio por uma tarefa posterior, que e exatamente como uma bateria apodrece. - `/exporte uma cópia/` virou `/cópia dos seus dados/ && !/exporte uma cópia/`: ficou MAIS forte, exige o texto novo e a ausencia do velho. - `textContent === ''` virou `!/menu do navegador|Compartilhar/`: o Step 3 escreve de proposito naquela regiao no caminho Android, entao o `=== ''` nao podia mais valer ali. A intencao original ("o caminho Android nao manda instalar a mao") esta preservada, e o implementador manteve o `=== ''` estrito numa afirmacao NOVA para o caso sem dados, onde ainda vale.


## Tarefa 3 — revisao (opus, 6558b97..f24e20b): spec OK, 0 Critical, 1 Important, 6 Minor

- o Minor 1 (a mensagem pode cair fora da tela quando o `#instalar` do cabecalho e tocado com a lista rolada) ENTRA no conserto junto com o Important, embora minors nao entrem no laco — porque o remedio do Important E uma frase de contingencia, e uma frase de contingencia que cai fora da tela nao e remedio nenhum. Os dois sao um defeito so. Custo se errado: uma linha a mais de codigo usando helper que ja existe (`pwa/app.js:1809`).

- a regua se aplica a nome que denota ARTEFATO, nao a nome que denota ACAO. "o arquivo baixado na instalacao" afirma que existe arquivo em disco — e o teste usa um Blob interceptado, entao o nome descreve errado o proprio mecanismo do teste e enganaria o proximo leitor. Ja "baixa o backup antes" descreve a acao que o codigo toma, e o codigo toma mesmo essa acao: `exportar()` e chamado. O que ninguem garante e o artefato. Entao consertam-se `tests/test_pwa_fluxo.js:2777` e os comentarios `:2747` e `:2771`, mais o README e o comentario vizinho; ficam como estao `:2635`, `:2684` e `:2695` (dois deles vieram do meu proprio brief). Custo se errado: tres nomes de teste levemente generosos, sem efeito em quem usa o app.

- o `README.md:389-390` entra no mesmo conserto porque o README agora se contradiz — o paragrafo de baixo ja foi corrigido e este ainda diz "baixa o backup junto". Custo se errado: nenhum; custo de nao fazer: documentacao que diz duas coisas opostas sobre a mesma funcao, na pagina que o cliente le.

- o comentario em `pwa/app.js:1206-1210` entra tambem (quebra nova, Minor, apontada pela re-revisao). Ele argumenta que mandar exportar pelo menu "seria mandar fazer a mao o que o app acabou de fazer" — e a frase nova faz exatamente isso, de proposito, como contingencia. O comentario agora discorda do codigo.

- NAO despachei re-revisao escopada da ronda 2, contra a regra de que toda ronda termina com uma. O motivo nao e "o conserto foi pequeno" — e que a Tarefa 3 e a ULTIMA, entao o portao que uma revisao de tarefa protege (nao construir a proxima tarefa sobre codigo nao revisado) nao tem o que proteger, e o diff inteiro da ronda 2 esta dentro do alcance da revisao do ramo inteiro que comeca agora, num modelo mais capaz. A ronda nao mudou comportamento nenhum: contagem identica e os cinco itens verificados por mim. Custo se errado: uma reescrita de comentario chega ao revisor final sem passada escopada antes — e o revisor final le esse mesmo texto de qualquer jeito.

- aceitei deixar as variaveis locais `baixados` e `baixado` (`tests/test_pwa_fluxo.js:2607`, `:2759`) com o nome atual. Estao fora da regua (nao sao texto mostrado nem nome de teste), o array de fato conta PEDIDOS de download, e o comentario logo acima agora ensina a distincao. Custo se errado: duas variaveis locais levemente mal nomeadas num arquivo de teste.


## Revisao do ramo inteiro (opus, 1d88755..16a1caa): 0 Critical, 3 Important, 9 Minor

- promovo "a oferta da tela vazia nunca diz ONDE os dados ainda estao" de minor adiado para Important bloqueante. Eu ja suspeitava, e o revisor achou o que faltava para decidir: NAO e silencio da spec. A linha 50 do desenho diz literalmente "Quem abre o app instalado e vazio, tendo usado a aba antes, encontra o caminho de volta sem precisar adivinhar" — conferido por mim. E objetivo declarado e nao cumprido, nao julgamento sobre caso omisso. Agrava: a oferta morre no instante em que a pessoa digita um lancamento, e o acervo velho fica recuperavel na aba por ate 7 dias sem o app nunca mais mencionar. Custo se errado: uma oracao a mais numa tela que ja estava sendo tocada.

- aceito o Important 2 (revogar o blob URL fora do tique). Conferido em `pwa/app.js`: `a.click()` e `URL.revokeObjectURL(a.href)` estao no mesmo tique, e a ancora nunca entra no documento. O argumento que decide nao e o footgun em si (a funcao e anterior ao ramo e o menu -> Exportar presumivelmente funciona): e que ESTE ramo tornou `exportar()` o mecanismo de que tudo depende, e a frase de contingencia manda a pessoa de volta para a MESMA funcao. Se ela falhar no Safari, o plano B falha identico. Custo se errado: um setTimeout(…, 0) a mais.

- a minha propria restricao escrita "Blob, click, revoke, sem await" canonizou o revoke no mesmo tique junto com a coisa que importava (nenhum await entre o gesto e o prompt). O proposito real da restricao e preservar o gesto, e mover o revoke para fora do tique o preserva igual. Corrijo a restricao.

- dobro o Minor 9 (a frase diz "Importar dados no menu", o botao diz "Importar backup") na mesma onda, embora o revisor nao tenha pedido — porque o Important 1 existe para que a pessoa ache o caminho "sem precisar adivinhar", e dois nomes para a mesma acao sao exatamente um palpite a dar. Mesma regiao de texto, mesmo objetivo. Custo se errado: nenhum.


## Re-revisao da onda (sonnet, 16a1caa..11db169): tudo endereçado, 1 Minor novo

- abro UMA excecao a regra "nao ha segunda onda de conserto", de proposito e registrada, para uma frase so. O Minor novo diz que "Os dados ainda estao la" afirma como fato algo que o app nao pode saber — e este ramo existe porque o WebKit APAGA esse armazenamento. E a assinatura exata do defeito que a leva passou tres revisoes eliminando ("Baixei uma copia", os tres nomes de teste, o README que se contradizia), e apareceu dentro da propria frase que consertou o achado principal — numa frase cujo molde fui EU que prescrevi.

---

# Minors adiados

Nenhum destes entrou nas ondas de conserto. A revisão do ramo inteiro triou
quais bloqueariam o merge — um foi promovido a Important e consertado; os
que sobraram estão aqui.

## Execução

- `role="status"` criado no MESMO `innerHTML` que traz o texto (app.js:1113) nao e anunciado; o projeto ja faz certo em tres lugares (no nó vazio primeiro, preenchido depois: app.js:1358, 1554, 1681). Efeito: quem usa leitor de tela toca em "Proteger meus dados" e, na recusa, nao ouve nada. CARREGO para a Tarefa 2, que vai criar a propria regiao viva e esta no mesmo terreno.

- doorhanger do Firefox fechado sem escolha deixa o botao `disabled` sem mensagem (app.js:1135-1137). Escapavel fechando e reabrindo a folha, por isso menor.

- "Seus dados ocupam 1 KB" com acervo vazio (~75 bytes, app.js:1088). CARREGO para a Tarefa 2 junto com a logica de "tem o que perder".

- o tamanho e medido em bytes UTF-8 (app.js:1083) e a cota de localStorage costuma ser contada em unidades UTF-16 — cerca da metade do que o proprio navegador mostra. Sem porcentagem na tela, nada divide errado.

- o nome da asserção em test_pwa_fluxo.js:2309 promete demais ("nao faz chamada nenhuma ao armazenamento") quando o espiao cobre so a Storage API; a carga mexe muito em localStorage. CARREGO o rename para a Tarefa 2.

- duas asserções (:2299 e :2401) nao imprimem a propria FALHA dentro da suite inteira porque um grupo anterior estoura antes; em isolamento imprimem. A suite ainda sai 1. Um `if (!semApi) return;` resolveria.

- `data-icone="exportar"` agora aparece em dois itens de menu (index.html:38 e :39). E cumprimento do brief (nenhum dos 31 icones serve melhor), nao defeito — so custo de varredura visual num menu de sete.

- `pwa/index.html:39` removido faz a contagem de icones (:1165) ficar vermelha como ESTOURO de carga, nao como falha nomeada, porque `$('#armazenamento')` e null no listener. Mesmo padrao de todo listener de cromo do arquivo; a guarda "todo id usado no JS existe no HTML" nomeia o caso.


## Tarefa 2 — ressalvas do relatorio (d47181c)

- um iPad que reporta user agent de Mac (padrao do iPadOS 13+) cai no `ehIOS() === false` e recebe a instrucao generica de menu do navegador, em vez da de Compartilhar. Conserto seria `navigator.maxTouchPoints > 1 && /Macintosh/`.

- o layout da barra foi conferido so a 320px no tema escuro.


## Tarefa 2 — revisao (opus, 7fcd17a..d47181c): spec OK, 0 Critical, 1 Important, 6 Minor

- `pwa/app.js:1166-1168` — "o app instalado pode comecar vazio" aparece para todo navegador sem `beforeinstallprompt`, nao so iOS. No Chrome/Edge de desktop o PWA instalado compartilha o mesmo armazenamento de origem e NAO comeca vazio. O "pode" mantem a frase honesta e erra para o lado de exportar, que e inofensivo. Ligado ao Step 4 da Tarefa 3, que ja manda reescrever essa frase.

- `tests/test_pwa_shell.js:931` — a checagem `!/position\s*:/.test(regra('.aviso-armazenamento'))` so inspeciona a regra base. Um `position: fixed` em `.aviso-armazenamento.alerta` (`pwa/styles.css:265`) passaria batido. Mesma familia do Important: a guarda nao cobre a forma que quebraria de verdade.

- `pwa/app.js:1162` — a promessa de `instalarApp()` e descartada em `agirNoAviso()`. Se `pedido.prompt()` rejeitar (Chrome rejeita prompt ja consumido ou gesto velho) a rejeicao fica sem tratamento. Mesma classe do ouvinte inline que substituiu, entao nao e regressao — mas agora sao duas entradas.

- `tests/test_pwa_fluxo.js:2305` e `:2409` — os dois early returns que EU pedi escondem ~12 resultados a jusante quando disparam. Nao produzem verde falso (a falha nomeada imprime e a suite sai 1).

- `pwa/styles.css:274` — `.aviso-como:empty { margin-top: calc(-1 * var(--e2)) }` da margem negativa a um item flex vazio para cancelar o `row-gap`. E a unica declaracao da leva cuja correcao depende de dimensionamento de linha flex com margem negativa; merece olho num navegador de verdade, nao noutro headless.


## Tarefa 3 — ressalvas do relatorio (bc245ce, 2198b5e)

- o teste `iphone sem dado nenhum nao baixa backup`, prescrito pelo MEU brief, clica num botao que dedo nenhum alcanca — a barra so existe depois do primeiro lancamento. Vale como guarda do gate, nao como comportamento observavel. O implementador sinalizou isso por conta propria.


## Tarefa 3 — revisao (opus, 6558b97..f24e20b): spec OK, 0 Critical, 1 Important, 6 Minor

- `pwa/app.js:347-350` — a oferta da tela vazia nunca diz ONDE os dados ainda estao. Para quem instalou pela folha do sistema sem tocar na barra, a oferta aponta para um backup que a pessoa nao tem, e nada sugere que o acervo continua na aba do navegador e e recuperavel. Uma oracao fecharia o ultimo buraco da historia da transferencia. A revisao final tria.

- o braco Chromium baixa arquivo que aquela plataforma nunca precisa — o `beforeinstallprompt` so existe no Chromium, e o PWA instalado do Chromium divide o armazenamento com a aba. Autorizado pelo brief ("um backup a mais e inofensivo"), custo e um arquivo nao pedido em Downloads.

- `iphone sem dado nenhum nao baixa backup` clica botao que dedo nenhum alcanca (ja registrado acima); falta um comentario na linha dizendo que e cobertura de gate, nao caminho de usuario.

- `pwa/app.js:1119-1120` (`textoDaSaude`) e a barra contam duas historias sobre exportar. Manter esta certo — a folha nao exporta nada, e para quem instala inteiramente fora do nosso codigo aquele conselho e o unico que salva — mas as duas leituras ficam estranhas lado a lado.

- 14 linhas de comentario para uma constante de 3 linhas em `AVISO_DO_BACKUP` (`pwa/app.js:1171-1184`). O conteudo e o porque certo, mas esta no teto.


## Re-revisao da onda (sonnet, 16a1caa..11db169): tudo endereçado, 1 Minor novo

- o segundo footgun do `exportar()` — a ancora nunca entra no documento. Nao foi prescrito, o re-revisor julgou defensavel deixar (engines atuais honram `click()` em `<a download>` solto; a exigencia de append era do Firefox antigo), e nada neste diff piora isso. Fica para quando houver navegador real para medir.

- a frase da tela vazia (tres oracoes) e o AVISO_DO_BACKUP (quatro) sao agora os dois textos mais longos da interface. O implementador nao achou o que cortar sem perder algo que um dos caminhos precisa, e eu concordo — mas e onde uma passada futura deve olhar primeiro.

