# Quitação por valor — as decisões que tomei durante a execução

**Data:** 28/12/2026  
**Ramo:** `quitacao-por-valor` (86d6881..4324038, 11 commits)  
**Spec:** `docs/superpowers/specs/2026-12-27-quitacao-por-valor-design.md`  
**Plano:** `docs/superpowers/plans/2026-12-27-quitacao-por-valor.md`

Extraído do ledger de execução antes de apagá-lo. Cada decisão traz o que
custa se estiver errada, que é o que permite desfazer.

## Decisões (20)

- reescrevo TODAS as referencias de linha do plano para esta arvore, e onde o titulo do teste e mais estavel que o numero, troco numero por titulo — a leva das duas abas deslocou pwa/dados.js em ~90 linhas e task-brief extrai o texto do plano literalmente, entao o implementador iria para o lugar errado — custa, se eu errar, um implementador editando a funcao errada ou gastando turnos cacando.

- restricao global nova — todo mutador de pwa/dados.js fica DENTRO de comDadosFrescos e nenhum passa a chamar salvar() direto; o teste e `grep -n "salvar()" pwa/dados.js` continuar dando exatamente dois resultados (a definicao e a chamada dentro do embrulho) — a T1 reabre pagarFatura e a T3 reabre editar e materializarUma, que a leva das duas abas acabou de embrulhar, e o plano foi escrito antes disso — custa, se eu errar, reintroduzir a sobrescrita entre abas que a leva anterior consertou.

- restricao global nova — pagoDaFatura e restanteDaFatura sao CONSULTAS e nao entram em comDadosFrescos — embrulhar uma leitura faria uma leitura gravar, ecoando para a outra aba — custa, se eu errar, o aviso de cota acendendo sozinho e gravacao em cada desenho de tela.

- a linha de base passa a ser 2077 checagens em 86d6881, medida nesta arvore, no lugar de "2004 mais o que as duas abas somarem" — custa, se eu errar, nao perceber um teste que sumiu.

- a T1 tem dez casos, nao oito; escrevo "Dez casos" — custa, se eu errar, um implementador parando no oitavo e deixando "pagar com valor informado" e "valor zero ou negativo" sem teste, que sao justamente os dois que seguram o espelho.

- a T3 passa a dizer que "fatura paga: valor, data e conta travados" RACHA — a direcao "aumentar o valor" vira "agora reabre" e as outras tres continuam recusadas — e que "fatura paga: descricao e categoria gravam" nao e tocado — custa, se eu errar, o implementador apagar uma recusa que a propria Decisao 4 manda manter, abrindo o caminho de tirar dinheiro de fatura coberta.

- a T4 troca a ordem — o passo 3 passa a ser so o campo e o passo 4 so a guarda do total velho, porque a guarda pressupoe o campo existindo — custa, se eu errar, dois passos brigando pelo mesmo arquivo e um implementador refazendo trabalho.

- a T2 ganha uma checagem em tests/test_pwa_fluxo.js de que o cartao de fatura parcialmente paga nomeia o restante, porque o passo 4 muda string de interface que nenhum teste cobre — custa, se eu errar, exatamente o defeito que a revisao do ramo anterior achou (o botao prometendo um total que ele nao controla): string de interface sem teste. O texto do bot em app/brain.py fica coberto so pela bateria Python ja existente, por o WhatsApp estar adiado por decisao do parceiro.

- as ressalvas 1 e 3 (ate a T2 o Python ainda esconde fatura parcialmente paga enquanto o PWA ja lista; ate a T3 fatura parcialmente paga aceita edicao e conta fixa) ficam como estao, sem conserto nesta tarefa — sao estado intermediario entre tarefas do mesmo ramo, nada e publicado no meio, e as duas direcoes vao para o lado CERTO quando a tarefa dona chegar (a T2 alinha o Python, e a T3 era pra tirar aquelas guardas de qualquer jeito) — custa, se eu errar, um ramo que so faz sentido inteiro, que e o que ele ja e.

- a ressalva 2 (o botao "Pagar R$ X" mostra o total e agora paga o restante) ja era da Tarefa 4, mas o texto dela falava do total velho vindo da outra aba, nao do pagamento parcial; escrevi a diferenca no passo 1 da T4 com o exemplo dos R$ 200 de R$ 500 — custa, se eu errar, o implementador da T4 ler "quanto vai sair" como "o total" e deixar o botao mentindo, que e exatamente o defeito que a revisao do ramo anterior achou.

- os dois comentarios "nao olha o valor" que ficaram velhos estao dentro dos blocos que a T3 remove ou reescreve, entao nao abro conserto separado — confiro depois da T3 com grep em vez de confiar — custa, se eu errar, comentario mentindo sobre a regra, que e o tipo de coisa que faz a proxima pessoa reabrir uma decisao ja tomada.

