# Duas abas — as decisões que tomei durante a execução

**Data:** 27/12/2026  
**Ramo:** `duas-abas` (3f8b7dd..b9cee52)  
**Spec:** `docs/superpowers/specs/2026-12-27-duas-abas-design.md`  
**Plano:** `docs/superpowers/plans/2026-12-27-duas-abas.md`

Extraído do ledger de execução antes de apagá-lo. Cada decisão traz o que
custa se estiver errada, que é o que permite desfazer.

## Decisões (16)

- `recarregar()` entra como função EXPORTADA da T1 — relê e troca o `dados` sem gravar — e a T3 passa a consumi-la por nome — porque o ouvinte sem ela é decorativo, e "relê e redesenha" não tinha caminho de código — se estiver errado, custa uma função de três linhas que ninguém chama.

- o sinalizador de gravação pendente entra no passo 3 da T1, com o comportamento da Decisão 7 escrito por extenso — porque o teste que o prova já estava no plano e o código dele não — se estiver errado, o modo privado volta a perder o lançamento que está na tela.

- `comDadosFrescos(fn)` passa um `semMudanca()` para o corpo, e os dois mutadores hoje condicionais (`apagarGrupo`, `materializarUma`) passam a usá-lo, em vez de gravar incondicionalmente — porque `materializarRecorrencias` roda em toda abertura do app, e gravar à toa ali ecoa na outra aba e acende o aviso de cota sem ninguém ter feito nada — se estiver errado, sobra um callback que dois lugares chamam e ninguém mais.

- aceito o `materializarRecorrencias` embrulhado na T1, fora do escopo dela, e tirei esse pedaço do texto da T2 — porque o laço não funcionava de outro jeito: o `registrar` de dentro relia, `r` passava a apontar para objeto descartado e a conta fixa saía em dobro (16 falhas na bateria) — se estiver errado, a T2 fica menor do que o plano dizia e o diff da T1 maior.

- três dos sete Minor vão para o TEXTO das tarefas seguintes em vez de ficarem adiados — a duplicação do predicado de acervo e o `console.error` sem `finally` para a T2, a guarda de profundidade do `recarregar()` para a T3 — porque os três moram em arquivos que essas tarefas reabrem e cada um tem modo de falha nomeado (o primeiro apaga o acervo se o `migrar()` mudar; o terceiro vira alcançável exatamente quando a T3 liga o ouvinte) — se estiver errado, as duas tarefas ficam um pouco maiores do que o plano dizia.

- aceito que `apagarUltimo` numa aba velha passe a apagar o último GRAVADO, mesmo um que aquela tela nunca mostrou — porque "o último" só é verdade sobre o acervo, e a alternativa (apagar o que a tela velha mostra) exige gravar o retrato velho, que é a perda de dado que esta leva remove; e porque a resposta nomeia valor e categoria do que saiu (`pwa/app.js:664`), então a pessoa vê que não era o que queria. Confirmei que o caminho é alcançável mesmo (`pwa/app.js:654` e a intenção `apagar_ultimo` em `:756`) — se estiver errado, alguém numa aba parada apaga um lançamento feito na outra e relança, sabendo qual era.

- o id reaproveitado entre abas fica como residual, não como conserto — porque `proximoId()` é "maior + 1" e trocar o esquema de id é não-objetivo explícito da spec (é o formato que os backups usam), e o ouvinte da Tarefa 3 encolhe a janela em que uma tela fica velha. Não é regressão: hoje a aba velha destrói o dado da outra de qualquer jeito — se estiver errado, um toque numa linha de tela velha pode acertar o registro novo que herdou aquele id.

- o ⚠️ da revisão é gap REAL e confirmei lendo `pwa/app.js:1384` — `salvarOrcamentos` chama `removerOrcamento(cat)` para todo campo em branco, e o formulário foi desenhado com o acervo de quando abriu, então salvar apaga o orçamento que a outra aba definiu no meio-tempo. Mandei para o TEXTO da Tarefa 3 em vez de abrir rodada de conserto na Tarefa 2 — porque o defeito mora em `pwa/app.js`, que o brief da T2 excluiu de propósito e que a T3 abre justamente para esta classe de problema (tela velha contra dado fresco), e lá ele ganha o mesmo portão de revisão fresca. Não é regressão: hoje o mesmo toque apaga o acervo inteiro — mas o objetivo 2 da spec não está cumprido enquanto isso estiver de pé — se estiver errado, a T3 fica maior e o gap atravessa mais uma revisão antes de fechar.

- o Minor do `preservaOutra` (afirma só a sobrevivência do registro da outra aba, não que a operação da aba velha surtiu efeito) também vai para a T3 — porque é a rede que protege a garantia central da leva e um mutador que procurasse o alvo antes da releitura passaria no teste de hoje — se estiver errado, é um passo a mais numa tarefa que já ficou maior.

