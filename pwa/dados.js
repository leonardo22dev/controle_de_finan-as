/* Camada de dados do PWA: armazenamento + consultas. Nenhum DOM aqui.
 *
 * Espelha app/db.py + app/lancamentos.py do núcleo Python. A separação existe
 * por dois motivos: a interface fica testável em node (tests/test_pwa_dados.js),
 * e as regras de fatura/parcela ficam num lugar só em vez de espalhadas pela
 * renderização.
 *
 * Dinheiro é SEMPRE inteiro em centavos. Nenhum float é guardado.
 */

(function (window) {
  'use strict';

  const CHAVE = 'financebot.dados.v1';   // a chave não muda: é onde os dados
                                         // dos aparelhos atuais já estão.
  const VERSAO = 3;
  const TIPOS_CONTA = ['corrente', 'dinheiro', 'poupanca', 'cartao'];

  /* Ordem em que as categorias aparecem na grade quando não há histórico para
     ordenar — e critério de desempate quando há. Da mais provável para a menos,
     pelo uso cotidiano. */
  const ORDEM_PADRAO = [
    'mercado', 'alimentacao', 'transporte', 'moradia', 'saude', 'lazer',
    'compras', 'assinaturas', 'educacao', 'servicos', 'outros',
  ];

  const R = window.Regras;

  const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

  /* ----------------------------------------------------- saneamento --- */

  /* Backup editado à mão, truncado ou vindo de outra versão entra por uma
     porta só: migrar(). Uma filosofia só para os quatro arrays, a mesma que as
     fixas já seguiam — nenhum registro é apagado (substituir() grava na hora e
     a perda não teria volta), preenche-se o que falta e tem padrão, e o que
     está presente e não serve é pulado na hora de usar.
     Só sai o que nem objeto é, porque não há o que guardar.

     Onde um campo PRESENTE é reescrito, o motivo é sempre o mesmo: deixá-lo
     como veio quebraria registro ALHEIO. Texto que não é texto derruba o
     `localeCompare` da ordenação e leva junto a lista inteira; valor que não é
     inteiro vira NaN dentro de uma soma e envenena o mês todo. Campo inválido
     que só inutiliza o próprio registro — o dia de uma fixa, por exemplo —
     continua ficando como veio. */
  const texto = (v) => (typeof v === 'string' ? v.trim() : '');
  // Só dígitos: Number('99.00') daria 99 centavos, todo mês, sem aviso.
  const numero = (v) => (typeof v === 'string' && /^\d+$/.test(v)
    ? Number(v) : v);
  // Dinheiro entra em soma: o que não é inteiro de centavos vale zero.
  const centavos = (v) => (Number.isInteger(numero(v)) ? numero(v) : 0);
  const registro = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  // Id que não aponta para nada: ausente, nulo e vazio são o mesmo caso.
  const semId = (v) => v === null || v === undefined || v === '';

  /* ------------------------------------------------------------- datas --- */

  function paraData(iso) {
    const [a, m, d] = iso.split('-').map(Number);
    return new Date(a, m - 1, d);          // local, nunca UTC: 'T00:00Z' volta
  }                                        // um dia atrás em fuso negativo.

  function paraIso(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  /* --------------------------------------------------------- a fábrica --- */

  function criarDados(armazenamento) {
    /* A chave já esteve gravada? Chave ausente numa instalação nova é acervo
       vazio; ausente depois de ter estado lá é alguém que apagou por fora (o
       WebKit depois de 7 dias, "limpar dados do site"), e aí a memória é a
       última cópia. O app nunca remove a chave: "Apagar tudo" grava o vazio.
       Declarada antes de `dados` porque carregar() a marca — abaixo, o acesso
       estouraria dentro do try dele e o acervo abriria vazio. */
    let chaveExistia = false;
    let dados = carregar();
    /* Chamado quando o armazenamento recusa a escrita (modo privado, cota
       cheia). A interface liga o aviso aqui; em teste fica em silêncio. */
    const ouvintes = { aoFalharSalvar: null };
    let profundidade = 0;            // transações abertas (ver comDadosFrescos)
    let gravacaoPendente = false;    // há mudança que só existe na memória

    function vazio() {
      return { versao: VERSAO, lancamentos: [], contas: [], orcamentos: [],
        recorrencias: [] };
    }

    /* inicioEm e ultimaCompetencia ficam como vieram: inventar qualquer um dos
       dois lançaria meses que talvez já estejam pagos. */
    function sanearRecorrencias(lista) {
      /* Mesmo motivo do id do lançamento: o id é a única alça da fixa. Duas sem
         id respondem ao mesmo String(undefined), então a folha desenha
         data-fixa="undefined" nas duas e remover uma remove a outra — e o
         lançamento sai com recorrenciaId null, sem a marca "fixa" e sem ficar
         fora da grade de categorias. Único dentro da lista basta: toda busca de
         recorrência é por array. */
      let proximo = lista.reduce(
        (max, r) => Math.max(max, (registro(r) && Number(r.id)) || 0), 0,
      ) + 1;

      return lista
        .filter(registro)
        .map((r) => ({
          ...r,                       // primeiro: registro inteiro sai idêntico
          id: semId(r.id) ? proximo++ : r.id,
          tipo: 'gasto',              // fixa é sempre gasto
          valorCentavos: numero(r.valorCentavos),
          diaDoMes: numero(r.diaDoMes),
          contaId: r.contaId ?? null,
          fimEm: r.fimEm ?? null,
          ativa: r.ativa ?? true,     // ausente não é pausada
          ultimaCompetencia: r.ultimaCompetencia ?? null,
          categoria: texto(r.categoria) || 'outros',
          descricao: texto(r.descricao) || 'sem descrição',
        }));
    }

    /* contas() filtra por `arquivada` e ordena chamando localeCompare em
       `nome` e em `tipo`: um null ali derruba a tela inicial inteira, e um
       nome ausente derruba ou não conforme a POSIÇÃO do registro no array —
       pane latente, que aparece quando a pessoa cria a próxima conta.
       O tipo ausente vira 'corrente' porque é o único sem regra própria:
       inventar 'cartao' arrastaria fechamento, vencimento e fatura. */
    function sanearContas(lista) {
      return lista
        .filter(registro)
        .map((c) => ({
          ...c,                       // primeiro: registro inteiro sai idêntico
          // String vazia num <option value=""> é igual à opção "sem conta", e
          // a conta sairia escolhida como "sem conta", calada. Virando null,
          // as guardas que o app já tem a recusam em voz alta.
          id: c.id === '' ? null : c.id,
          arquivada: c.arquivada ?? false,
          nome: texto(c.nome) || 'conta sem nome',
          tipo: texto(c.tipo) || 'corrente',
          // Sem isto, saldoConta() devolve undefined e a tela mostra R$ NaN,NaN.
          saldoInicialCentavos: centavos(c.saldoInicialCentavos),
        }));
    }

    /* O acervo inteiro passa por aqui, inclusive no atalho da v3 — que é o
       formato que este app EXPORTA, logo o caminho provável de restauração.
       Um null aqui é perda total: no v1/v2 migrar() estoura, carregar() cai em
       vazio() e o histórico some em silêncio; no v3 ele atravessa até o
       armazenamento e mata o app na abertura seguinte, dentro de total(). */
    function sanearLancamentos(lista) {
      /* Id ausente é preenchido porque ele é a única alça da linha: dois sem
         id respondem ao mesmo String(undefined), e o toque numa linha apagaria
         a outra — o defeito que proximoId() existe para impedir. Basta ser
         único dentro da lista, já que toda busca é por array. */
      let proximo = lista.reduce(
        (max, l) => Math.max(max, (registro(l) && Number(l.id)) || 0), 0,
      ) + 1;

      return lista
        .filter(registro)
        .map((l) => ({
          ...l,                       // primeiro: registro inteiro sai idêntico
          id: semId(l.id) ? proximo++ : l.id,
          // Sem tipo, a linha apareceria na lista e sumiria do total: dois
          // números discordando na mesma tela. O sinal da linha já é o de gasto.
          tipo: texto(l.tipo) || 'gasto',
          /* Data ausente fica vazia, e assim o registro não cai em período
             nenhum: inventar uma data poria dinheiro num mês a que ele não
             pertence. Formato errado fica como veio — é texto e ordena. */
          data: texto(l.data),
          valorCentavos: centavos(l.valorCentavos),
          categoria: texto(l.categoria) || 'outros',
          descricao: texto(l.descricao) || 'sem descrição',
          contaId: l.contaId ?? null,
          contaDestinoId: l.contaDestinoId ?? null,
          /* Texto porque faturasEmAberto() e renderFaturas() ordenam por
             localeCompare nele: um {} aqui derruba o cartão de faturas inteiro
             e, no atalho da v3, mata a abertura seguinte. Degradar para "sem
             fatura" é a degradação que o arquivo já nomeia — a compra continua
             contando no mês e pendurada no saldo do cartão. */
          faturaEm: typeof l.faturaEm === 'string' ? l.faturaEm : null,
          parcelaGrupo: l.parcelaGrupo ?? null,
          parcelaNum: l.parcelaNum ?? null,
          parcelaTotal: l.parcelaTotal ?? null,
          recorrenciaId: l.recorrenciaId ?? null,
        }));
    }

    /* orcamentos() também ordena por localeCompare, e situacaoOrcamento() cai
       junto — ou seja, um null aqui apaga a tela inicial pelo mesmo caminho.
       Fechar os três arrays de uma vez é o que faz este saneamento valer por
       construção, em vez de por enumeração. */
    function sanearOrcamentos(lista) {
      return lista
        .filter(registro)
        .map((o) => ({
          ...o,
          categoria: texto(o.categoria) || 'outros',
          limiteCentavos: centavos(o.limiteCentavos),
        }));
    }

    /* O que conta como acervo, num lugar só: migrar() zera o que não passa
       aqui, e relerOuManter() precisa recusar exatamente o mesmo, senão gravaria
       o vazio por cima. */
    function ehAcervo(d) {
      return !!d && Array.isArray(d.lancamentos);
    }

    /* Migração v1/v2 -> v3: a v2 trouxe `contas` e os campos de
       conta/fatura/parcela; a v3, `recorrencias` e `recorrenciaId`. Sem isso,
       quem já usa o app perderia o histórico ao atualizar.
       Um acervo que já é v3 não é remigrado, mas os quatro arrays dele passam
       pelo saneamento — e é por isso que os saneadores preenchem os campos da
       v3 (`recorrenciaId` e companhia) em vez de a migração fazê-lo à parte. */
    function migrar(d) {
      if (!ehAcervo(d)) return vazio();
      if (d.versao === VERSAO && Array.isArray(d.contas)
          && Array.isArray(d.orcamentos) && Array.isArray(d.recorrencias)) {
        // Backup atual também passa pelo saneamento: é o formato que se importa.
        d.recorrencias = sanearRecorrencias(d.recorrencias);
        d.contas = sanearContas(d.contas);
        d.orcamentos = sanearOrcamentos(d.orcamentos);
        d.lancamentos = sanearLancamentos(d.lancamentos);
        return d;
      }

      return {
        versao: VERSAO,
        contas: Array.isArray(d.contas) ? sanearContas(d.contas) : [],
        orcamentos: Array.isArray(d.orcamentos)
          ? sanearOrcamentos(d.orcamentos) : [],
        recorrencias: Array.isArray(d.recorrencias)
          ? sanearRecorrencias(d.recorrencias) : [],
        lancamentos: sanearLancamentos(d.lancamentos),
      };
    }

    function carregar() {
      try {
        const bruto = armazenamento.getItem(CHAVE);
        if (!bruto) return vazio();
        chaveExistia = true;
        return migrar(JSON.parse(bruto));
      } catch (e) {
        // Dado corrompido não pode impedir o app de abrir.
        console.error('dados ilegíveis, começando do zero', e);
        return vazio();
      }
    }

    function salvar() {
      try {
        armazenamento.setItem(CHAVE, JSON.stringify(dados));
        gravacaoPendente = false;
        chaveExistia = true;
        return true;
      } catch (e) {
        gravacaoPendente = true;
        // Cota cheia ou modo privado. Avisar é da interface; aqui só não
        // deixamos a exceção subir e derrubar a operação inteira.
        if (ouvintes.aoFalharSalvar) ouvintes.aoFalharSalvar(e);
        return false;
      }
    }

    /* O leitor das gravações. Não serve o carregar(): devolver vazio() numa
       leitura ruim está certo na abertura, mas aqui apagaria o acervo da
       memória e a gravação seguinte escreveria o vazio por cima dele. Na
       dúvida, fica o que já temos. */
    function relerOuManter() {
      try {
        const bruto = armazenamento.getItem(CHAVE);
        /* String vazia conta como ausente, igual no carregar(): não há acervo
           nela. O que decide é se já houve um. */
        if (!bruto) return chaveExistia ? dados : vazio();
        chaveExistia = true;
        const lido = JSON.parse(bruto);
        // JSON válido que não é acervo também é ilegível: migrar() o zeraria.
        if (!ehAcervo(lido)) return dados;
        return migrar(lido);
      } catch (e) {
        console.error('releitura falhou, mantendo o que está na memória', e);
        return dados;
      }
    }

    /* Traz para a memória o que outra aba gravou, sem gravar nada. Com mudança
       presa na memória (cota cheia, modo privado) não relê: jogaria fora o que
       a pessoa acabou de lançar. */
    function recarregar() {
      // Público: chamado no meio de uma transação, trocaria o `dados` debaixo
      // de quem está gravando.
      if (profundidade > 0) return dados;
      if (!gravacaoPendente) dados = relerOuManter();
      return dados;
    }

    /* Toda operação que grava passa por aqui: relê, valida e muda sobre o
       estado fresco, grava. Sem isso, a aba aberta há mais tempo escreveria o
       acervo velho por cima do que a outra lançou.

       Reentrante porque uma operação chama outra (pagarFatura usa transferir):
       reler no meio trocaria o `dados` debaixo de quem está fora. Só a de fora
       relê e grava. `semMudanca()` poupa a gravação quando nada mudou; vindo de
       uma aninhada é ignorado, porque quem sabe do todo é a de fora.

       Síncrono de ponta a ponta: um await aqui reabriria a janela. */
    function comDadosFrescos(fn) {
      if (profundidade > 0) return fn(() => {});

      recarregar();
      let mudou = true;
      profundidade++;
      try {
        const resultado = fn(() => { mudou = false; });
        if (mudou) salvar();
        return resultado;
      } finally {
        profundidade--;
      }
    }

    /* Id sequencial a partir do maior já usado. O app antigo usava
       Date.now()+aleatório, que colide ao criar 12 parcelas no mesmo
       milissegundo — e id repetido faz o toque apagar o lançamento errado. */
    function proximoId() {
      const ids = [
        ...dados.lancamentos.map((l) => Number(l.id) || 0),
        ...dados.contas.map((c) => (c && Number(c.id)) || 0),  // null do backup
        ...dados.recorrencias.map((r) => Number(r.id) || 0),
      ];
      return (ids.length ? Math.max(...ids) : 0) + 1;
    }

    /* ------------------------------------------------------- contas --- */

    function contas(incluirArquivadas) {
      return dados.contas
        .filter((c) => incluirArquivadas || !c.arquivada)
        .sort((a, b) => (a.tipo === b.tipo
          ? a.nome.localeCompare(b.nome, 'pt-BR')
          : a.tipo.localeCompare(b.tipo)));
    }

    function obterConta(id) {
      // `c &&`: um null vindo de backup não pode derrubar toda busca de conta.
      return dados.contas.find((c) => c && String(c.id) === String(id));
    }

    function criarConta(dados_conta) {
      return comDadosFrescos(() => {
        const nome = (dados_conta.nome || '').trim();
        const tipo = dados_conta.tipo;

        if (!nome) throw new Error('a conta precisa de um nome');
        if (!TIPOS_CONTA.includes(tipo)) {
          throw new Error(`tipo de conta inválido: ${tipo}. Use um de ${TIPOS_CONTA.join(', ')}`);
        }
        if (dados.contas.some((c) => c.nome.toLowerCase() === nome.toLowerCase())) {
          throw new Error(`já existe uma conta chamada ${nome}`);
        }

        const fechamento = dados_conta.diaFechamento ?? null;
        const vencimento = dados_conta.diaVencimento ?? null;

        for (const [rotulo, dia] of [['fechamento', fechamento], ['vencimento', vencimento]]) {
          if (dia !== null && (!Number.isInteger(dia) || dia < 1 || dia > 31)) {
            throw new Error(`dia de ${rotulo} precisa ser um número de 1 a 31`);
          }
        }
        // Cartão sem fechamento e vencimento não tem como saber em que fatura a
        // compra cai — e esse é o único motivo de existir o tipo "cartao".
        if (tipo === 'cartao' && (fechamento === null || vencimento === null)) {
          throw new Error('cartão de crédito exige dia de fechamento e de vencimento');
        }

        const conta = {
          id: proximoId(),
          nome,
          tipo,
          saldoInicialCentavos: Number(dados_conta.saldoInicialCentavos) || 0,
          diaFechamento: fechamento,
          diaVencimento: vencimento,
          limiteCentavos: dados_conta.limiteCentavos ?? null,
          arquivada: false,
          criadoEm: new Date().toISOString(),
        };
        dados.contas.push(conta);
        return conta.id;
      });
    }

    function arquivarConta(id) {
      return comDadosFrescos((semMudanca) => {
        const c = obterConta(id);
        if (!c) { semMudanca(); return false; }
        c.arquivada = true;
        return true;
      });
    }

    /* Traduz a dica do interpretador ('cartao', 'dinheiro', 'Nubank') num id.
       Com mais de um cartão pega o primeiro: resolver ambiguidade exigiria
       perguntar de volta, e quem tem dois cartões escreve o nome. */
    function resolverConta(dica) {
      if (!dica) return null;
      const ativas = contas();
      if (!ativas.length) return null;

      const porTipo = ativas.find((c) => c.tipo === dica);
      if (porTipo) return porTipo.id;

      const alvo = String(dica).trim().toLowerCase();
      const porNome = ativas.find((c) => c.nome.toLowerCase().includes(alvo));
      return porNome ? porNome.id : null;
    }

    /* --------------------------------------------------- lançamentos --- */

    function obterLancamento(id) {
      return dados.lancamentos.find((l) => String(l.id) === String(id));
    }

    /* Cria o lançamento (ou as parcelas dele) e devolve os ids criados.
       Em cartão, cada parcela cai na fatura do seu mês e a competência anda
       junto: sem isso, R$ 2.400 em 12x apareceria inteiro no mês da compra. */
    function registrar(entrada) {
      return comDadosFrescos(() => {
        const valor = Number(entrada.valorCentavos);
        if (!Number.isInteger(valor) || valor <= 0) {
          throw new Error('o valor precisa ser um inteiro de centavos maior que zero');
        }

        const parcelas = Math.max(1, Number(entrada.parcelas) || 1);
        const contaId = entrada.contaId ?? null;
        const conta = contaId === null ? null : obterConta(contaId);
        if (contaId !== null && !conta) {
          throw new Error(`conta ${contaId} não existe`);
        }

        const ehCartao = !!conta && conta.tipo === 'cartao';
        const valores = R.dividirParcelas(valor, parcelas);
        const grupo = parcelas > 1
          ? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
          : null;

        const base = paraData(entrada.data);
        const ids = [];

        for (let i = 0; i < valores.length; i++) {
          const competencia = R.somarMesesData(base, i);
          const faturaEm = ehCartao
            ? paraIso(R.vencimentoDaFatura(competencia, conta.diaFechamento, conta.diaVencimento))
            : null;

          const l = {
            id: proximoId() + i,     // +i: proximoId() só reconta após o push
            tipo: entrada.tipo,
            valorCentavos: valores[i],
            categoria: entrada.categoria || 'outros',
            descricao: (entrada.descricao || '').trim() || 'sem descrição',
            data: paraIso(competencia),
            contaId,
            contaDestinoId: null,
            faturaEm,
            parcelaGrupo: grupo,
            parcelaNum: parcelas > 1 ? i + 1 : null,
            parcelaTotal: parcelas > 1 ? parcelas : null,
            recorrenciaId: entrada.recorrenciaId ?? null,
            criadoEm: new Date().toISOString(),
          };
          dados.lancamentos.push(l);
          ids.push(l.id);
        }

        return ids;
      });
    }

    /* Move dinheiro entre contas. Uma linha só, com origem e destino — não duas
       espelhadas: assim apagar e corrigir funcionam como unidade.
       Transferência não é gasto nem receita, e todo relatório filtra por tipo,
       então ela nunca polui o resumo por categoria nem o orçamento. */
    function transferir(entrada) {
      return comDadosFrescos(() => {
        const valor = Number(entrada.valorCentavos);
        if (!Number.isInteger(valor) || valor <= 0) {
          throw new Error('o valor da transferência precisa ser maior que zero');
        }
        if (String(entrada.origemId) === String(entrada.destinoId)) {
          throw new Error('origem e destino não podem ser a mesma conta');
        }
        for (const id of [entrada.origemId, entrada.destinoId]) {
          if (!obterConta(id)) throw new Error(`conta ${id} não existe`);
        }

        const l = {
          id: proximoId(),
          tipo: 'transferencia',
          valorCentavos: valor,
          categoria: 'transferencia',
          descricao: entrada.descricao || 'transferência',
          data: entrada.data,
          contaId: entrada.origemId,
          contaDestinoId: entrada.destinoId,
          faturaEm: entrada.faturaEm ?? null,
          parcelaGrupo: null,
          parcelaNum: null,
          parcelaTotal: null,
          recorrenciaId: null,
          criadoEm: new Date().toISOString(),
        };
        dados.lancamentos.push(l);
        return l.id;
      });
    }

    function apagarId(id) {
      return comDadosFrescos((semMudanca) => {
        const i = dados.lancamentos.findIndex((l) => String(l.id) === String(id));
        if (i < 0) { semMudanca(); return null; }
        const [removido] = dados.lancamentos.splice(i, 1);
        return removido;
      });
    }

    function apagarUltimo() {
      return comDadosFrescos((semMudanca) => {
        const l = dados.lancamentos.pop();
        if (!l) { semMudanca(); return null; }
        return l;
      });
    }

    /* Apagar uma parcela de doze deixaria onze órfãs e um total errado nos
       meses seguintes — por isso o grupo sai junto. */
    function apagarGrupo(grupo) {
      return comDadosFrescos((semMudanca) => {
        const antes = dados.lancamentos.length;
        dados.lancamentos = dados.lancamentos.filter((l) => l.parcelaGrupo !== grupo);
        const saíram = antes - dados.lancamentos.length;
        if (!saíram) semMudanca();
        return saíram;
      });
    }

    /* Corrige um lançamento. Chave ausente não mexe; presente com null limpa
       (diferente do Python, onde None é "não mexe": aqui "sem conta" é um
       estado que a pessoa pode escolher). Tudo é conferido antes da primeira
       escrita, para uma recusa não deixar metade dos campos gravados. */
    function editar(id, campos) {
      return comDadosFrescos(() => {
        const l = obterLancamento(id);
        if (!l) throw new Error(`lançamento ${id} não existe`);

        /* O pagamento de fatura é achado por faturaEm, e a origem dele não é
           cartão: recalcular zeraria o campo e a fatura voltaria a ficar aberta. */
        if (l.tipo === 'transferencia') {
          throw new Error('transferência não pode ser editada: apague e lance de novo');
        }
        // Mexer numa parcela só faria a soma do grupo divergir do total comprado.
        const mexeNaFatura = 'valorCentavos' in campos || 'data' in campos
          || 'contaId' in campos;
        if (l.parcelaGrupo && mexeNaFatura) {
          throw new Error('numa parcela só dá para mudar descrição e categoria');
        }
        /* faturaPaga() não olha o valor: mudar uma compra já quitada deixaria a
           fatura "paga" com outro total. O `l.faturaEm` é necessário porque
           transferência comum também tem faturaEm null. */
        if (l.tipo === 'gasto' && l.faturaEm && faturaPaga(l.contaId, l.faturaEm)
            && mexeNaFatura) {
          throw new Error('a fatura já foi paga: só dá para mudar descrição e categoria');
        }

        const novos = {};
        if ('valorCentavos' in campos) {
          const valor = campos.valorCentavos;
          if (!Number.isInteger(valor) || valor <= 0) {
            throw new Error('o valor precisa ser um inteiro de centavos maior que zero');
          }
          novos.valorCentavos = valor;
        }
        if ('categoria' in campos) novos.categoria = campos.categoria || 'outros';
        if ('descricao' in campos) {
          novos.descricao = (campos.descricao || '').trim() || 'sem descrição';
        }
        // Lançamento sem data não existe: aqui null não tem o que limpar.
        if ('data' in campos) {
          if (typeof campos.data !== 'string' || !DATA_ISO.test(campos.data)) {
            throw new Error(`data inválida: ${campos.data}. Use AAAA-MM-DD`);
          }
          novos.data = campos.data;
        }
        if ('contaId' in campos) {
          if (campos.contaId !== null && !obterConta(campos.contaId)) {
            throw new Error(`conta ${campos.contaId} não existe`);
          }
          novos.contaId = campos.contaId;
        }

        // Data ou conta novas podem mudar a compra de fatura, ou tirá-la de todas.
        if ('data' in campos || 'contaId' in campos) {
          const conta = obterConta('contaId' in novos ? novos.contaId : l.contaId);
          novos.faturaEm = conta && conta.tipo === 'cartao'
            ? paraIso(R.vencimentoDaFatura(
              paraData('data' in novos ? novos.data : l.data),
              conta.diaFechamento, conta.diaVencimento))
            : null;
          // Nem entrar: a compra ficaria dada como paga sem o dinheiro ter saído.
          if (l.tipo === 'gasto' && novos.faturaEm
              && faturaPaga(conta.id, novos.faturaEm)) {
            throw new Error(`a fatura de ${novos.faturaEm} já foi paga`);
          }
        }

        Object.assign(l, novos);
        return l;
      });
    }

    /* ------------------------------------------------ contas fixas --- */

    /* Espelha o ORDER BY de app/db.py: por dia do mês, depois descrição. */
    function recorrencias(incluirPausadas) {
      return dados.recorrencias
        .filter((r) => incluirPausadas || r.ativa)
        .sort((a, b) => (a.diaDoMes === b.diaDoMes
          ? a.descricao.localeCompare(b.descricao, 'pt-BR')
          : a.diaDoMes - b.diaDoMes));
    }

    function obterRecorrencia(id) {
      return dados.recorrencias.find((r) => String(r.id) === String(id));
    }

    function criarRecorrencia(entrada) {
      return comDadosFrescos(() => {
        // Sem Number(): '100' viraria valor válido sem ninguém perceber.
        const valor = entrada.valorCentavos;
        if (!Number.isInteger(valor) || valor <= 0) {
          throw new Error('o valor precisa ser um inteiro de centavos maior que zero');
        }
        const dia = entrada.diaDoMes;
        if (!Number.isInteger(dia) || dia < 1 || dia > 31) {
          throw new Error('o dia do mês precisa ser um número de 1 a 31');
        }
        const contaId = entrada.contaId ?? null;
        if (contaId !== null && !obterConta(contaId)) {
          throw new Error(`conta ${contaId} não existe`);
        }

        const r = {
          id: proximoId(),
          tipo: 'gasto',
          valorCentavos: valor,
          categoria: entrada.categoria || 'outros',
          descricao: (entrada.descricao || '').trim() || 'sem descrição',
          contaId,
          diaDoMes: dia,
          inicioEm: entrada.inicioEm,
          fimEm: entrada.fimEm ?? null,
          ativa: true,
          // Quem cria pode informar que o mês corrente já foi lançado à mão.
          ultimaCompetencia: entrada.ultimaCompetencia ?? null,
          criadoEm: new Date().toISOString(),
        };
        dados.recorrencias.push(r);
        return r.id;
      });
    }

    /* Com `ativa` verdadeiro, retoma: pausa que não se desfaz seria remoção. */
    function pausarRecorrencia(id, ativa = false) {
      return comDadosFrescos((semMudanca) => {
        const r = obterRecorrencia(id);
        if (!r) { semMudanca(); return false; }
        r.ativa = ativa;
        return true;
      });
    }

    /* Os lançamentos já gerados ficam: o dinheiro saiu de verdade. */
    function removerRecorrencia(id) {
      return comDadosFrescos((semMudanca) => {
        const i = dados.recorrencias.findIndex((r) => String(r.id) === String(id));
        if (i < 0) { semMudanca(); return false; }
        dados.recorrencias.splice(i, 1);
        return true;
      });
    }

    /* Lança o que uma fixa tem de pendente, acumulando os ids em `criados`. */
    function materializarUma(r, ate, criados) {
      const ateAno = Number(ate.slice(0, 4));
      const ateMes = Number(ate.slice(5, 7));

      /* substituir() não valida o que vem do backup. Fixa sem início, valor ou
         dia aproveitáveis é pulada, sem lançar nem consertar. */
      const { valorCentavos: valor, diaDoMes: dia } = r;
      if (!DATA_ISO.test(r.inicioEm)
          || !Number.isInteger(valor) || valor <= 0
          || !Number.isInteger(dia) || dia < 1 || dia > 31) return;

      let ano;
      let mes;
      if (r.ultimaCompetencia) {
        [ano, mes] = r.ultimaCompetencia.split('-').map(Number);
        [ano, mes] = R.somarMeses(ano, mes, 1);
      } else {
        ano = Number(r.inicioEm.slice(0, 4));
        mes = Number(r.inicioEm.slice(5, 7));
      }

      /* Conta que não existe (backup) vira "sem conta": pular mataria a conta
         fixa todo mês, e perder só a atribuição é o mal menor. */
      const conta = obterConta(r.contaId);
      const contaId = conta ? r.contaId : null;

      /* A fatura daquele mês pode já estar quitada — quem paga no dia 15 uma
         fatura que fechou no dia 10 fica nessa situação o mês inteiro. Lançar
         dentro dela deixaria o valor devido numa fatura marcada como paga, sem
         botão de Pagar em lugar nenhum, e faturaPaga() não olha o total.
         `editar()` recusa esse mesmo movimento; aqui ele aconteceria sozinho na
         abertura do app, então a saída é a MESMA degradação nomeada do contaId
         pendurado: sai sem conta. A conta continua visível, o mês continua
         certo e nenhuma fatura é inflada — perde-se só a atribuição ao cartão
         naquele mês. Mexer em faturaPaga() seria redesenhar a quitação. */
      const emFaturaPaga = (vence) => conta && conta.tipo === 'cartao'
        && faturaPaga(conta.id, paraIso(R.vencimentoDaFatura(
          paraData(vence), conta.diaFechamento, conta.diaVencimento)));

      while (ano < ateAno || (ano === ateAno && mes <= ateMes)) {
        const vence = paraIso(new Date(ano, mes - 1, R.diaValido(ano, mes, r.diaDoMes)));

        // Ainda não chegou o dia: não lança adiantado.
        if (vence > ate) break;
        // Passou da data de término: a recorrência acabou.
        if (r.fimEm && vence > r.fimEm) break;

        /* A competência é anotada junto com o lançamento, na mesma transação:
           os dois vão na mesma escrita. Salvos em separado, uma recusa do
           armazenamento entre os dois (cota cheia) deixaria o aluguel gravado
           sem a anotação, e ele sairia de novo. */
        const anterior = r.ultimaCompetencia;
        r.ultimaCompetencia = `${ano}-${String(mes).padStart(2, '0')}`;

        if (vence >= r.inicioEm) {
          try {
            criados.push(...registrar({
              tipo: 'gasto',
              valorCentavos: r.valorCentavos,
              categoria: r.categoria,
              descricao: r.descricao,
              data: vence,
              contaId: emFaturaPaga(vence) ? null : contaId,
              recorrenciaId: r.id,
            }));
          } catch (e) {
            r.ultimaCompetencia = anterior;   // nada foi lançado
            throw e;
          }
        }

        [ano, mes] = R.somarMeses(ano, mes, 1);
      }
    }

    /* Cria os lançamentos das contas fixas que já venceram até `ate`
       (AAAA-MM-DD) e devolve os ids. Espelha materializar_recorrencias em
       app/lancamentos.py.

       Idempotente por construção: o que se guarda é a última COMPETÊNCIA
       (AAAA-MM) materializada, nunca a última data. A execução seguinte começa
       no mês depois dela, então rodar de novo não acha nada pendente e o
       aluguel não é lançado em dobro. */
    function materializarRecorrencias(ate) {
      // `ate` vem do nosso código, não de backup: forma errada tem de gritar.
      if (typeof ate !== 'string' || !DATA_ISO.test(ate)) {
        throw new Error(`data inválida: ${ate}. Use AAAA-MM-DD`);
      }
      /* Uma transação só para o laço inteiro: o registrar() de dentro não pode
         reler, senão `r` passaria a apontar para um objeto descartado e a marca
         de competência se perderia — o aluguel sairia em dobro. */
      return comDadosFrescos((semMudanca) => {
        const criados = [];
        const marcas = () => dados.recorrencias.map((r) => r.ultimaCompetencia).join();
        const antes = marcas();

        for (const r of recorrencias()) {
          // Um registro ruim não pode impedir os outros de saírem.
          try {
            materializarUma(r, ate, criados);
          } catch (e) {
            console.error(`conta fixa ${r.id} não pôde ser lançada`, e);
          }
        }

        // Mês pulado sem lançar também avança a marca, e precisa ser gravado.
        // Sem marca nova, gravar à toa em toda abertura acordaria a outra aba.
        if (marcas() === antes) semMudanca();
        return criados;
      });
    }

    /* ------------------------------------------------------ consultas --- */

    const noIntervalo = (l, i, f) => l.data >= i && l.data <= f;

    function total(tipo, i, f, categoria) {
      return dados.lancamentos
        .filter((l) => l.tipo === tipo && noIntervalo(l, i, f)
          && (!categoria || l.categoria === categoria))
        .reduce((s, l) => s + l.valorCentavos, 0);
    }

    function porCategoria(tipo, i, f) {
      const mapa = new Map();
      for (const l of dados.lancamentos) {
        if (l.tipo !== tipo || !noIntervalo(l, i, f)) continue;
        const at = mapa.get(l.categoria) || { total: 0, qtd: 0 };
        at.total += l.valorCentavos;
        at.qtd += 1;
        mapa.set(l.categoria, at);
      }
      return [...mapa.entries()]
        .map(([categoria, v]) => ({ categoria, ...v }))
        .sort((a, b) => b.total - a.total);
    }

    function doIntervalo(i, f) {
      return dados.lancamentos
        .filter((l) => noIntervalo(l, i, f))
        .sort((a, b) => (a.data === b.data ? b.id - a.id : b.data.localeCompare(a.data)));
    }

    /* Saldo da conta: inicial + receitas + transferências recebidas
       − despesas − transferências enviadas.
       Em cartão o resultado é NEGATIVO: é a dívida em aberto. Pagar a fatura é
       uma transferência PARA o cartão, que empurra o saldo de volta a zero —
       por isso a mesma fórmula serve para os dois casos. */
    function saldoConta(id) {
      const conta = obterConta(id);
      if (!conta) throw new Error(`conta ${id} não existe`);

      let saldo = conta.saldoInicialCentavos;
      for (const l of dados.lancamentos) {
        const daConta = String(l.contaId) === String(id);
        const paraConta = String(l.contaDestinoId) === String(id);

        if (l.tipo === 'receita' && daConta) saldo += l.valorCentavos;
        else if (l.tipo === 'gasto' && daConta) saldo -= l.valorCentavos;
        else if (l.tipo === 'transferencia') {
          if (daConta) saldo -= l.valorCentavos;
          if (paraConta) saldo += l.valorCentavos;
        }
      }
      return saldo;
    }

    /* Soma das COMPRAS da fatura — o pagamento dela não entra nesta conta. */
    function totalFatura(contaId, faturaEm) {
      return itensFatura(contaId, faturaEm)
        .reduce((s, l) => s + l.valorCentavos, 0);
    }

    function itensFatura(contaId, faturaEm) {
      return dados.lancamentos
        .filter((l) => l.tipo === 'gasto'
          && String(l.contaId) === String(contaId)
          && l.faturaEm === faturaEm)
        .sort((a, b) => (a.data === b.data ? a.id - b.id : a.data.localeCompare(b.data)));
    }

    /* Pagamento é a transferência PARA o cartão com a mesma data de vencimento —
       é assim que ele fica amarrado à fatura que quita, e não a um mês
       qualquer. Soma todos porque dá para pagar em pedaços. */
    function pagoDaFatura(contaId, faturaEm) {
      return dados.lancamentos
        .filter((l) => l.tipo === 'transferencia'
          && String(l.contaDestinoId) === String(contaId)
          && l.faturaEm === faturaEm)
        .reduce((s, l) => s + l.valorCentavos, 0);
    }

    /* Pagar a mais não vira troco: sem o max, a tela mostraria dívida negativa. */
    function restanteDaFatura(contaId, faturaEm) {
      return Math.max(0, totalFatura(contaId, faturaEm) - pagoDaFatura(contaId, faturaEm));
    }

    /* Paga é quando o dinheiro cobre, não quando existe um pagamento qualquer.
       O total > 0 importa: "coberta" com total zero não afirma nada, e uma
       fatura sem compra passaria por paga. */
    function faturaPaga(contaId, faturaEm) {
      const total = totalFatura(contaId, faturaEm);
      return total > 0 && pagoDaFatura(contaId, faturaEm) >= total;
    }

    function faturasEmAberto(contaId) {
      const mapa = new Map();
      for (const l of dados.lancamentos) {
        if (l.tipo !== 'gasto') continue;
        if (String(l.contaId) !== String(contaId)) continue;
        if (!l.faturaEm) continue;
        const at = mapa.get(l.faturaEm) || { total: 0, qtd: 0 };
        at.total += l.valorCentavos;
        at.qtd += 1;
        mapa.set(l.faturaEm, at);
      }
      /* `total` segue sendo o das compras; o que falta vai num campo à parte,
         para quem já lê `total` não mudar de sentido calado. */
      return [...mapa.entries()]
        .map(([faturaEm, v]) => ({
          faturaEm, ...v, restante: restanteDaFatura(contaId, faturaEm),
        }))
        .filter((f) => f.restante > 0)
        .sort((a, b) => a.faturaEm.localeCompare(b.faturaEm));
    }

    /* Quita uma fatura. Pagar NÃO é despesa nova: as compras já foram lançadas
       nas suas categorias; se o pagamento virasse gasto, contaria em dobro. */
    function pagarFatura(cartaoId, origemId, faturaEm, data, valorCentavos) {
      return comDadosFrescos(() => {
        const cartao = obterConta(cartaoId);
        if (!cartao) throw new Error('cartão não encontrado');
        if (cartao.tipo !== 'cartao') {
          throw new Error(`a conta ${cartao.nome} não é um cartão de crédito`);
        }
        // Sem nada faltando, outro pagamento tiraria dinheiro sem quitar nada.
        if (faturaPaga(cartaoId, faturaEm)) {
          throw new Error(`a fatura de ${faturaEm} já foi paga`);
        }
        if (totalFatura(cartaoId, faturaEm) <= 0) {
          throw new Error(`não há fatura com vencimento em ${faturaEm} para pagar`);
        }

        // ?? e não ||: zero informado tem de ser recusado, não virar o restante.
        return transferir({
          valorCentavos: valorCentavos ?? restanteDaFatura(cartaoId, faturaEm),
          origemId,
          destinoId: cartaoId,
          data,
          descricao: `pagamento da fatura de ${faturaEm}`,
          faturaEm,
        });
      });
    }

    /* Categorias de despesa na ordem em que a grade deve mostrá-las: as mais
       usadas no período primeiro, desempate pela ordem fixa. Devolve sempre as
       11, para que a grade nunca nasça vazia nem esconda categoria.

       Conta FREQUÊNCIA, não valor: quem compra no mercado uma vez por mês e
       almoça fora toda semana quer "alimentação" na frente, mesmo que o
       mercado custe mais. A grade serve ao toque, não ao relatório. */
    function categoriasMaisUsadas(inicio, fim) {
      const contagem = new Map();
      for (const l of dados.lancamentos) {
        if (l.tipo !== 'gasto') continue;      // transferência e receita fora
        // Conta fixa sai sozinha: não é toque, e não pode empurrar para trás
        // o que a pessoa digita todo dia.
        if (l.recorrenciaId) continue;
        if (!noIntervalo(l, inicio, fim)) continue;
        contagem.set(l.categoria, (contagem.get(l.categoria) || 0) + 1);
      }

      return [...ORDEM_PADRAO].sort((a, b) => {
        const qa = contagem.get(a) || 0;
        const qb = contagem.get(b) || 0;
        if (qa !== qb) return qb - qa;
        return ORDEM_PADRAO.indexOf(a) - ORDEM_PADRAO.indexOf(b);
      });
    }

    /* ----------------------------------------------------- orçamento --- */

    /* A partir de quanto a pessoa precisa ser avisada. 80% é cedo o bastante
       para dar tempo de mudar de comportamento no mês, e tarde o bastante
       para não virar ruído todo começo de mês. */
    const LIMIAR_ALERTA = 0.8;

    function orcamentos() {
      return [...dados.orcamentos]
        .sort((a, b) => a.categoria.localeCompare(b.categoria, 'pt-BR'));
    }

    function definirOrcamento(categoria, limiteCentavos) {
      return comDadosFrescos(() => {
        const limite = Number(limiteCentavos);
        if (!Number.isInteger(limite) || limite <= 0) {
          throw new Error('o limite do orçamento precisa ser maior que zero');
        }
        const existente = dados.orcamentos.find((o) => o.categoria === categoria);
        if (existente) existente.limiteCentavos = limite;
        else dados.orcamentos.push({ categoria, limiteCentavos: limite });
      });
    }

    function removerOrcamento(categoria) {
      return comDadosFrescos((semMudanca) => {
        const antes = dados.orcamentos.length;
        dados.orcamentos = dados.orcamentos.filter((o) => o.categoria !== categoria);
        const saiu = dados.orcamentos.length !== antes;
        if (!saiu) semMudanca();
        return saiu;
      });
    }

    /* Como está cada orçamento no período. Só aparecem categorias com limite
       definido — o resto não tem com o que comparar. Transferência nunca
       entra: `total` filtra por tipo 'gasto'. */
    function situacaoOrcamento(inicio, fim) {
      return orcamentos()
        .map((o) => {
          const limite = o.limiteCentavos;
          const gasto = total('gasto', inicio, fim, o.categoria);
          const fracao = limite ? gasto / limite : 0;
          return {
            categoria: o.categoria,
            limite,
            gasto,
            restante: limite - gasto,
            fracao,
            alerta: fracao >= LIMIAR_ALERTA,
            estourou: gasto > limite,
          };
        })
        .sort((a, b) => b.fracao - a.fracao);
    }

    /* ------------------------------------------------- estado / backup --- */

    function estado() {
      return dados;
    }

    /* Estas duas ganham de propósito: a releitura é descartada e o acervo novo
       vai por cima. Quem protege o resultado é a aba velha, que relê antes de
       mexer e por isso não regrava o antigo. */
    function substituir(novo) {
      return comDadosFrescos(() => {
        dados = migrar(novo);
        return dados;
      });
    }

    function limpar() {
      return comDadosFrescos(() => {
        dados = vazio();
      });
    }

    return {
      // contas
      contas, obterConta, criarConta, arquivarConta, resolverConta, saldoConta,
      // fixas
      recorrencias, obterRecorrencia, criarRecorrencia, pausarRecorrencia, removerRecorrencia,
      materializarRecorrencias,
      // lançamentos
      registrar, transferir, obterLancamento, apagarId, apagarUltimo, apagarGrupo, editar,
      // consultas
      total, porCategoria, doIntervalo, categoriasMaisUsadas, ORDEM_PADRAO,
      // cartão
      totalFatura, itensFatura, pagoDaFatura, restanteDaFatura, faturaPaga, faturasEmAberto,
      pagarFatura,
      // orçamento
      orcamentos, definirOrcamento, removerOrcamento, situacaoOrcamento,
      // estado
      estado, recarregar, substituir, limpar,
      // a interface filtra o evento `storage` por ela
      CHAVE,
      // interface liga o aviso de "não consegui salvar" aqui
      ouvintes,
      TIPOS_CONTA,
    };
  }

  window.criarDados = criarDados;
  if (window.localStorage) window.Dados = criarDados(window.localStorage);
}(typeof window === 'undefined' ? globalThis : window));