- aceito a saida do brief em pwa/app.js (o campo de valor destrava na fatura coberta, data e conta seguem travadas, e o texto da trava acompanha) — sem ela "aumentar reabre" ficaria inalcancavel pelo app, que e o proprio entregavel da tarefa; passa por escaparAtributo como manda a casa — custa, se eu errar, interface divergindo da regra de dados, que e o defeito que esta leva inteira existe para consertar.

- a ressalva 3 (README:517 diz "numa compra de fatura ja paga, so da para mudar descricao e categoria", que virou falso) vai para o passo do README da Tarefa 4, junto da contagem e da linha sobre fatura que reaparece — custa, se eu errar, documentacao afirmando uma recusa que nao existe mais.

- o buraco do APAGAR (apagar a compra de uma fatura paga deixa o pagamento orfao: total 0, pago 50000, e a fatura fora da lista) fica FORA desta leva. Provei contra a main em 86d6881 com sonda diferencial: la tambem e ACEITO e tambem some da lista, entao nao e regressao deste ramo — ja existia. Consertar exige uma decisao de desenho que eu nao tenho (recusar o apagar? apagar o pagamento junto? avisar e deixar passar?), e decisao de desenho e conversa com o parceiro, nao rodada de conserto. Vai para ele como proximo item a desenhar. Custa, se eu errar: um defeito real seguir de pe mais um tempo — mas ele ja esta de pe hoje e o ramo nao o piora (na verdade faturaPaga para de MENTIR ali: era true, agora e false).

- o espelho Python do guarda NOVO entra nesta leva, em rodada 2 da T3, ampliando a lista de arquivos da tarefa para app/lancamentos.py. O editar do Python nunca teve guarda de fatura paga (confirmei: fatura_paga so e chamado em lancamentos.py:150, dentro de pagar_fatura), entao a assimetria antiga nao e minha para consertar — mas "o pago nunca passa do devido" e comportamento NOVO que este ramo inventou, e a restricao global que eu mesmo escrevi neste plano diz que comportamento novo ganha teste nas duas metades. Regra de seguranca de dinheiro morando numa metade so e exatamente a deriva que a bateria espelhada existe para pegar, e a tese deste ramo inteiro e que as duas metades concordem sobre o que "paga" quer dizer. Custa, se eu errar: trabalho a mais num ramo que ja cresceu, num lado que o parceiro despriorizou.

- emendei eu a Decisao 4 da spec e o passo do README do plano, em ad490b7, em vez de mandar para rodada 3 — spec e plano sao artefato do controlador, nao entregavel do implementador, e o achado e justamente que o texto aprovado descreve guarda mais fraca que a implementada. A emenda esta marcada com data e com a sonda que a motivou, e diz explicitamente que voltar para a versao por cobertura reabre o buraco, porque o risco nomeado pelo revisor e alguem "simplificar" a guarda no futuro. ATENCAO: isto muda um documento que o parceiro aprovou — mais estrito do que ele aprovou, na direcao do anti-objetivo 3 da propria spec. Vai na mensagem final em destaque. Custa, se eu errar: uma regra mais apertada do que o parceiro pediu, que ele pode afrouxar lendo a emenda.

- aceito a DISCORDANCIA do revisor sobre o rotulo de grupo falso em tests/test_pwa_fluxo.js:2104, que eu tinha adiado como Minor. O argumento dele e melhor que o meu: a propria regra do plano ("titulo velho mente, renomeie") era vinculante, a Tarefa 4 ja consertou a frase IDENTICA no README, e e o ultimo artefato da arvore que ainda afirma pelo nome uma regra que este ramo apagou. Entra na onda. Custa, se eu errar: uma troca de string sem risco nenhum.

- ampliei a onda de consertos para incluir os quatro itens que o revisor classificou como "ship, mas conserte no primeiro follow-up" (T3-1, T4-2, T2-1, T3-4) em vez de deixar para um ramo depois — sao quatro mudancas de uma linha em arquivo de teste, tres delas da MESMA classe (checagem que nao consegue falhar pelo motivo que o nome dela diz), e o proprio revisor recomendou junta-las numa passada so; faze-la agora custa um despacho, faze-la depois custa um ramo. Custa, se eu errar: onda de conserto maior que o minimo, em arquivo de teste.

- consertei eu mesmo os dois achados de documento (as ancoras da Decisao 4 apontando para guardas que nao existem mais, e a emenda que podia ser lida como invariante global quando apagarId/apagarGrupo seguem sem guarda), em 2c97430 — spec e artefato do controlador, nao entregavel do implementador. Custa, se eu errar: texto de desenho que eu mesmo escrevi errado de novo.