- aceito o desvio do brief — o ouvinte chama um `desenhar()` novo em vez de `renderizar()`. O brief estava ERRADO: conferi que `renderizar()` chama `D.materializarRecorrencias(isoHoje())`, que grava, então o ouvinte que eu especifiquei violaria a Decisão 6 da própria spec ("o ouvinte não grava nada") e ecoaria entre as abas. A separação é o conserto certo e o comentário em `pwa/app.js:1884` nomeia o motivo — se estiver errado, há uma função a mais no arquivo e `renderizar()` virou "materializa + desenha".

- a ressalva 2 (só o formulário de orçamentos foi tratado) fica como está — porque varri os `querySelectorAll` de `pwa/app.js` e o `.orc-input` é o ÚNICO que varre campos emitindo apagamento; os outros dois são ícone e estado de chip. Formulário de edição manda um id e campos específicos, e `editar` relê e falha limpo se o id sumiu (Decisão 5) — se estiver errado, algum formulário que eu não imaginei manda apagar com base em tela velha.

- a Critical derruba uma decisão MINHA, do pré-voo — eu escrevi que "chave ausente devolve vazio() (é o que limpar() grava, então ausência só acontece em instalação nova)". Estava errado: `limpar()` de fato grava, mas a ausência também vem de FORA — o despejo de 7 dias do WebKit, que o próprio README:398 documenta, e "limpar dados do site" com o app aberto. Nesses casos o acervo em memória é a última cópia que existe. Entra na onda de conserto — se eu tivesse mantido a decisão, a leva que conserta perda de dado introduziria perda de dado no cenário exato que a leva anterior existiu para tratar.

- a Important (aba congelada nunca se atualiza, porque `storage` é o único gatilho e o evento não é reposto na volta) entra na onda junto — porque o objetivo 3 da spec diz "se atualiza sozinha, sem precisar recarregar", e porque MEU ruling que parkeou o id reaproveitado se apoiava em "o ouvinte encolhe a janela": numa aba congelada ele não encolhe nada, então o apoio do ruling não existia. Em celular a aba de fundo é congelada por padrão — se estiver errado, são dois ouvintes a mais e mais um salto de cache.

- o Minor 5 (os dois leitores discordam sobre string vazia: `!bruto` num, `=== null` no outro) entra na onda também — porque é a MESMA linha da Critical e a assimetria é acidental — se estiver errado, é uma linha a mais no diff.

- o Minor 3 (o botão "Pagar R$ X" promete um total que ele não controla mais) vai para o plano da QUITAÇÃO, não para esta onda — porque a próxima leva reescreve `formPagarFatura` e `confirmarPagamento` inteiros, e é estritamente melhor que a base hoje (a base pagava 100 e destruía a compra da outra aba) — se estiver errado, o botão mente sobre o valor até a próxima leva.

- o Minor 6 (o ramo carrega os desenhos da próxima leva) fica como está — foi de propósito, para que viajem com a mescla em vez de se perderem; é só documentação e nenhum código a referencia.

## Achados adiados de propósito (6)

- Final: minor (deferred): `contar()` nos testes não desembrulha o método que remenda, então `arm4.setItem` fica embrulhado duas vezes (inofensivo na ordem atual).

- Final: minor (deferred): `S.recarregar()` em test_pwa_dados.js:1673 é morto — o `registrar` da linha seguinte relê sozinho.

- Final: minor (deferred): duas checagens fogem da convenção do arquivo (uma sem valor observado no terceiro argumento, outra com três afirmações numa só).

- Final: minor (deferred): nenhum teste exercita `semMudanca()` vindo de chamada aninhada — hoje inalcançável, cobertura e não defeito.

- Task 3: minor (deferred): o caso `d8` entra na transação por um `valueOf` no valor do orçamento — funciona, mas depende de como `definirOrcamento` converte o argumento, então mudança de validação o quebraria por motivo alheio.

- Final: minor (deferred): Minor 4 — a folha de edição aberta é a última saída não guardada do id reaproveitado; `data-criado` no botão Salvar fecharia. Narrow, e o conserto da Important devolve o apoio que o ruling do id tinha.

## Pendências que esta máquina não fecha (3)

- Acceptance (para o parceiro, não fechável nesta máquina): ninguém abriu duas abas num navegador de verdade. A bateria prova a mecânica sobre um localStorage falso.

- Acceptance (para o parceiro): abrir duas abas de verdade. A revisão fechou uma das três dúvidas por leitura — `D.CHAVE` é a mesma constante do `setItem` (dados.js:14 → :244 → :1037), então o portão do ouvinte não pode ter typo. Sobram: se a janela do PWA e a aba compartilham partição no aparelho alvo, e o comportamento de aba congelada.

- Achado de ENQUADRAMENTO da spec, para o parceiro: o README:401 diz que instalar no iPhone NÃO leva o localStorage junto — ou seja, no iOS a janela do PWA e a aba são acervos separados, e a frase da spec "com o PWA instalado ao lado da aba, são duas abas por construção" exagera o alcance ali. O defeito de manchete (duas abas do navegador, e o PWA de desktop que o README diz compartilhar) continua de pé e é o que esta leva conserta.