- nao abro segunda onda de conserto pelos dois Minor acima — o processo so permite uma, a mensagem imprecisa nao tem caminho de usuario que a alcance, e o editar do bot e observacao fora do escopo da onda. Vao para o parceiro decidir. Custa, se eu errar: duas asperezas conhecidas seguindo para a main, ambas sem efeito em dinheiro.

## Achados adiados de propósito (17)

- Final: minor (deferred): tests/test_pwa_dados.js:330 le lista(c)[0].total sem guarda de tamanho — se a lista regredir para vazia a suite estoura com TypeError em vez de reportar a falha pelo nome. O lado Python ja tem a guarda. Nao entra em ciclo de conserto por ser Minor; vai para o parceiro decidir.

- Final: minor (deferred): o helper `passa` do bloco "paga a mais" em tests/test_pwa_dados.js engole o motivo (qualquer throw passa por guarda funcionando); o espelho Python do MESMO caso confere a mensagem, entao o lado JS esta menos rigoroso que o proprio espelho.

- Final: minor (deferred): testarEditarFaturaPaga carrega quatro idiomas de try/catch diferentes mais um helper nao usado; um so resolveria.

- Final: minor (deferred): o rotulo de grupo "compra de fatura ja paga: so descricao e categoria" em tests/test_pwa_fluxo.js ficou falso (aumentar passa a poder) — e a propria regra do brief ("titulo velho mente, renomeie") um nivel acima.

- Final: minor (deferred): testarMaterializar perdeu "o gasto continua contando no mes", que NAO era sobre a recusa removida, e o relatorio nao revelou a perda.

- Final: minor (deferred): pwa/app.js re-deriva a condicao de parcela em valorTravado em vez de a trava dizer que campos ela tranca; uma terceira razao de trava deixaria o valor aberto em silencio.

- Final: minor (deferred): a folha usa faturaPaga para dica e trava, mas a guarda usa "pago passaria do devido" — em fatura reaberta a pessoa so descobre a regra ao salvar e falhar.

- Final: minor (deferred): "conta fixa cai no cartao mesmo com a fatura coberta" junta tres asserts num checar so, e o detalhe impresso nao mostra a contagem.

- Final: minor (deferred): "mover para fatura paga agora reabre" e seguido de abrirLinha, que e assert implicito e estoura a suite em vez de falhar pelo nome.

- Final: minor (deferred): a comparacao de conta coage para String no PWA e nao coage no Python; identico nos caminhos tipados, divergente se id de texto chegar.

- Final: minor (deferred): o comentario novo nao cita "anti-objetivo 3" como o passo 3 pedia, e a copia Python explica so o lado da recusa.

- Final: minor (deferred): redesenharPagamento assume que a conta escolhida ainda existe; se a outra aba arquivar todas as contas nao-cartao com a folha aberta, $('#pagar-origem').value estoura com TypeError (nada e pago).

- Final: minor (deferred): "a folha e redesenhada com a cifra nova" nao prende a prosa — o includes('R$ 650,00') ja e satisfeito pelo rotulo do botao no mesmo HTML.

- Final: minor (deferred): campo e botao podem divergir em entrada torta ("1234.5" le como 1.234,00), que e a regra de leitura do app inteiro e nao desta tarefa; o botao e o pagamento nunca divergem.

- Final: minor (deferred): pagamento a mais passa sem aviso — segue a decisao 6 da spec (excedente nao e modelado) e o botao mostra a cifra antes do toque, mas um zero a mais tira dinheiro que nao volta. Decisao de produto, para o parceiro.

- Final: minor (deferred): para 100.5 as duas metades dizem "precisa ser maior que zero", o que e falso para essa entrada. A onda espelhou a mensagem do PWA porque foi isso que eu mandei, e os dois testes novos prendem essa redacao. Nenhum caminho de usuario chega la. Se reescrever, mude as duas metades e os dois testes juntos, p.ex. "precisa ser um numero inteiro de centavos maior que zero".

- Final: minor (deferred): app/lancamentos.py:270 — o editar do bot ainda checa so valor_centavos <= 0, entao a mesma classe de float nao e recusada ali; a re-revisao nao tracou se algum chamador consegue passar float. Fora do escopo da onda.

## Pendências que esta máquina não fecha (1)

- Acceptance (para o parceiro, nao fechavel nesta maquina): a folha de pagamento nunca foi aberta em navegador de verdade, so no DOM falso — digitar no campo, o rotulo do botao acompanhando, e o redesenho de duas abas.
