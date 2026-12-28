/* Armazenamento local + interface. Nada sai do aparelho. */

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/* Cor fixa por CATEGORIA — nunca por posição no ranking. Se a cor seguisse a
   ordem, filtrar ou mudar de mês repintaria as categorias e quem aprendeu
   "mercado é laranja" seria enganado.
   São 8 slots validados; as três categorias menos frequentes usam o cinza
   neutro, e o nome sempre aparece escrito ao lado. */
const CORES_CAT = {
  alimentacao: 'var(--s1)', mercado: 'var(--s2)', transporte: 'var(--s3)',
  moradia: 'var(--s4)', saude: 'var(--s5)', compras: 'var(--s6)',
  lazer: 'var(--s7)', assinaturas: 'var(--s8)',
  educacao: 'var(--s-outros)', servicos: 'var(--s-outros)', outros: 'var(--s-outros)',
};
const ORDEM_SLOT = Object.keys(CORES_CAT);
/* Categorias sem cor própria. Nunca viram segmento sozinhas: se duas delas
   aparecessem na barra, ficariam dois cinzas colados e indistinguíveis.
   Elas se somam ao bucket "Outros" — e continuam listadas pelo nome abaixo. */
const SEM_SLOT = new Set(['educacao', 'servicos', 'outros']);
const MAX_SEGMENTOS = 6;   // composição de relance: nunca mais que isso

/* ------------------------------------------------------------ persistência */

/* Armazenamento e consultas moram em dados.js, testado em node. Aqui ficou só
   a interface. A separação é o que permite ter bateria de teste para fatura,
   parcela e saldo sem precisar de navegador. */
const D = window.Dados;

/* dados.js nunca deixa a exceção subir (modo privado do Safari, cota cheia);
   avisar o usuário é papel da interface. */
D.ouvintes.aoFalharSalvar = () => {
  alert('Não consegui salvar — o armazenamento do navegador está cheio ou '
    + 'bloqueado. Exporte seus dados pelo menu e apague lançamentos antigos.');
};

const total = (tipo, i, f, categoria) => D.total(tipo, i, f, categoria);
const porCategoria = (tipo, i, f) => D.porCategoria(tipo, i, f);
const doIntervalo = (i, f) => D.doIntervalo(i, f);

/* -------------------------------------------------------------- formatação */

function brl(centavos) {
  const sinal = centavos < 0 ? '-' : '';
  const abs = Math.abs(centavos);
  const milhar = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sinal}R$ ${milhar},${String(abs % 100).padStart(2, '0')}`;
}

const paraCentavos = (v) => Math.round(v * 100);
// O caminho de volta: centavos como se digitam num campo de valor, sem "R$".
const emCampo = (centavos) => (centavos / 100).toFixed(2).replace('.', ',');

function iso(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const isoHoje = () => iso(new Date());

/* '17 de abril' — e '17 de abril de 2027' quando o ano não é o corrente.
   Sem o ano, um parcelamento feito em dezembro mostra 'vence 17 de janeiro' e
   a pessoa entende 'daqui a um mês'. O ano só aparece quando muda. */
function dataExtenso(s) {
  const [a, m, d] = s.split('-').map(Number);
  const texto = `${d} de ${MESES[m - 1]}`;
  return a === new Date().getFullYear() ? texto : `${texto} de ${a}`;
}

function diaCompleto(s) {
  const [a, m, d] = s.split('-').map(Number);
  const dt = new Date(a, m - 1, d);
  if (s === isoHoje()) return 'Hoje';
  const ontem = new Date(); ontem.setDate(ontem.getDate() - 1);
  if (s === iso(ontem)) return 'Ontem';
  return `${d} de ${MESES[m - 1]} · ${DIAS[dt.getDay()]}`;
}

function escapar(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

/* ------------------------------------------------------------------ mês --- */

const agora = new Date();
let mesVisivel = { ano: agora.getFullYear(), mes: agora.getMonth() };

function intervaloVisivel() {
  const ini = new Date(mesVisivel.ano, mesVisivel.mes, 1);
  const fim = new Date(mesVisivel.ano, mesVisivel.mes + 1, 0);
  return [iso(ini), iso(fim)];
}

const ehMesCorrente = () =>
  mesVisivel.ano === agora.getFullYear() && mesVisivel.mes === agora.getMonth();

function moverMes(delta) {
  const d = new Date(mesVisivel.ano, mesVisivel.mes + delta, 1);
  mesVisivel = { ano: d.getFullYear(), mes: d.getMonth() };
  renderizar();
}

/* As consultas vivem em dados.js — ver os apelidos no topo. */

/* ------------------------------------------------------------ renderização */

const $ = (s) => document.querySelector(s);

function renderResumo() {
  const [i, f] = intervaloVisivel();
  const despesas = total('gasto', i, f);
  const receitas = total('receita', i, f);
  $('#saldo-valor').textContent = brl(receitas - despesas);
  $('#pill-receitas').textContent = brl(receitas);
  $('#pill-despesas').textContent = brl(despesas);
}

/* Composição: barra empilhada horizontal (forma indicada para parte-do-todo
   com nomes longos) + linhas ranqueadas com nome, valor e %. As linhas são a
   "table view": todo valor é legível sem depender da cor. */
function renderCategorias() {
  const [i, f] = intervaloVisivel();
  const linhas = porCategoria('gasto', i, f);
  const alvo = $('#categorias-conteudo');

  if (!linhas.length) {
    alvo.innerHTML = '<div class="vazio">Nenhuma despesa neste mês.</div>';
    return;
  }

  const soma = linhas.reduce((s, l) => s + l.total, 0);

  // Só categorias com cor própria viram segmento, no máximo 5; todo o resto
  // (as sem cor + a cauda) soma num único "Outros" cinza. As linhas abaixo
  // continuam mostrando cada categoria pelo nome, valor e %.
  const comCor = linhas.filter((l) => !SEM_SLOT.has(l.categoria));
  const segmentos = comCor.slice(0, MAX_SEGMENTOS - 1).map((l) => ({ ...l }));

  const resto = [...comCor.slice(MAX_SEGMENTOS - 1),
                 ...linhas.filter((l) => SEM_SLOT.has(l.categoria))];
  if (resto.length) {
    segmentos.push({
      categoria: 'outros',
      total: resto.reduce((s, l) => s + l.total, 0),
      qtd: resto.reduce((s, l) => s + l.qtd, 0),
    });
  }
  // Ordena por slot (não por valor): mantém a adjacência que foi validada
  // para daltonismo e evita que a barra se reorganize a cada lançamento.
  segmentos.sort((a, b) => ORDEM_SLOT.indexOf(a.categoria) - ORDEM_SLOT.indexOf(b.categoria));

  const descricao = segmentos
    .map((s) => `${Parser.ROTULOS[s.categoria]} ${Math.round((s.total / soma) * 100)}%`)
    .join(', ');

  let html = `
    <div class="total-linha">
      <span class="total-valor">${brl(soma)}</span>
      <span class="total-nota">${linhas.length} categoria${linhas.length === 1 ? '' : 's'}</span>
    </div>
    <div class="barra-comp" role="img" aria-label="Composição das despesas: ${escapar(descricao)}">`;

  for (const s of segmentos) {
    const pct = (s.total / soma) * 100;
    html += `<span style="flex:${s.total};background:${CORES_CAT[s.categoria] || 'var(--s-outros)'}"
                   title="${escapar(Parser.ROTULOS[s.categoria])} ${pct.toFixed(0)}%"></span>`;
  }
  html += '</div><div class="linhas-cat">';

  for (const l of linhas) {
    const pct = (l.total / soma) * 100;
    html += `
      <div class="linha-cat">
        <span class="ponto" style="background:${CORES_CAT[l.categoria] || 'var(--s-outros)'}"></span>
        <span>
          <span class="cat-nome">${escapar(Parser.ROTULOS[l.categoria] || l.categoria)}</span>
          <span class="cat-qtd">· ${l.qtd}x</span>
        </span>
        <span class="cat-num">
          <span class="cat-valor">${brl(l.total)}</span>
          <span class="cat-pct">${pct.toFixed(1).replace('.', ',')}%</span>
        </span>
      </div>`;
  }

  alvo.innerHTML = html + '</div>';
}

/* ------------------------------------------------- contas, fatura, orçamento */

function renderContas() {
  const alvo = $('#card-contas');
  const contas = D.contas();

  // Sem conta cadastrada o cartão inteiro some: não adianta ocupar a tela com
  // uma lista vazia de algo que a pessoa talvez nem vá usar.
  if (!contas.length) { alvo.hidden = true; return; }
  alvo.hidden = false;

  let html = '';
  let disponivel = 0;
  for (const c of contas) {
    const saldo = D.saldoConta(c.id);
    const ehCartao = c.tipo === 'cartao';
    if (!ehCartao) disponivel += saldo;
    const valor = ehCartao ? -saldo : saldo;
    const icone = ehCartao ? 'cartao' : (c.tipo === 'dinheiro' ? 'dinheiro' : 'corrente');
    const nota = ehCartao
      ? (valor > 0 ? 'fatura em aberto' : 'sem dívida')
      : TIPO_ROTULO[c.tipo];

    html += `
      <div class="conta-linha">
        <span class="conta-icone" aria-hidden="true">${Icones.svg(icone)}</span>
        <span>
          <span class="conta-nome">${escapar(c.nome)}</span><br>
          <span class="conta-tipo">${escapar(nota)}</span>
        </span>
        <span class="conta-valor ${ehCartao && valor > 0 ? 'devendo' : ''}">${brl(valor)}</span>
      </div>`;
  }

  html += `<div class="conta-total">Disponível (fora o cartão)
             <strong>${brl(disponivel)}</strong></div>`;
  $('#contas-conteudo').innerHTML = html;
}

/* Só com pagamento parcial: "faltam R$ 500 de R$ 500" é ruído. */
function faltaPagar(f) {
  return f.restante < f.total ? ` · faltam ${brl(f.restante)}` : '';
}

function renderFaturas() {
  const alvo = $('#card-faturas');
  const cartoes = D.contas().filter((c) => c.tipo === 'cartao');
  const linhas = [];

  for (const c of cartoes) {
    for (const f of D.faturasEmAberto(c.id)) {
      linhas.push({ conta: c, ...f });
    }
  }
  if (!linhas.length) { alvo.hidden = true; return; }
  alvo.hidden = false;

  linhas.sort((a, b) => a.faturaEm.localeCompare(b.faturaEm));

  let html = '';
  for (const l of linhas) {
    html += `
      <div class="fatura-linha">
        <span>
          <span class="fatura-cartao">${escapar(l.conta.nome)}</span><br>
          <span class="fatura-venc">vence ${dataExtenso(l.faturaEm)} ·
            ${l.qtd} compra${l.qtd === 1 ? '' : 's'}${faltaPagar(l)}</span>
        </span>
        <span class="fatura-valor">${brl(l.total)}</span>
        <button class="btn-pagar" data-cartao="${escaparAtributo(l.conta.id)}"
                data-fatura="${escaparAtributo(l.faturaEm)}">Pagar</button>
      </div>`;
  }
  $('#faturas-conteudo').innerHTML = html;
}

function renderOrcamento() {
  const alvo = $('#card-orcamento');
  const [i, f] = intervaloVisivel();
  const situacao = D.situacaoOrcamento(i, f);

  if (!situacao.length) { alvo.hidden = true; return; }
  alvo.hidden = false;

  let html = '';
  for (const s of situacao) {
    const estado = s.estourou ? 'estourou' : (s.alerta ? 'alerta' : 'ok');
    const pct = Math.min(s.fracao, 1) * 100;
    html += `
      <div class="orc-linha">
        <div class="orc-topo">
          <span class="orc-nome">${escapar(Parser.ROTULOS[s.categoria] || s.categoria)}</span>
          <span class="orc-num">${brl(s.gasto)} <span class="orc-de">de ${brl(s.limite)}</span></span>
        </div>
        <div class="orc-trilho" role="img"
             aria-label="${Math.round(s.fracao * 100)}% do orçamento usado">
          <span class="orc-barra ${estado}" style="width:${pct}%"></span>
        </div>
        <div class="orc-nota ${estado}">${s.estourou
          ? `estourou em ${brl(-s.restante)}`
          : `restam ${brl(s.restante)}`}</div>
      </div>`;
  }
  $('#orcamento-conteudo').innerHTML = html;
}

/* O ícone de um lançamento. Categoria que o conjunto não desenha cai no
   neutro, nunca em buraco. */
const iconeDe = (categoria) => (Icones.tem(categoria) ? categoria : 'outros');

/* Ícone + texto, o arranjo de toda resposta que antes começava com emoji.
   `texto` já vem como HTML: quem chama escapa o que veio do usuário. */
function selo(nome, texto) {
  return `<span class="selo">${Icones.svg(nome, 18)}`
    + `<span class="selo-texto">${texto}</span></span>`;
}

/* Como a pessoa lê a natureza do lançamento. Transferência não tem chave em
   ROTULOS — é tipo, não categoria —, e por isso precisa do caso próprio: sem
   ele, a confirmação de apagar mostrava o slug cru "transferencia". */
const rotuloDe = (l) => (l.tipo === 'transferencia'
  ? 'Transferência' : (Parser.ROTULOS[l.categoria] || l.categoria));

function itemLancamento(l) {
  const ehTransferencia = l.tipo === 'transferencia';
  const nome = rotuloDe(l);
  const icone = Icones.svg(ehTransferencia ? 'transferencia' : iconeDe(l.categoria));
  const sinal = l.tipo === 'receita' ? '+' : (ehTransferencia ? '' : '−');

  // Marcas que explicam de onde veio o lançamento sem abrir nada.
  let marcas = '';
  if (l.parcelaNum) {
    marcas += `<span class="marca">${l.parcelaNum}/${l.parcelaTotal}</span>`;
  }
  /* Quem paga adiantado, lança à mão e cadastra a fixa no mesmo mês fica com
     duas linhas iguais no dia do vencimento. Sem esta marca não há como saber
     qual das duas o app criou sozinho — e é essa a que se apaga. */
  if (l.recorrenciaId) marcas += '<span class="marca">fixa</span>';
  if (l.contaId !== null && l.contaId !== undefined) {
    const c = D.obterConta(l.contaId);
    if (c) marcas += `<span class="marca">${escapar(c.nome)}</span>`;
  }

  return `
    <button class="lanc" data-id="${escaparAtributo(l.id)}">
      <span class="lanc-icone" aria-hidden="true">${icone}</span>
      <span class="lanc-txt">
        <span class="lanc-desc">${escapar(l.descricao)}</span><br>
        <span class="lanc-cat">${escapar(nome)}${marcas}</span>
      </span>
      <span class="lanc-valor ${l.tipo === 'receita' ? 'entra' : ''}">${sinal} ${brl(l.valorCentavos)}</span>
    </button>`;
}

function renderRecentes() {
  const [i, f] = intervaloVisivel();
  const itens = doIntervalo(i, f).slice(0, 5);
  if (itens.length) {
    $('#recentes-conteudo').innerHTML = itens.map(itemLancamento).join('');
    return;
  }
  /* A oferta de importar é ADITIVA: o convite de começar do zero continua
     sendo a ação principal, porque todo mundo instala com o acervo vazio na
     primeira vez — e ali "restaure o backup" sugeriria que está faltando
     alguma coisa. Dois portões: só no app instalado, que é onde a instalação
     pode ter deixado o `localStorage` para trás, e só com o acervo INTEIRO
     vazio, porque num mês vazio de quem já tem lançamento a oferta mentiria.

     O texto diz ONDE procurar os dados, e não só "escolha um arquivo": quem
     instalou pela folha de compartilhamento do iOS nunca passou pela barra e
     não tem arquivo nenhum para escolher. Sem esta frase, o seletor sozinho é
     beco sem saída e o acervo fica na aba do Safari correndo o relógio de 7
     dias — adivinhar o caminho de volta é exatamente o que esta tela existe
     para evitar.

     "PODEM ainda estar lá", nunca "ainda estão": é o mesmo relógio de 7 dias
     que faz esta tela existir, e quem a abre no oitavo dia vai achar a aba
     antiga vazia. Prometer o que não se pode conferir é o defeito que esta
     leva passou três revisões consertando, e seria estranho reintroduzi-lo
     justamente na frase que consertou o último. Daí também o "não deixe para
     depois": a urgência aqui não é retórica, o relógio está correndo mesmo.

     "Importar dados" é o nome que o item de menu e o AVISO_DO_BACKUP usam.
     Dois nomes para a mesma ação seriam mais uma coisa a adivinhar. */
  const oferta = jaInstalado() && !temLancamentos()
    ? '<p class="vazio-nota">Já usava pelo navegador? Os dados podem ainda estar '
      + 'lá — o navegador apaga sozinho depois de alguns dias, então não deixe '
      + 'para depois. Abra o site no mesmo navegador de antes, use Exportar '
      + 'dados no menu e traga o arquivo para cá.</p>'
      + '<button class="btn-secundario" id="importar-backup" type="button">'
      + 'Importar dados</button>'
    : '';
  $('#recentes-conteudo').innerHTML =
    `<div class="vazio">Nada lançado ainda.<br>Toque no + para começar.${oferta}</div>`;
}

function renderTransacoes() {
  const [i, f] = intervaloVisivel();
  const itens = doIntervalo(i, f);
  const alvo = $('#transacoes-conteudo');

  if (!itens.length) {
    alvo.innerHTML = '<div class="vazio"><strong>Mês vazio</strong>Nenhum lançamento neste período.</div>';
    return;
  }

  let html = '';
  let diaAtual = null;
  for (const l of itens) {
    if (l.data !== diaAtual) {
      diaAtual = l.data;
      html += `<div class="dia-rotulo">${diaCompleto(l.data)}</div>`;
    }
    html += itemLancamento(l);
  }
  alvo.innerHTML = html;
}

function renderizar() {
  /* Seguro chamar sempre: a idempotência é por competência (AAAA-MM), então
     redesenhar não lança o aluguel de novo. Vem antes para as somas já o verem.

     Embrulhado porque esta é a única ESCRITA de toda a função, e é a primeira
     linha de um redesenho que roda antes de qualquer ouvinte ser registrado:
     uma exceção aqui apagava o app inteiro, e a pessoa não conseguia nem
     exportar para recuperar o que tinha. As rotas conhecidas estão fechadas por
     dentro (cada fixa isolada em try/catch, acervo saneado na migração), mas foi
     exatamente essa premissa — "já está fechado por dentro" — que falhou com o
     saneamento de contas. O desenho em si fica sem rede de propósito: engolir
     erro de desenho esconderia defeito nosso atrás de uma tela pela metade. */
  try {
    D.materializarRecorrencias(isoHoje());
  } catch (e) {
    console.error('não consegui lançar as contas fixas agora', e);
  }
  desenhar();
}

/* O redesenho sem a escrita, para quem não pode gravar (o ouvinte de
   `storage`). */
function desenhar() {
  $('#mes-nome').textContent =
    `${MESES[mesVisivel.mes]} ${mesVisivel.ano !== agora.getFullYear() ? mesVisivel.ano : ''}`.trim();
  $('#mes-prox').disabled = ehMesCorrente();
  $('#mes-prox').style.opacity = ehMesCorrente() ? .3 : 1;
  renderResumo();
  renderContas();
  renderFaturas();
  renderOrcamento();
  renderCategorias();
  renderRecentes();
  renderTransacoes();
  renderAvisoArmazenamento();
}

const TIPO_ROTULO = {
  corrente: 'conta corrente',
  dinheiro: 'dinheiro em espécie',
  poupanca: 'poupança',
  cartao: 'cartão de crédito',
};

/* ----------------------------------------------------------------- ações --- */

function registrar(tipo, args) {
  const valor = Number(args.valor);
  if (!Number.isFinite(valor)) {
    return 'Não consegui identificar o valor. Tenta assim: <em>gastei 45 no mercado</em>';
  }
  if (valor <= 0) return 'O valor precisa ser maior que zero.';

  const centavos = paraCentavos(valor);
  const categoria = args.categoria || 'outros';
  const parcelas = Math.max(1, Number(args.parcelas) || 1);
  // O interpretador devolve o TIPO de conta ('cartao'); quem sabe qual conta é
  // essa são os dados. Sem conta cadastrada, o lançamento fica sem conta — e
  // continua valendo, como no app antigo.
  const contaId = D.resolverConta(args.conta);

  let ids;
  try {
    ids = D.registrar({
      tipo,
      valorCentavos: centavos,
      categoria,
      descricao: args.descricao,
      data: args.data || isoHoje(),
      contaId,
      parcelas,
    });
  } catch (e) {
    return `Não consegui registrar: ${escapar(e.message)}`;
  }

  const primeiro = D.obterLancamento(ids[0]);
  const rotulo = Parser.ROTULOS[categoria] || categoria;
  const conta = contaId === null ? null : D.obterConta(contaId);
  const onde = conta ? ` · ${escapar(conta.nome)}` : '';

  // Avisa quando a dica de conta não achou nada: silêncio aqui faria a pessoa
  // achar que lançou no cartão quando não lançou.
  const semConta = args.conta && contaId === null
    ? '<span class="sub">Nenhuma conta cadastrada para isso — '
      + 'crie uma no menu, em Contas e cartões.</span>'
    : '';

  if (parcelas > 1) {
    const ultimo = D.obterLancamento(ids[ids.length - 1]);
    const faturas = primeiro.faturaEm
      ? `<span class="sub">Da fatura que vence ${dataExtenso(primeiro.faturaEm)}`
        + ` até ${dataExtenso(ultimo.faturaEm)}</span>`
      : `<span class="sub">De ${dataExtenso(primeiro.data)}`
        + ` a ${dataExtenso(ultimo.data)}</span>`;
    return selo(iconeDe(categoria), `<strong>${brl(centavos)}</strong> em ${parcelas}x de `
      + `<strong>${brl(primeiro.valorCentavos)}</strong> · ${escapar(rotulo)}${onde}`)
      + `<span class="sub">${escapar(primeiro.descricao)}</span>`
      + faturas + semConta + alertaOrcamento(tipo, categoria);
  }

  return confirmacaoDeUm(centavos, categoria, primeiro, onde)
    + semConta + alertaOrcamento(tipo, categoria);
}

/* A confirmação de um lançamento único, usada pelos DOIS caminhos de entrada:
   a frase digitada e a grade. Num lugar só de propósito — duas montagens
   separadas divergiriam com o tempo, e a pessoa veria respostas diferentes
   para a mesma coisa. */
function confirmacaoDeUm(centavos, categoria, lancamento, onde) {
  const rotulo = Parser.ROTULOS[categoria] || categoria;
  const quando = lancamento.data === isoHoje()
    ? 'hoje' : dataExtenso(lancamento.data);
  const fatura = lancamento.faturaEm
    ? `<span class="sub">Entra na fatura que vence ${dataExtenso(lancamento.faturaEm)}</span>`
    : '';

  return selo(iconeDe(categoria),
    `<strong>${brl(centavos)}</strong> · ${escapar(rotulo)}${onde || ''}`)
    + `<span class="sub">${escapar(lancamento.descricao)} — ${quando}</span>`
    + fatura;
}

/* Grava um lançamento vindo da grade: categoria escolhida por toque, valor
   pelo teclado, data sempre hoje. Passa pelo MESMO `D.registrar` da frase
   digitada, então migração, saldo, fatura e orçamento valem igual. */
function lancarRapido(categoria, centavos, contaId) {
  let ids;
  try {
    ids = D.registrar({
      tipo: 'gasto',
      valorCentavos: centavos,
      categoria,
      // O extrato precisa de alguma palavra; inventar texto seria pior.
      descricao: categoria,
      data: isoHoje(),
      contaId: contaId === undefined ? null : contaId,
    });
  } catch (e) {
    return `Não consegui registrar: ${escapar(e.message)}`;
  }

  const lancamento = D.obterLancamento(ids[0]);
  const conta = contaId === null || contaId === undefined
    ? null : D.obterConta(contaId);
  const onde = conta ? ` · ${escapar(conta.nome)}` : '';

  return confirmacaoDeUm(centavos, categoria, lancamento, onde)
    + alertaOrcamento('gasto', categoria);
}

function lancarPelaGrade() {
  const botao = $('#btn-lancar');
  // Valor zero, ou gravação já em curso: o botão travado é a trava.
  if (botao.disabled) return;
  // Trava ANTES de gravar — dois toques rápidos gravariam duas vezes.
  botao.disabled = true;

  const conta = contaEscolhida();
  const resposta = lancarRapido(categoriaEscolhida, valorAtual, conta);
  if (conta !== null) lembrarConta(conta);

  bolha(resposta, 'bot');

  // Um lançamento novo cai sempre em hoje. Se a pessoa estava olhando outro
  // mês, a confirmação sumiria da tela sem isto.
  mesVisivel = { ano: agora.getFullYear(), mes: agora.getMonth() };
  renderizar();
  irParaPasso('grade');

  /* A rolagem vem DEPOIS de voltar ao passo 1, não dentro de `bolha()`: o
     navegador não calcula altura de subárvore escondida, então rolar enquanto
     o passo estava escondido não rolava nada — e a partir do 4º lançamento
     seguido a confirmação nova ficava abaixo da área visível. */
  rolarResposta();
}

function rolarResposta() {
  const caixa = $('#folha-resposta');
  caixa.scrollTop = caixa.scrollHeight;
}

/* Aviso de orçamento junto da confirmação: é o momento em que a informação
   muda o comportamento. Num relatório que a pessoa não abre, não muda. */
function alertaOrcamento(tipo, categoria) {
  if (tipo !== 'gasto') return '';
  const h = new Date();
  const inicio = iso(new Date(h.getFullYear(), h.getMonth(), 1));
  const s = D.situacaoOrcamento(inicio, iso(h))
    .find((x) => x.categoria === categoria);
  if (!s) return '';
  if (s.estourou) {
    return `<span class="sub estourou">Atenção: orçamento de ${escapar(Parser.ROTULOS[categoria] || categoria)}`
      + ` estourou: ${brl(s.gasto)} de ${brl(s.limite)}</span>`;
  }
  if (s.alerta) {
    return `<span class="sub alerta">Atenção: orçamento de ${escapar(Parser.ROTULOS[categoria])}:`
      + ` ${brl(s.gasto)} de ${brl(s.limite)} — restam ${brl(s.restante)}</span>`;
  }
  return '';
}

function resolverPeriodo(periodo) {
  const h = new Date();
  const mais = (n) => { const r = new Date(h); r.setDate(r.getDate() + n); return r; };
  switch (periodo) {
    case 'hoje': return [iso(h), iso(h), 'hoje'];
    case 'ontem': return [iso(mais(-1)), iso(mais(-1)), 'ontem'];
    case 'semana': return [iso(mais(-((h.getDay() + 6) % 7))), iso(h), 'esta semana'];
    case 'mes_passado': {
      const fim = new Date(h.getFullYear(), h.getMonth(), 0);
      return [iso(new Date(fim.getFullYear(), fim.getMonth(), 1)), iso(fim), 'o mês passado'];
    }
    case 'ano': return [iso(new Date(h.getFullYear(), 0, 1)), iso(h), 'este ano'];
    case 'tudo': return ['1900-01-01', iso(h), 'todo o período'];
    default: return [iso(new Date(h.getFullYear(), h.getMonth(), 1)), iso(h), 'este mês'];
  }
}

function consultar(args) {
  const [i, f, rot] = resolverPeriodo(args.periodo || 'mes');
  const categoria = args.categoria || 'todas';

  if (categoria !== 'todas') {
    const t = total('gasto', i, f, categoria);
    const nome = Parser.ROTULOS[categoria] || categoria;
    return t
      ? `<strong>${nome}</strong> ${rot}: <strong>${brl(t)}</strong>`
      : `Nenhum gasto com <strong>${nome}</strong> ${rot}.`;
  }

  const linhas = porCategoria('gasto', i, f);
  if (!linhas.length) return `Nenhum gasto registrado ${rot}.`;
  const soma = linhas.reduce((s, l) => s + l.total, 0);

  let html = `<strong>Gastos ${rot}: ${brl(soma)}</strong>`;
  for (const l of linhas.slice(0, 5)) {
    const nome = Parser.ROTULOS[l.categoria] || l.categoria;
    html += `<span class="sub">${escapar(nome)} — ${brl(l.total)} `
      + `(${((l.total / soma) * 100).toFixed(0)}%)</span>`;
  }
  return html;
}

function listar(args) {
  const qtd = Math.max(1, Math.min(30, Number(args.quantidade) || 10));
  const itens = [...D.estado().lancamentos].reverse().slice(0, qtd);
  if (!itens.length) return 'Você ainda não tem nenhum lançamento.';
  let html = `<strong>Últimos ${itens.length}</strong>`;
  for (const l of itens) {
    html += `<span class="sub">${brl(l.valorCentavos)} · `
      + `${escapar(Parser.ROTULOS[l.categoria] || l.categoria)} — ${dataExtenso(l.data)}</span>`;
  }
  return html;
}

function apagarUltimo() {
  const l = D.apagarUltimo();
  if (!l) return 'Não há nada para apagar.';
  // Parcela solta deixaria as outras onze órfãs e o total errado nos meses
  // seguintes — o parcelamento sai inteiro.
  if (l.parcelaGrupo) {
    const restantes = D.apagarGrupo(l.parcelaGrupo);
    return selo('apagar', `Parcelamento apagado: ${restantes + 1} parcelas de `
      + `<strong>${escapar(l.descricao)}</strong>`);
  }
  return selo('apagar', `Apagado: <strong>${brl(l.valorCentavos)}</strong> · `
    + `${escapar(Parser.ROTULOS[l.categoria] || l.categoria)}`);
}

/* ------------------------------------------- respostas de conta e cartão --- */

function verSaldo() {
  const contas = D.contas();
  if (!contas.length) {
    return 'Você ainda não cadastrou nenhuma conta.'
      + '<span class="sub">Para começar, abra o menu e toque em Contas e cartões.</span>';
  }

  let html = '<strong>Saldo das contas</strong>';
  let disponivel = 0;
  for (const c of contas) {
    const saldo = D.saldoConta(c.id);
    if (c.tipo === 'cartao') {
      const divida = -saldo;
      html += `<span class="sub">` + selo('cartao', `${escapar(c.nome)} · `
        + (divida > 0 ? `devendo ${brl(divida)}` : 'sem dívida')) + '</span>';
    } else {
      disponivel += saldo;
      // Poupança não tem desenho próprio: fica com o de banco.
      const icone = c.tipo === 'dinheiro' ? 'dinheiro' : 'corrente';
      html += `<span class="sub">${selo(icone, `${escapar(c.nome)} · ${brl(saldo)}`)}</span>`;
    }
  }
  return html + `<span class="sub"><strong>Disponível (fora o cartão): `
    + `${brl(disponivel)}</strong></span>`;
}

function verFaturas() {
  const cartoes = D.contas().filter((c) => c.tipo === 'cartao');
  if (!cartoes.length) {
    return 'Você ainda não cadastrou nenhum cartão.'
      + '<span class="sub">No menu, em Contas e cartões, escolha "cartão de crédito".</span>';
  }

  let html = '<strong>Faturas em aberto</strong>';
  for (const c of cartoes) {
    const abertas = D.faturasEmAberto(c.id);
    if (!abertas.length) {
      html += `<span class="sub">${selo('cartao', `${escapar(c.nome)} · nada em aberto`)}</span>`;
      continue;
    }
    html += `<span class="sub">${selo('cartao', `<strong>${escapar(c.nome)}</strong>`)}</span>`;
    for (const f of abertas) {
      html += `<span class="sub">vence ${dataExtenso(f.faturaEm)}: `
        + `${brl(f.total)} · ${f.qtd} compra${f.qtd === 1 ? '' : 's'}${faltaPagar(f)}</span>`;
    }
  }
  return html;
}

function verOrcamento() {
  const h = new Date();
  const inicio = iso(new Date(h.getFullYear(), h.getMonth(), 1));
  const situacao = D.situacaoOrcamento(inicio, iso(h));

  if (!situacao.length) {
    return 'Você ainda não definiu nenhum <strong>orçamento</strong>.'
      + '<span class="sub">No menu, toque em Orçamentos para definir um limite por '
      + 'categoria. Aí eu aviso quando chegar perto.</span>';
  }

  let html = '<strong>Orçamento do mês</strong>';
  for (const s of situacao) {
    // O estado vai escrito; a cor só reforça.
    const [classe, estado] = s.estourou ? ['estourou', 'estourado']
      : (s.alerta ? ['alerta', 'perto do limite'] : ['ok', 'dentro do limite']);
    html += `<span class="sub ${classe}">` + selo(iconeDe(s.categoria),
      `${escapar(Parser.ROTULOS[s.categoria] || s.categoria)}`
      + ` · ${brl(s.gasto)} de ${brl(s.limite)} (${Math.round(s.fracao * 100)}%, ${estado})`)
      + '</span>';
  }
  return html;
}

const AJUDA = 'Escreva como você falaria: <em>gastei 45 no mercado</em>, '
  + '<em>comprei geladeira 1200 em 12x no cartão</em>, '
  + '<em>recebi 3000 de salário</em>, <em>qual meu saldo?</em>, '
  + '<em>como está minha fatura?</em>, <em>apaga o último</em>.';

function processar(mensagem) {
  const chamadas = Parser.interpretar(mensagem, new Date());
  const respostas = [];
  for (const [nome, args] of chamadas) {
    if (nome === 'registrar_gasto') respostas.push(registrar('gasto', args));
    else if (nome === 'registrar_receita') respostas.push(registrar('receita', args));
    else if (nome === 'consultar') respostas.push(consultar(args));
    else if (nome === 'listar_ultimos') respostas.push(listar(args));
    else if (nome === 'apagar_ultimo') respostas.push(apagarUltimo());
    else if (nome === 'ver_saldo') respostas.push(verSaldo());
    else if (nome === 'ver_faturas') respostas.push(verFaturas());
    else if (nome === 'ver_orcamento') respostas.push(verOrcamento());
    else if (args.motivo === 'saudacao') respostas.push('Oi! ' + AJUDA);
    else if (args.motivo === 'nao_entendi') respostas.push('Não entendi essa. ' + AJUDA);
    else respostas.push(AJUDA);
  }
  return respostas;
}

/* --------------------------------------------------- lançamento rápido */

/* Janela que define a ordem da grade. 90 dias pega a sazonalidade do mês sem
   deixar um hábito antigo e abandonado no topo para sempre. */
const DIAS_ORDEM_GRADE = 90;

/* Categoria escolhida no passo 1, lida pelo passo 2 ao gravar. */
let categoriaEscolhida = null;

/* Valor sendo digitado no passo 2, em centavos. */
let valorAtual = 0;

/* R$ 999.999.999,99. Acima disso o número deixa de caber no visor e nenhum
   gasto pessoal chega perto — teclar sem parar não pode virar um valor que
   estoura a formatação. */
const TETO_CENTAVOS = 99999999999;

/* Entrada da direita para a esquerda, em centavos, como maquininha de cartão:
   teclar 4,5,9,0 mostra R$ 45,90. Não existe tecla de vírgula, e com isso
   some o erro mais comum em campo de dinheiro — não saber onde ela vai. */
function centavosComDigito(centavos, digito) {
  const novo = centavos * 10 + Number(digito);
  return novo > TETO_CENTAVOS ? centavos : novo;
}

function centavosSemDigito(centavos) {
  return Math.floor(centavos / 10);
}

function renderGrade() {
  const h = new Date();
  const inicio = iso(new Date(h.getFullYear(), h.getMonth(),
    h.getDate() - DIAS_ORDEM_GRADE));

  // A ordem é calculada AQUI, na abertura da folha, e em nenhum outro lugar:
  // reordenar com a folha aberta moveria o alvo embaixo do dedo.
  const ordem = D.categoriasMaisUsadas(inicio, iso(h));

  $('#grade-categorias').innerHTML = ordem.map((c) => `
    <button class="tile-cat" id="tile-${c}" data-cat="${c}" type="button">
      <span class="tile-icone" aria-hidden="true">${Icones.svg(iconeDe(c), 24)}</span>
      <span class="tile-nome">${escapar(Parser.ROTULOS[c] || c)}</span>
    </button>`).join('');
}

function irParaPasso(qual, categoria) {
  const naGrade = qual === 'grade';
  $('#passo-grade').hidden = !naGrade;
  $('#passo-valor').hidden = naGrade;
  categoriaEscolhida = naGrade ? null : categoria;
  // Valor também zera aqui: deixar o par de globais meio-sujo é convite a um
  // gasto gravado com o valor antigo se alguém chamar o lançamento de outro
  // lugar.
  if (naGrade) valorAtual = 0;
  if (!naGrade) renderPassoValor(categoria);
  moverFocoParaOPasso(naGrade);
}

/* Esconder a subárvore que tinha o foco faz o navegador devolvê-lo ao <body>:
   quem usa teclado ou varredura teria de tabular o documento inteiro de novo a
   cada troca de passo. Focamos um botão — nunca um campo de texto, que abriria
   o teclado do sistema por cima da grade. */
function moverFocoParaOPasso(naGrade) {
  if ($('#folha').hidden) return;          // folha fechando: não há onde focar
  const alvo = naGrade
    ? $('#grade-categorias').querySelector('.tile-cat')
    : $('#btn-voltar');
  if (alvo) alvo.focus();
}

/* Conta usada no lançamento rápido da vez anterior. Lembrar poupa um toque
   em quem usa sempre a mesma conta, que é a maioria. */
const CHAVE_ULTIMA_CONTA = 'financebot.ultima-conta';

/* Guarda id E nome. Só o id não basta: `proximoId()` é `max(ids)+1`, então
   "Apagar tudo" ou importar um backup de outro aparelho RECICLA ids — e o id 1
   lembrado voltaria apontando para outra conta. Se essa outra fosse o cartão,
   o gasto entraria na fatura sem ninguém pedir, que é o anti-objetivo "gravar
   na conta errada em silêncio". O nome é o que prova a identidade. */
function contaLembrada() {
  try {
    const bruto = localStorage.getItem(CHAVE_ULTIMA_CONTA);
    if (!bruto) return null;

    const guardado = JSON.parse(bruto);
    const conta = D.obterConta(guardado && guardado.id);

    // Apagada, arquivada, ou o id foi reciclado por outra conta.
    if (!conta || conta.arquivada || conta.nome !== guardado.nome) {
      localStorage.removeItem(CHAVE_ULTIMA_CONTA);
      return null;
    }
    return conta.id;
  } catch (e) {
    // Modo privado, ou o formato antigo (só o número): segue sem lembrar.
    try { localStorage.removeItem(CHAVE_ULTIMA_CONTA); } catch (e2) { /* ok */ }
    return null;
  }
}

function lembrarConta(id) {
  try {
    const conta = D.obterConta(id);
    if (!conta) return;
    localStorage.setItem(CHAVE_ULTIMA_CONTA,
      JSON.stringify({ id: conta.id, nome: conta.nome }));
  } catch (e) {
    /* armazenamento recusou; lembrar é conveniência, não requisito */
  }
}

/* Qual conta está marcada no passo do valor agora.
   `idDaConta` e não `Number`: o dataset só devolve texto, e a conta guarda o id
   como ele está no acervo. Com `Number`, um id de backup que não é número vira
   NaN e o lançamento morre em "conta NaN não existe" — ou, pior, um id como
   `1"x` cortado em `1` vira o número 1 e o gasto sai da conta do VIZINHO. */
function contaEscolhida() {
  const marcado = $('#passo-valor').querySelector('.chip-conta.ativo');
  return marcado ? idDaConta(marcado.dataset.conta) : null;
}

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'apagar'];
const ROTULO_TECLA = { C: 'C', apagar: '⌫' };

function renderPassoValor(categoria) {
  // Zera SEMPRE: sem isto, voltar e escolher outra categoria herdaria o valor
  // digitado para a anterior.
  valorAtual = 0;

  const rotulo = Parser.ROTULOS[categoria] || categoria;

  const teclas = TECLAS.map((t) => `
    <button class="tecla ${t === 'C' || t === 'apagar' ? 'tecla-aux' : ''}"
            id="tecla-${t}" data-tecla="${t}" type="button"
            aria-label="${t === 'apagar' ? 'Apagar último dígito'
                        : t === 'C' ? 'Limpar' : t}">
      ${ROTULO_TECLA[t] || t}
    </button>`).join('');

  /* A fileira de contas só existe se houver conta cadastrada. A maioria dos
     clientes começa sem nenhuma, e um seletor de uma coisa só é ruído. */
  const contas = D.contas();
  let fileira = '';
  if (contas.length) {
    /* Sem conta lembrada, a marcada é a primeira que NÃO é cartão. Deixar o
       cartão pré-selecionado jogaria gasto na fatura de quem só tocou na
       categoria e não reparou na fileira — e `D.contas()` ordena por tipo, em
       que "cartao" vem antes de "corrente" no alfabeto. */
    const padrao = (contas.find((c) => c.tipo !== 'cartao') || contas[0]).id;
    const marcada = contaLembrada() === null ? padrao : contaLembrada();
    /* `escaparAtributo` nos DOIS: o id da conta vem do acervo e o saneamento
       não reescreve id que serve, então uma aspa nele fechava o atributo cedo.
       No `data-conta` isso mandava o gasto para outra conta; no `id`, os dois
       chips viravam `chip-conta-a` e deixavam de ser endereçáveis. */
    fileira = `
      <div class="fileira-contas" id="fileira-contas" role="group"
           aria-label="De qual conta saiu">
        ${contas.map((c) => `
          <button class="chip-conta${String(c.id) === String(marcada) ? ' ativo' : ''}"
                  id="chip-conta-${escaparAtributo(c.id)}"
                  data-conta="${escaparAtributo(c.id)}" type="button"
                  aria-pressed="${String(c.id) === String(marcada)}">
            ${escapar(c.nome)}
          </button>`).join('')}
      </div>`;
  }

  $('#passo-valor').innerHTML = `
    <div id="painel-valor">
      <div class="valor-topo">
        <button class="btn-voltar" id="btn-voltar" type="button">
          ${Icones.svg('voltar', 16)} voltar
        </button>
        <span class="valor-cat">
          ${Icones.svg(iconeDe(categoria), 18)} ${escapar(rotulo)}
        </span>
      </div>
      <div class="valor-rotulo" id="valor-rotulo">Valor</div>
      <div class="valor-visor" id="valor-visor" aria-live="polite">${brl(0)}</div>
    </div>
    ${fileira}
    <div class="teclado" id="teclado" role="group" aria-label="Teclado numérico">
      ${teclas}
    </div>
    <div class="rodape-lancar">
      <button class="btn-principal" id="btn-lancar" type="button" disabled>Lançar</button>
    </div>`;
}

function atualizarVisor() {
  const visor = $('#valor-visor');
  const texto = brl(valorAtual);
  visor.textContent = texto;
  // Valor comprido desce um degrau da escala em vez de quebrar no painel.
  visor.classList.toggle('longo', texto.length >= 12 && texto.length < 15);
  visor.classList.toggle('enorme', texto.length >= 15);
  // Nunca gravar valor que ninguém quis: o botão só existe de verdade acima
  // de zero.
  $('#btn-lancar').disabled = valorAtual === 0;
}

function apertarTecla(tecla) {
  if (tecla === 'C') valorAtual = 0;
  else if (tecla === 'apagar') valorAtual = centavosSemDigito(valorAtual);
  else valorAtual = centavosComDigito(valorAtual, tecla);
  atualizarVisor();
}

/* ------------------------------------------------------------------ folha */

function abrirFolha() {
  $('#folha').hidden = false;
  $('#veu').hidden = false;
  renderGrade();
  irParaPasso('grade');
  // Sem duas contas não há o que transferir, e um botão que só dá erro é pior
  // que nenhum.
  $('#btn-transferir').hidden = contasParaTransferir().length < 2;
  // Sem foco automático no campo de texto: o teclado do sistema subiria por
  // cima da grade, que agora é o caminho principal. Quem quer escrever toca
  // no campo.
}

function fecharFolha() {
  $('#folha').hidden = true;
  $('#veu').hidden = true;
  $('#folha-resposta').innerHTML = '';
  irParaPasso('grade');
}

function bolha(html, quem) {
  const el = document.createElement('div');
  el.className = `bolha ${quem}`;
  // Espaço que não quebra: "R$" numa linha e o número na outra lê como erro.
  el.innerHTML = html.replace(/R\$ /g, 'R$\u00a0');
  const cx = $('#folha-resposta');
  cx.appendChild(el);
  cx.scrollTop = cx.scrollHeight;
}

function enviar() {
  const campo = $('#entrada');
  const texto = campo.value.trim();
  if (!texto) return;
  bolha(escapar(texto), 'eu');
  campo.value = '';
  for (const r of processar(texto)) bolha(r, 'bot');
  // Um lançamento novo cai sempre no mês corrente — volta para lá se o
  // usuário estava olhando outro mês, senão a confirmação some da tela.
  mesVisivel = { ano: agora.getFullYear(), mes: agora.getMonth() };
  renderizar();
  campo.focus();
}

/* ---------------------------------------------------------- apagar item --- */

function apagarPorId(id) {
  const l = D.obterLancamento(id);
  if (!l) return;
  const nome = rotuloDe(l);

  // Uma parcela não se apaga sozinha: sumiria uma de doze e os meses seguintes
  // ficariam errados. Ou vai o parcelamento inteiro, ou nada.
  if (l.parcelaGrupo) {
    if (!confirm(`Apagar o parcelamento inteiro de "${l.descricao}" `
      + `(${l.parcelaTotal} parcelas de ${brl(l.valorCentavos)})?`)) return;
    D.apagarGrupo(l.parcelaGrupo);
    fecharForm();
    renderizar();
    return;
  }

  if (!confirm(`Apagar ${brl(l.valorCentavos)} · ${nome} (${l.descricao})?`)) return;
  D.apagarId(id);
  fecharForm();
  renderizar();
}

/* ------------------------------------------------------- exportar/importar */

/* O clique é síncrono de propósito e precisa continuar sendo: ele roda dentro
   do gesto da pessoa, e é só enquanto o gesto é recente que o navegador aceita
   iniciar um download e, no caminho da instalação, mostrar o prompt nativo.

   A REVOGAÇÃO, não. Liberar o endereço no mesmo tique do clique é pedir para o
   WebKit achá-lo morto na hora de salvar e não salvar nada — e, desde esta
   leva, é por aqui que passam tanto o backup automático da instalação quanto o
   plano B que a frase manda fazer à mão: se falha, falham os dois, calados.
   Adiar a revogação não gasta o gesto, porque o clique já aconteceu. (No
   arranjo de teste o temporizador é mudo, então lá a revogação não roda — é
   exatamente assim que se prova que ela saiu do tique do clique.) */
function exportar() {
  const blob = new Blob([JSON.stringify(D.estado(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `financebot-${isoHoje()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function importar(arquivo) {
  const leitor = new FileReader();
  leitor.onload = () => {
    try {
      const d = JSON.parse(leitor.result);
      if (!Array.isArray(d.lancamentos)) throw new Error('formato inesperado');
      if (!confirm(`Importar ${d.lancamentos.length} lançamentos? Isso substitui os atuais.`)) return;
      /* substituir() passa pela migração: backup antigo (sem contas) continua
         importável depois da atualização, e é lá que o acervo é saneado.
         A ordem aqui GRAVA antes de desenhar, de propósito — mas por isso um
         estouro no desenho já pegaria o acervo ruim no armazenamento, e a
         pessoa leria só "Arquivo inválido" com o app morto na abertura
         seguinte. Quem impede isso é o saneamento em migrar(), não esta ordem:
         não ponha registro cru para dentro sem passar por lá. */
      D.substituir(d);
      renderizar();
    } catch (e) {
      alert('Arquivo inválido: ' + e.message);
    }
  };
  leitor.readAsText(arquivo);
}

function apagarTudo() {
  if (!confirm('Apagar TODOS os lançamentos, contas, contas fixas e orçamentos? '
    + 'Isso não tem volta.'
    + '\n\nDica: exporte antes pelo menu.')) return;
  D.limpar();
  renderizar();
}

/* ------------------------------------------------- saúde do armazenamento */

/* São duas proteções diferentes, e a folha não pode confundi-las. A
   persistência impede a limpeza por falta de espaço. Contra o corte de 7 dias
   do Safari ela não vale: ali só o app instalado na tela de início é isento.
   A API pode não existir (Safari antigo) ou rejeitar em vez de responder. */
async function jaPersistido() {
  try {
    return (await navigator.storage.persisted()) === true;
  } catch (e) {
    return false;
  }
}

/* Só por toque da pessoa: no Firefox persist() abre um diálogo de permissão, e
   a promessa fica pendente até alguém responder. Quem já tem não é perguntado
   de novo. */
async function pedirPersistencia() {
  if (await jaPersistido()) return true;
  try {
    return (await navigator.storage.persist()) === true;
  } catch (e) {
    return false;
  }
}

/* `tamanho` é o do acervo, no mesmo texto que o dados.js grava. O estimate() do
   navegador não serve: não conta localStorage, que é onde tudo está. */
async function saudeDoArmazenamento() {
  return {
    persistido: await jaPersistido(),
    tamanho: new Blob([JSON.stringify(D.estado())]).size,
  };
}

function tamanhoLegivel(bytes) {
  const MB = 1024 * 1024;
  if (bytes < MB) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / MB).toFixed(1).replace('.', ',')} MB`;
}

function textoDaSaude({ persistido, tamanho }) {
  let html = persistido
    ? `<p class="form-dica"><strong>Protegido contra falta de espaço.</strong> O
        navegador não apaga seus dados para liberar espaço. Limpar os dados do
        site ainda apaga tudo.</p>`
    : `<p class="form-dica"><strong>Sem proteção contra falta de espaço.</strong>
        Se o aparelho ficar cheio, o navegador pode apagar seus lançamentos.</p>`;

  html += jaInstalado()
    ? `<p class="form-dica"><strong>App instalado.</strong> A regra do Safari de
        apagar os dados após 7 dias sem uso não se aplica a ele.</p>`
    : `<p class="form-dica"><strong>Aberto no navegador.</strong> No Safari, os
        dados de um site somem após 7 dias sem uso, com ou sem a outra proteção.
        Instalar o app na tela de início evita isso. Antes, exporte uma cópia
        pelo menu: o app instalado pode começar vazio.</p>`;

  // Acervo vazio pesa uns 75 bytes e arredondaria para "1 KB" de nada.
  if (temLancamentos()) {
    html += `<p class="form-dica">Seus dados ocupam ${tamanhoLegivel(tamanho)} neste
      aparelho.</p>`;
  }
  // Sem a API o botão não faria nada: melhor não oferecer.
  if (!persistido && navigator.storage && navigator.storage.persist) {
    html += '<button class="btn-principal" id="proteger-dados" type="button">'
      + 'Proteger meus dados neste aparelho</button>';
  }
  return html;
}

/* A folha abre já, e a resposta entra depois no elemento desta abertura. Chamar
   abrirForm depois do await tomaria o lugar da folha que a pessoa abriu no
   meio tempo; escrever num elemento já descartado não aparece em lugar nenhum. */
async function abrirSaudeDoArmazenamento() {
  /* A região da recusa nasce vazia e fora do trecho que é reescrito: leitor de
     tela só anuncia o que muda dentro de uma região que já existia. */
  abrirForm('Armazenamento',
    '<div id="saude-armazenamento"><p class="form-dica">Verificando…</p></div>'
    + '<p class="form-dica" id="saude-recusa" role="status"></p>');
  const alvo = $('#saude-armazenamento');
  alvo.innerHTML = textoDaSaude(await saudeDoArmazenamento());
}

async function protegerDados(botao) {
  const alvo = $('#saude-armazenamento');
  const recusa = $('#saude-recusa');
  botao.disabled = true;   // um diálogo por vez
  const concedido = await pedirPersistencia();
  alvo.innerHTML = textoDaSaude(await saudeDoArmazenamento());
  recusa.textContent = concedido ? '' : 'O navegador não concedeu a proteção.';
}

/* ------------------------------------------------- barra de aviso -------- */

// O acervo inteiro, não o mês à vista: um mês vazio não apaga o que há a perder.
const temLancamentos = () => D.estado().lancamentos.length > 0;

const deveAvisarArmazenamento = () => !jaInstalado() && temLancamentos();

/* Só mostra ou esconde: o texto é do index.html, e a instrução que o toque
   escreveu precisa sobreviver ao redesenho. */
function renderAvisoArmazenamento() {
  $('#aviso-armazenamento').hidden = !deveAvisarArmazenamento();
}

/* A mesma frase nos dois caminhos de instalação, porque descreve o mesmo
   arquivo que o toque acabou de pedir ao navegador.

   Três coisas que ela de propósito NÃO afirma, porque nenhuma delas é nossa
   para afirmar:

   - que a instalação aconteceu — no Android a pessoa ainda vai responder ao
     prompt nativo, e pode recusar;
   - que o app instalado começa vazio sempre — no Chrome e no Edge do
     computador ele divide o armazenamento com a aba e começa cheio. Quem
     começa vazio é o iPhone e o "Adicionar à Dock" do Safari, e é por isso que
     a frase fala em "há aparelho em que": errar para o lado de exportar é
     inofensivo, errar para o outro custa o histórico inteiro;
   - **que o arquivo foi salvo.** `exportar()` clica num `<a download>` e o JS
     não recebe sinal nenhum de volta: o iOS pergunta antes de salvar, e o
     Chrome com "perguntar onde salvar cada arquivo" abre um diálogo
     cancelável. Quem tocou em "Instalar o app" não esperava arquivo nenhum, e
     recusar é a reação natural. Dizer "baixei" ali mandaria essa pessoa para o
     iPhone, para a tela de início, para um app vazio e para uma oferta de
     importar apontando um arquivo que nunca existiu — com o acervo ainda na
     aba do Safari que ela parou de abrir, que é exatamente o relógio de 7 dias
     que esta leva existe para vencer. Daí "Pedi ao navegador", e daí a última
     frase ser um plano B e não um enfeite. */
const AVISO_DO_BACKUP = 'Pedi ao navegador uma cópia dos seus dados: há aparelho '
  + 'em que o app instalado não leva os dados junto. Se ele abrir vazio, use '
  + 'Importar dados no menu e escolha esse arquivo. Se o download não tiver '
  + 'aparecido, use Exportar dados no menu antes de instalar.';

/* O toque na barra é também o gesto que pede a persistência: a folha do menu
   quase ninguém abre. O prompt() vem primeiro, sem await antes, porque só vale
   enquanto o toque é recente — e persisted() já seria uma espera. */
function agirNoAviso() {
  if (promptInstalar) {
    instalarApp();
  } else {
    /* Sem `beforeinstallprompt` a instalação acontece fora do nosso código
       (Compartilhar → Adicionar à Tela de Início), então pedir a instrução é o
       último momento em que ele roda: o backup sai junto, com o mesmo portão
       do instalarApp().

       Antes, esta frase mandava "exporte uma cópia pelo menu" e era só isso: o
       primeiro passo ficava na mão da pessoa. Agora o toque já pede o arquivo,
       e o menu desceu a plano B dentro do AVISO_DO_BACKUP, para o caso de o
       navegador não entregar o download — o que ele pode fazer calado. O que
       mudou é quem dá o primeiro passo, não o menu ter deixado de servir. */
    const comDados = temLancamentos();
    if (comDados) exportar();
    $('#aviso-armazenamento-como').textContent = (ehIOS()
      ? 'Toque em Compartilhar (o quadrado com seta) e escolha "Adicionar à Tela de Início".'
      : 'No menu do navegador, procure "Instalar app" ou "Adicionar à Tela de Início".')
      + (comDados ? ' ' + AVISO_DO_BACKUP : '');
  }
  pedirPersistencia();
}

/* ------------------------------------------------------------ formulários */

function abrirForm(titulo, corpoHtml) {
  $('#folha-form-titulo').textContent = titulo;
  $('#folha-form-corpo').innerHTML = corpoHtml;
  $('#folha-form').hidden = false;
  $('#veu').hidden = false;
}

function fecharForm() {
  $('#folha-form').hidden = true;
  $('#veu').hidden = true;
}

/* Aceita "1000", "50,75" e "1.000,50" — a mesma leitura de valor do
   interpretador, para não haver duas regras de número no app. */
function lerCentavos(texto) {
  const v = Parser.extrairValores(String(texto || ''));
  return v.length ? paraCentavos(v[0]) : null;
}

function formConta() {
  const existentes = D.contas();
  let lista = '';
  if (existentes.length) {
    lista = '<div class="form-sec">Suas contas</div>';
    /* `escaparAtributo` no id: sem ele, uma aspa fechava o `data-conta` cedo e
       o pedaço que sobrava podia ser o id de OUTRA conta — o toque em arquivar
       numa linha arquivava a vizinha, e o confirm() mostrava o nome da vizinha
       como se fosse essa. O handler já resolve o id por `D.obterConta`. */
    for (const c of existentes) {
      lista += `
        <div class="form-conta">
          <span>${escapar(c.nome)} <span class="conta-tipo">${TIPO_ROTULO[c.tipo]}</span></span>
          <button class="btn-arquivar"
                  data-conta="${escaparAtributo(c.id)}">arquivar</button>
        </div>`;
    }
  }

  return `
    <div class="form-sec">Nova conta</div>
    <label class="campo">
      <span>Nome</span>
      <input id="conta-nome" type="text" placeholder="Nubank" autocomplete="off">
    </label>
    <label class="campo">
      <span>Tipo</span>
      <select id="conta-tipo">
        <option value="corrente">Conta corrente</option>
        <option value="dinheiro">Dinheiro em espécie</option>
        <option value="poupanca">Poupança</option>
        <option value="cartao">Cartão de crédito</option>
      </select>
    </label>
    <label class="campo">
      <span>Saldo inicial</span>
      <input id="conta-saldo" type="text" inputmode="decimal" placeholder="0,00">
    </label>
    <div id="campos-cartao" hidden>
      <label class="campo">
        <span>Dia do fechamento</span>
        <input id="conta-fechamento" type="number" min="1" max="31" placeholder="10">
      </label>
      <label class="campo">
        <span>Dia do vencimento</span>
        <input id="conta-vencimento" type="number" min="1" max="31" placeholder="17">
      </label>
      <p class="form-dica">Sem esses dois dias não dá para saber em que fatura
        cada compra cai.</p>
    </div>
    <div class="form-erro" id="conta-erro" hidden></div>
    <button class="btn-principal" id="conta-criar">Criar conta</button>
    ${lista}`;
}

function salvarConta() {
  const erro = $('#conta-erro');
  const tipo = $('#conta-tipo').value;
  const entrada = {
    nome: $('#conta-nome').value,
    tipo,
    saldoInicialCentavos: lerCentavos($('#conta-saldo').value) || 0,
  };
  if (tipo === 'cartao') {
    entrada.diaFechamento = parseInt($('#conta-fechamento').value, 10);
    entrada.diaVencimento = parseInt($('#conta-vencimento').value, 10);
    if (!Number.isInteger(entrada.diaFechamento)
        || !Number.isInteger(entrada.diaVencimento)) {
      erro.textContent = 'Informe o dia do fechamento e o do vencimento.';
      erro.hidden = false;
      return;
    }
  }

  try {
    D.criarConta(entrada);
  } catch (e) {
    erro.textContent = e.message;
    erro.hidden = false;
    return;
  }
  fecharForm();
  renderizar();
}

function formOrcamento() {
  const atuais = Object.fromEntries(
    D.orcamentos().map((o) => [o.categoria, o.limiteCentavos]),
  );

  let html = '<p class="form-dica">Deixe em branco para não ter limite. '
    + 'Aviso em 80% e no estouro.</p>';
  for (const cat of Parser.CATEGORIAS_GASTO) {
    const valor = atuais[cat] ? (atuais[cat] / 100).toFixed(2).replace('.', ',') : '';
    html += `
      <label class="campo">
        <span>${escapar(Parser.ROTULOS[cat] || cat)}</span>
        <input class="orc-input" data-cat="${cat}" type="text"
               data-inicial="${escaparAtributo(valor)}"
               inputmode="decimal" placeholder="—" value="${valor}">
      </label>`;
  }
  return html + '<button class="btn-principal" id="orc-salvar">Salvar orçamentos</button>';
}

function salvarOrcamentos() {
  for (const campo of document.querySelectorAll('.orc-input')) {
    /* Só o que a pessoa mexeu. O formulário mostra o acervo de quando abriu:
       um campo em branco intocado apagaria o limite que outra aba definiu
       depois, e um preenchido desfaria a mudança dela. */
    if (campo.value === campo.dataset.inicial) continue;
    const cat = campo.dataset.cat;
    const centavos = lerCentavos(campo.value);
    if (centavos && centavos > 0) D.definirOrcamento(cat, centavos);
    else D.removerOrcamento(cat);
  }
  fecharForm();
  renderizar();
}

/* `escapar()` não serve dentro de atributo: o innerHTML de um texto deixa as
   aspas passarem, e um id de backup com aspas cortaria o data-fixa. */
const escaparAtributo = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/* Backup torto pode trazer valor ou dia que não são número: a fixa é guardada
   como veio e a materialização a pula. A lista precisa dizer isso, em vez de
   mostrar "NaN" ou deixar a pessoa achar que o aluguel está sendo lançado. */
function itemFixa(r) {
  const valorOk = Number.isInteger(r.valorCentavos) && r.valorCentavos > 0;
  const diaOk = Number.isInteger(r.diaDoMes) && r.diaDoMes >= 1 && r.diaDoMes <= 31;
  const inicioOk = /^\d{4}-\d{2}-\d{2}$/.test(r.inicioEm);
  const detalhe = [
    valorOk ? brl(r.valorCentavos) : 'valor inválido',
    diaOk ? `dia ${r.diaDoMes}` : 'dia inválido',
    escapar(Parser.ROTULOS[r.categoria] || r.categoria),
  ].join(' · ');

  let situacao = '';
  if (!r.ativa) situacao = 'pausada';
  else if (!valorOk || !diaOk || !inicioOk) situacao = 'não está sendo lançada';

  const id = escaparAtributo(r.id);

  // Sem botão de retomar, de propósito: retomar lançaria todos os meses em que
  // a fixa ficou parada, gastos que nunca aconteceram.
  const pausar = r.ativa
    ? `<button class="btn-pausar-fixa" data-fixa="${id}">pausar</button>`
    : '';

  return `
    <div class="form-conta">
      <span class="fixa-info">${escapar(r.descricao)}
        <span class="conta-tipo fixa-detalhe">${detalhe}</span>
        ${situacao ? `<span class="conta-tipo fixa-detalhe">${situacao}</span>` : ''}
      </span>
      <span class="fixa-acoes">${pausar}
        <button class="btn-remover-fixa" data-fixa="${id}">remover</button>
      </span>
    </div>`;
}

function formFixas() {
  // As pausadas entram na lista: fora dela não haveria como removê-las.
  const existentes = D.recorrencias(true);
  const lista = existentes.length
    ? '<div class="form-sec">Suas contas fixas</div>' + existentes.map(itemFixa).join('')
    : '';

  const categorias = Parser.CATEGORIAS_GASTO
    .map((c) => `<option value="${c}">${escapar(Parser.ROTULOS[c] || c)}</option>`)
    .join('');
  const contas = D.contas()
    .map((c) => `<option value="${escaparAtributo(c.id)}">${escapar(c.nome)}</option>`)
    .join('');

  /* A lista vem primeiro de proposito: quem abre esta tela quase sempre quer
     pausar ou remover o que ja existe, e nao cadastrar mais uma. Com o
     formulario em cima, era preciso rolar cinco campos vazios para chegar nela. */
  return `${lista}
    <p class="form-dica">Todo mês, no dia escolhido, o app lança sozinho quando
      você o abre.</p>
    <div class="form-sec">Nova conta fixa</div>
    <label class="campo">
      <span>Descrição</span>
      <input id="fixa-descricao" type="text" placeholder="Aluguel" autocomplete="off">
    </label>
    <label class="campo">
      <span>Valor</span>
      <input id="fixa-valor" type="text" inputmode="decimal" placeholder="0,00">
    </label>
    <label class="campo">
      <span>Categoria</span>
      <select id="fixa-categoria">${categorias}</select>
    </label>
    <label class="campo">
      <span>Dia do mês</span>
      <input id="fixa-dia" type="number" min="1" max="31" placeholder="5">
    </label>
    <label class="campo">
      <span>Conta</span>
      <select id="fixa-conta"><option value="">sem conta</option>${contas}</select>
    </label>
    <div class="form-erro" id="fixa-erro" role="alert" hidden></div>
    <button class="btn-principal" id="fixa-criar">Criar conta fixa</button>`;
}

/* A conta escolhida num select de conta; '' é "sem conta" e dá null. Conta de
   backup sem id gravaria "sem conta" calado, e por isso é recusada. */
function contaDoSelect(valor) {
  if (!valor) return null;
  const conta = D.obterConta(valor);
  if (!conta || conta.id === null || conta.id === undefined) {
    throw new Error('Essa conta veio com defeito do backup. Escolha outra ou "sem conta".');
  }
  return conta;
}

function salvarFixa() {
  const erro = $('#fixa-erro');
  const falhar = (mensagem) => { erro.textContent = mensagem; erro.hidden = false; };

  const descricao = $('#fixa-descricao').value.trim();
  const valorCentavos = lerCentavos($('#fixa-valor').value);
  const diaDoMes = Number($('#fixa-dia').value);
  const conta = $('#fixa-conta').value;

  // Tudo conferido antes da pergunta: não se pergunta sobre o que não vai
  // ser criado.
  if (!descricao) return falhar('Dê uma descrição, como "aluguel".');
  if (!(valorCentavos > 0)) return falhar('Informe um valor maior que zero.');
  if (!Number.isInteger(diaDoMes) || diaDoMes < 1 || diaDoMes > 31) {
    return falhar('O dia do mês precisa ser um número de 1 a 31.');
  }

  let escolhida;
  try {
    escolhida = contaDoSelect(conta);
  } catch (e) {
    return falhar(e.message);
  }

  const hoje = isoHoje();
  const competencia = hoje.slice(0, 7);
  const [ano, mes, dia] = hoje.split('-').map(Number);
  // Mesmo ajuste de mês curto que a materialização usa: dia 31 vence no 30.
  const chegou = Regras.diaValido(ano, mes, diaDoMes) <= dia;
  // Cancelar e Esc dão a mesma resposta no confirm(), então a saída sem querer
  // tem de ser a que não gasta: lançar o aluguel em dobro é o pior erro daqui.
  const lancarAgora = chegou && confirm(
    `Lançar ${descricao} de ${MESES[mes - 1]} agora?\n\n`
    + 'OK: lançar agora.\nCancelar: já lancei à mão.');

  try {
    D.criarRecorrencia({
      valorCentavos,
      diaDoMes,
      descricao,
      categoria: $('#fixa-categoria').value || 'outros',
      // O id como está na conta: um de backup pode não ser número.
      contaId: escolhida ? escolhida.id : null,
      // Do começo do mês: assim o mês corrente conta, e nenhum anterior.
      inicioEm: `${competencia}-01`,
      // Gravada já na criação: corrigir depois abriria espaço para o
      // lançamento sair em dobro.
      // Sem o `chegou &&`, a fixa que ainda vai vencer pularia este mês.
      ultimaCompetencia: chegou && !lancarAgora ? competencia : null,
    });
  } catch (e) {
    return falhar(e.message);
  }
  fecharForm();
  renderizar();   // materializa o que já venceu
}

/* Pausar e remover pedem confirmação; a folha é remontada em seguida. */
function mexerNaFixa(id, remover) {
  const r = D.obterRecorrencia(id);
  if (!r) return;
  const pergunta = remover
    ? `Remover a conta fixa "${r.descricao}"? Os lançamentos que ela já criou `
      + 'ficam no histórico.'
    : `Pausar "${r.descricao}"? Ela deixa de ser lançada e não dá para retomar `
      + 'por aqui. O que já foi lançado continua.';
  if (!confirm(pergunta)) return;
  if (remover) D.removerRecorrencia(r.id);
  else D.pausarRecorrencia(r.id);
  abrirForm('Contas fixas', formFixas());
  renderizar();
}

/* O dataset e o <select> só devolvem texto, e o lançamento guarda o id como ele
   está na conta. Number() não serve de ponte: um id com aspas vira NaN, e aí o
   botão Pagar deixa de achar o cartão — nem paga, nem avisa. */
function idDaConta(valor) {
  const c = D.obterConta(valor);
  return c ? c.id : valor;
}

/* A conta marcada em "Pagar com", por extenso: nome inteiro e saldo. */
function saldoDaOrigem(id) {
  const c = D.obterConta(id);
  return c ? `${c.nome} · saldo de ${brl(D.saldoConta(c.id))}` : '';
}

/* O botão diz o que o campo diz; sem valor que preste, não promete cifra. */
const rotuloDePagar = (centavos) => (centavos > 0 ? `Pagar ${brl(centavos)}` : 'Pagar');

function formPagarFatura(cartaoId, faturaEm) {
  const cartao = D.obterConta(cartaoId);
  const totalDaFatura = D.totalFatura(cartaoId, faturaEm);
  const restante = D.restanteDaFatura(cartaoId, faturaEm);
  /* Com pagamento parcial, o número em destaque é o que falta — o mesmo do
     campo e do botão. O total vai junto, dito como total. */
  const cifra = restante < totalDaFatura
    ? `faltam <strong>${brl(restante)}</strong> de ${brl(totalDaFatura)}`
    : `<strong>${brl(totalDaFatura)}</strong>`;
  const origens = D.contas().filter((c) => c.tipo !== 'cartao');

  if (!origens.length) {
    return `<p class="form-dica">Você precisa de uma conta (corrente, poupança
      ou dinheiro) para pagar a fatura. Crie uma no menu, em Contas e cartões.</p>`;
  }

  /* Só o nome: o <select> não quebra linha, e nome + saldo saía cortado em
     tela estreita. O saldo vai na linha de baixo.
     `escaparAtributo` no value porque o id da conta de ORIGEM vem do acervo:
     uma aspa fechava o value cedo, e o pagamento ou morria em "conta NaN não
     existe" (cartão impagável) ou, quando o pedaço restante era o id de outra
     conta, tirava o dinheiro da conta errada sem dizer nada. */
  const opcoes = origens
    .map((c) => `<option value="${escaparAtributo(c.id)}">${escapar(c.nome)}</option>`)
    .join('');

  return `
    <p class="form-dica">Fatura do <strong>${escapar(cartao.nome)}</strong> que vence
      ${dataExtenso(faturaEm)}: ${cifra}.</p>
    <label class="campo">
      <span>Pagar com</span>
      <select id="pagar-origem">${opcoes}</select>
    </label>
    <p class="form-dica" id="pagar-saldo" aria-live="polite">${escapar(saldoDaOrigem(origens[0].id))}</p>
    <label class="campo">
      <span>Valor</span>
      <input id="pagar-valor" type="text" inputmode="decimal"
             data-inicial="${escaparAtributo(emCampo(restante))}"
             value="${escaparAtributo(emCampo(restante))}">
    </label>
    <p class="form-dica">Pagar a fatura não é uma despesa nova — as compras já
      foram contadas nas categorias delas. Isso só move o dinheiro.</p>
    <div class="form-erro" id="pagar-erro" hidden></div>
    <button class="btn-principal" id="pagar-confirmar"
            data-cartao="${escaparAtributo(cartaoId)}"
            data-fatura="${escaparAtributo(faturaEm)}">
      ${rotuloDePagar(restante)}</button>`;
}

/* A cifra mudou com a folha aberta: desenha de novo, sem perder o que a
   pessoa já tinha escolhido. Sem repor a conta, o segundo toque tiraria o
   dinheiro da primeira da lista. */
function redesenharPagamento(cartaoId, faturaEm) {
  const origem = $('#pagar-origem').value;
  const campo = $('#pagar-valor');
  const digitado = campo.value !== campo.dataset.inicial ? campo.value : null;

  abrirForm('Pagar fatura', formPagarFatura(cartaoId, faturaEm));
  $('#pagar-origem').value = origem;
  $('#pagar-saldo').textContent = saldoDaOrigem(origem);
  if (digitado !== null) {
    $('#pagar-valor').value = digitado;
    $('#pagar-confirmar').textContent = rotuloDePagar(lerCentavos(digitado));
  }
  $('#pagar-erro').textContent = 'O que falta pagar mudou enquanto a folha '
    + 'estava aberta. Confira o valor e toque em Pagar de novo.';
  $('#pagar-erro').hidden = false;
}

function confirmarPagamento(cartaoId, faturaEm) {
  const erro = $('#pagar-erro');
  const falhar = (mensagem) => { erro.textContent = mensagem; erro.hidden = false; };

  /* Relê antes de comparar: a aba congelada não recebe o `storage`. Zerado não
     redesenha — o pagarFatura recusa e diz por quê. */
  D.recarregar();
  const restante = D.restanteDaFatura(cartaoId, faturaEm);
  if (restante > 0 && emCampo(restante) !== $('#pagar-valor').dataset.inicial) {
    redesenharPagamento(cartaoId, faturaEm);
    return;
  }
  // Nunca deixar passar sem valor: o pagarFatura leria como "pague o restante".
  const centavos = lerCentavos($('#pagar-valor').value);
  if (!(centavos > 0)) return falhar('Informe um valor maior que zero.');

  try {
    /* `idDaConta` e não `Number`: o <select> só devolve texto, e a conta guarda
       o id como ele está no acervo. Com `Number`, id que não é número vira NaN
       e a fatura não fecha; e um id cortado como `3` pagaria pela conta errada. */
    D.pagarFatura(cartaoId, idDaConta($('#pagar-origem').value), faturaEm,
      isoHoje(), centavos);
  } catch (e) {
    return falhar(e.message);
  }
  fecharForm();
  renderizar();
}

/* -------------------------------------------------------- transferência --- */

/* Não usa D.contas(): um null vindo de backup a faz estourar, e isto roda ao
   abrir a folha do +, o caminho principal do app. Conta sem id também fica
   fora, porque não há como apontar para ela. O cartão vai para o fim para não
   ser a origem já marcada. */
function contasParaTransferir() {
  return D.estado().contas
    .filter((c) => c && !c.arquivada && c.id !== null && c.id !== undefined)
    .sort((a, b) => (a.tipo === 'cartao') - (b.tipo === 'cartao')
      || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
}

const destinoEhCartao = (id) => D.obterConta(id)?.tipo === 'cartao';

function formTransferir() {
  const contas = contasParaTransferir();
  const opcoes = (marcada) => contas.map((c, i) => `<option value="${
    escaparAtributo(c.id)}"${i === marcada ? ' selected' : ''}>${
    escapar(c.nome)}</option>`).join('');

  return `
    <label class="campo">
      <span>De</span>
      <select id="transf-origem">${opcoes(0)}</select>
    </label>
    <label class="campo">
      <span>Para</span>
      <select id="transf-destino">${opcoes(1)}</select>
    </label>
    <p class="form-dica" id="transf-aviso" aria-live="polite"${
  destinoEhCartao(contas[1]?.id) ? '' : ' hidden'}>Transferir para o cartão não
      quita a fatura. Para pagar, use o botão Pagar em Faturas em aberto.</p>
    <label class="campo">
      <span>Valor</span>
      <input id="transf-valor" type="text" inputmode="decimal" placeholder="0,00">
    </label>
    <label class="campo">
      <span>Descrição (opcional)</span>
      <input id="transf-descricao" type="text">
    </label>
    <div class="form-erro" id="transf-erro" role="alert" hidden></div>
    <button class="btn-principal" id="transf-confirmar" type="button">Transferir</button>`;
}

function confirmarTransferencia() {
  const erro = $('#transf-erro');
  // O select só devolve texto, e o lançamento guarda o id como está na conta.
  const idDe = (campo) => idDaConta($(campo).value);
  try {
    D.transferir({
      valorCentavos: lerCentavos($('#transf-valor').value),
      origemId: idDe('#transf-origem'),
      destinoId: idDe('#transf-destino'),
      data: isoHoje(),
      descricao: $('#transf-descricao').value.trim(),
    });
  } catch (e) {
    erro.textContent = e.message;
    erro.hidden = false;
    return;
  }
  fecharForm();
  renderizar();
}

/* ----------------------------------------------------- corrigir lançamento */

/* O que cada campo da folha mostra. Vai também no `data-inicial` de cada um,
   para o salvar saber o que a pessoa mudou: só isso vai ao editar. Reenviar a
   data ou a conta de sempre recalcularia a fatura com o fechamento de hoje. */
function camposDaFolha(l) {
  return {
    valor: Number.isInteger(l.valorCentavos) ? emCampo(l.valorCentavos) : '',
    categoria: String(l.categoria ?? 'outros'),
    descricao: String(l.descricao ?? ''),
    data: /^\d{4}-\d{2}-\d{2}$/.test(l.data) ? l.data : '',
    conta: String(l.contaId ?? ''),
  };
}

/* Por que há campo travado; vazio quando não há. Na parcela são valor, data e
   conta. Na fatura coberta o valor fica aberto, porque aumentar pode (a fatura
   reabre) e o editar recusa se baixar; data e conta seguem travadas. */
function travaDaFolha(l) {
  if (l.parcelaGrupo) {
    return 'Numa parcela só dá para mudar descrição e categoria: o resto faria '
      + 'a soma das parcelas divergir do total comprado.';
  }
  if (l.tipo === 'gasto' && l.faturaEm && D.faturaPaga(l.contaId, l.faturaEm)) {
    return 'A fatura já foi paga: data e conta não mudam, e o valor só aumenta. '
      + 'Para o resto, apague o pagamento antes.';
  }
  return '';
}

/* Transferência e pagamento de fatura não se corrigem, mas continuam podendo
   ser apagados — esta folha é o único caminho para isso. */
function resumoDeTransferencia(l) {
  const nomeDaConta = (id) => {
    const c = D.obterConta(id);
    return c ? escapar(c.nome) : 'conta desconhecida';
  };
  const data = camposDaFolha(l).data;
  const aviso = l.faturaEm
    ? `<p class="form-dica">Pagamento de fatura não se corrige: apague e pague
        de novo. Ao apagar, a fatura do ${nomeDaConta(l.contaDestinoId)} volta a
        ficar em aberto.</p>`
    : '<p class="form-dica">Transferência não se corrige: apague e refaça.</p>';

  return `
    <p class="form-dica"><strong>${escapar(l.descricao)}</strong><br>
      ${brl(l.valorCentavos)}${data ? ` · ${dataExtenso(data)}` : ''}<br>
      de ${nomeDaConta(l.contaId)} para ${nomeDaConta(l.contaDestinoId)}</p>
    ${aviso}`;
}

function camposEditaveis(l) {
  const atual = camposDaFolha(l);
  const trava = travaDaFolha(l);
  const travado = trava ? ' disabled' : '';
  const valorTravado = l.parcelaGrupo ? ' disabled' : '';
  const opcao = (valor, rotulo, marcado) => `<option value="${escaparAtributo(valor)}"${
    String(valor) === marcado ? ' selected' : ''}>${escapar(rotulo)}</option>`;

  // A categoria e a conta atuais entram mesmo fora da lista (backup, conta
  // arquivada): sem a opção, o select marcaria outra e o salvar a trocaria.
  const categorias = [...(l.tipo === 'receita'
    ? Parser.CATEGORIAS_RECEITA : Parser.CATEGORIAS_GASTO)];
  if (!categorias.includes(atual.categoria)) categorias.push(atual.categoria);

  const contas = D.contas(true)
    .filter((c) => !c.arquivada || String(c.id) === atual.conta);
  const sumida = atual.conta && !contas.some((c) => String(c.id) === atual.conta)
    ? opcao(atual.conta, 'conta não encontrada', atual.conta) : '';

  /* O botão de apagar vive nesta folha, então é aqui que a pessoa decide entre
     duas linhas iguais. Dizer que esta foi lançada sozinha é o que responde
     "qual das duas eu apago". Remover o lançamento não cancela a fixa. */
  const origem = l.recorrenciaId
    ? `<p class="form-dica">Lançado sozinho por uma conta fixa. Apagar tira só
        este mês; a fixa continua no menu, em Contas fixas.</p>`
    : '';

  return `${origem}
    <label class="campo">
      <span>Descrição</span>
      <input id="edit-descricao" type="text" autocomplete="off"
             data-inicial="${escaparAtributo(atual.descricao)}"
             value="${escaparAtributo(atual.descricao)}">
    </label>
    <label class="campo">
      <span>Categoria</span>
      <select id="edit-categoria"
              data-inicial="${escaparAtributo(atual.categoria)}">${categorias
    .map((c) => opcao(c, Parser.ROTULOS[c] || c, atual.categoria)).join('')}</select>
    </label>
    ${trava ? `<p class="form-dica">${trava}</p>` : ''}
    <label class="campo">
      <span>Valor</span>
      <input id="edit-valor" type="text" inputmode="decimal"
             data-inicial="${escaparAtributo(atual.valor)}"
             value="${escaparAtributo(atual.valor)}"${valorTravado}>
    </label>
    <label class="campo">
      <span>Data</span>
      <input id="edit-data" type="date" value="${escaparAtributo(atual.data)}"
             data-inicial="${escaparAtributo(atual.data)}"${travado}>
    </label>
    <label class="campo">
      <span>Conta</span>
      <select id="edit-conta" data-inicial="${escaparAtributo(atual.conta)}"
              ${travado}>${opcao('', 'sem conta', atual.conta)}${contas
    .map((c) => opcao(c.id, c.nome, atual.conta)).join('')}${sumida}</select>
    </label>
    <div class="form-erro" id="edit-erro" role="alert" hidden></div>
    <button class="btn-principal" id="edit-salvar" type="button"
            data-id="${escaparAtributo(l.id)}">Salvar</button>`;
}

function formEditar(id) {
  const l = D.obterLancamento(id);
  if (!l) return '<p class="form-dica">Esse lançamento não existe mais.</p>';

  return `${l.tipo === 'transferencia' ? resumoDeTransferencia(l) : camposEditaveis(l)}
    <button class="btn-apagar" id="edit-apagar" type="button"
            data-id="${escaparAtributo(l.id)}">${Icones.svg('apagar', 18)} Apagar</button>`;
}

function salvarEdicao(id) {
  const erro = $('#edit-erro');
  const falhar = (mensagem) => { erro.textContent = mensagem; erro.hidden = false; };
  if (!D.obterLancamento(id)) return falhar('Esse lançamento não existe mais.');

  /* Contra o que foi desenhado, nunca contra o registro de agora: o ouvinte de
     `storage` o relê com a folha aberta, e o que a outra aba mudou pareceria
     mudado aqui e voltaria ao valor velho. */
  const campo = (nome) => $(`#edit-${nome}`);
  const mudou = (nome) => !campo(nome).disabled
    && campo(nome).value !== campo(nome).dataset.inicial;

  // Chave ausente não mexe: só entra o que a pessoa mudou.
  const campos = {};
  if (mudou('descricao')) campos.descricao = campo('descricao').value;
  if (mudou('categoria')) campos.categoria = campo('categoria').value;
  if (mudou('valor')) {
    // O campo é texto e o editar só aceita inteiro de centavos.
    const centavos = lerCentavos(campo('valor').value);
    if (!(centavos > 0)) return falhar('Informe um valor maior que zero.');
    campos.valorCentavos = centavos;
  }
  if (mudou('data') || mudou('conta')) {
    // Conta nova também recalcula a fatura, e para isso a data precisa existir.
    if (!campo('data').value) return falhar('Informe a data.');
    if (mudou('data')) campos.data = campo('data').value;
  }

  try {
    if (mudou('conta')) {
      const conta = contaDoSelect(campo('conta').value);
      campos.contaId = conta ? conta.id : null;
    }
    D.editar(id, campos);
  } catch (e) {
    return falhar(e.message);
  }
  fecharForm();
  renderizar();
}

/* --------------------------------------------------------------- navegação */

function trocarTela(qual) {
  const inicio = qual === 'inicio';
  $('#tela-inicio').hidden = !inicio;
  $('#tela-transacoes').hidden = inicio;
  $('#nav-inicio').setAttribute('aria-current', inicio ? 'page' : 'false');
  $('#nav-transacoes').setAttribute('aria-current', inicio ? 'false' : 'page');
  document.querySelector('main').scrollTop = 0;
}

/* ------------------------------------------------------------------ início */

/* Outra aba gravou (`key` nulo é o armazenamento limpo): a parada relê e
   redesenha. Nunca grava: um ouvinte que grava fica ecoando entre as abas.
   A folha de formulário aberta fica como está, para não jogar fora o que a
   pessoa está digitando. */
const atualizar = () => {
  D.recarregar();
  desenhar();   // não renderizar(): a materialização das fixas grava
};

window.addEventListener('storage', (e) => {
  if (e.key !== null && e.key !== D.CHAVE) return;
  atualizar();
});

/* Só o `storage` não basta: aba congelada em segundo plano não roda tarefa
   nenhuma e o evento não é reenviado na volta; a restaurada do bfcache perdeu
   todos. No celular é o caso comum, então a volta à tela também relê. */
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) atualizar();
});
window.addEventListener('pageshow', (e) => { if (e.persisted) atualizar(); });

let promptInstalar = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  promptInstalar = e;
  $('#instalar').hidden = false;
});

const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const jaInstalado = () => window.matchMedia('(display-mode: standalone)').matches
  || window.navigator.standalone === true;

/* O backup mora AQUI, e não no ouvinte do #instalar, porque as duas entradas
   do caminho Android — o botão do topo e a ação da barra de aviso — passam por
   esta função.

   Exportar vem antes do prompt e sem nenhum await no meio: o `prompt()` só vale
   enquanto o gesto da pessoa é recente, e uma espera aqui gastaria o gesto e
   faria o Chrome recusar o pedido.

   O que a restrição exige de `exportar()` é só isto: o CLIQUE no download tem
   de acontecer dentro do gesto, sem await antes dele. Não exige que a função
   inteira caiba num tique — a revogação do endereço, que vem depois do clique,
   é adiada de propósito (ver `exportar()`), e adiá-la preserva o gesto
   igualmente. Quem ler "síncrona" como "tudo no mesmo tique" vai devolver o
   defeito que essa revogação adiada conserta. */
async function instalarApp() {
  const pedido = promptInstalar;
  if (!pedido) return;
  promptInstalar = null;   // cada evento só serve uma vez
  if (temLancamentos()) {
    exportar();
    /* A barra está à vista sempre que chegamos aqui com dados: ela só se
       esconde no app instalado, e no app instalado não há
       `beforeinstallprompt` para o `pedido` acima existir. */
    $('#aviso-armazenamento-como').textContent = AVISO_DO_BACKUP;
    /* Não estar escondida não é o mesmo que estar na tela. Pelo #instalar, que
       mora no cabeçalho fixo, a lista pode estar rolada e a barra — que fica no
       topo do <main> — ter saído por cima; logo em seguida o prompt nativo
       cobre a página. Quem mais precisa do plano B da frase acima é justamente
       quem teve o download recusado em silêncio, e essa pessoa não pode ser a
       que menos o lê. Pela barra isso não custa nada: ela já está à vista. */
    document.querySelector('main').scrollTop = 0;
  }
  pedido.prompt();
  await pedido.userChoice;
  $('#instalar').hidden = true;
}

document.addEventListener('DOMContentLoaded', () => {
  renderizar();
  $('#btn-enviar').innerHTML = Icones.svg('enviar', 20);
  // O HTML estático só diz qual ícone quer; o desenho vem de icones.js.
  document.querySelectorAll('.ico').forEach((el) => {
    el.innerHTML = Icones.svg(el.dataset.icone, Number(el.dataset.tamanho));
  });

  $('#mes-ant').addEventListener('click', () => moverMes(-1));
  $('#mes-prox').addEventListener('click', () => { if (!ehMesCorrente()) moverMes(1); });

  $('#nav-inicio').addEventListener('click', () => trocarTela('inicio'));
  $('#nav-transacoes').addEventListener('click', () => trocarTela('transacoes'));

  $('#fab').addEventListener('click', abrirFolha);
  $('#veu').addEventListener('click', () => { fecharFolha(); fecharForm(); });
  $('#form').addEventListener('submit', (e) => { e.preventDefault(); enviar(); });
  $('#btn-transferir').addEventListener('click', () => {
    fecharFolha();
    abrirForm('Transferir entre contas', formTransferir());
  });

  /* Um ouvinte só para a folha inteira: o passo do valor é remontado a cada
     categoria escolhida, então prender ouvinte em cada tecla vazaria um por
     render. */
  $('#folha').addEventListener('click', (e) => {
    const tile = e.target.closest('.tile-cat');
    if (tile) { irParaPasso('valor', tile.dataset.cat); return; }

    if (e.target.closest('#btn-voltar')) { irParaPasso('grade'); return; }

    const chip = e.target.closest('.chip-conta');
    if (chip) {
      for (const outro of $('#passo-valor').querySelectorAll('.chip-conta')) {
        outro.classList.remove('ativo');
        outro.setAttribute('aria-pressed', 'false');
      }
      chip.classList.add('ativo');
      chip.setAttribute('aria-pressed', 'true');
      return;
    }

    if (e.target.closest('#btn-lancar')) { lancarPelaGrade(); return; }

    const tecla = e.target.closest('.tecla');
    if (tecla) { apertarTecla(tecla.dataset.tecla); }
  });

  $('#dicas').addEventListener('click', (e) => {
    const b = e.target.closest('.dica');
    if (!b) return;
    $('#entrada').value = b.dataset.t;
    enviar();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!$('#folha').hidden) fecharFolha();
    if (!$('#folha-form').hidden) fecharForm();
  });

  // Menu: contas e orçamentos.
  $('#nova-conta').addEventListener('click', () => {
    $('#menu').hidden = true;
    abrirForm('Contas e cartões', formConta());
  });
  $('#orcamentos').addEventListener('click', () => {
    $('#menu').hidden = true;
    abrirForm('Orçamentos do mês', formOrcamento());
  });
  $('#contas-fixas').addEventListener('click', () => {
    $('#menu').hidden = true;
    abrirForm('Contas fixas', formFixas());
  });

  // Um ouvinte só para a folha inteira: o conteúdo é remontado a cada abertura,
  // então prender ouvinte em cada botão vazaria a cada render.
  $('#folha-form').addEventListener('click', (e) => {
    // closest: no toque sobre o ícone, o alvo é o svg e não o botão.
    const apagar = e.target.closest('#edit-apagar');
    const salvarBotao = e.target.closest('#edit-salvar');
    if (apagar) apagarPorId(apagar.dataset.id);
    else if (salvarBotao) salvarEdicao(salvarBotao.dataset.id);
    else if (e.target.id === 'conta-criar') salvarConta();
    else if (e.target.id === 'proteger-dados') protegerDados(e.target);
    else if (e.target.id === 'orc-salvar') salvarOrcamentos();
    else if (e.target.id === 'fixa-criar') salvarFixa();
    else if (e.target.id === 'transf-confirmar') confirmarTransferencia();
    else if (e.target.classList.contains('btn-pausar-fixa')) {
      mexerNaFixa(e.target.dataset.fixa, false);
    } else if (e.target.classList.contains('btn-remover-fixa')) {
      mexerNaFixa(e.target.dataset.fixa, true);
    } else if (e.target.id === 'pagar-confirmar') {
      confirmarPagamento(idDaConta(e.target.dataset.cartao), e.target.dataset.fatura);
    } else if (e.target.classList.contains('btn-arquivar')) {
      const c = D.obterConta(e.target.dataset.conta);
      if (c && confirm(`Arquivar "${c.nome}"? O histórico continua; ela só sai `
        + 'da lista do dia a dia.')) {
        D.arquivarConta(c.id);
        abrirForm('Contas e cartões', formConta());
        renderizar();
      }
    }
  });

  $('#folha-form').addEventListener('input', (e) => {
    if (e.target.id === 'pagar-valor') {
      $('#pagar-confirmar').textContent = rotuloDePagar(lerCentavos(e.target.value));
    }
  });

  $('#folha-form').addEventListener('change', (e) => {
    // Fechamento e vencimento só fazem sentido em cartão.
    if (e.target.id === 'conta-tipo') {
      $('#campos-cartao').hidden = e.target.value !== 'cartao';
    }
    if (e.target.id === 'pagar-origem') {
      /* Sem `Number`, como no `transf-destino` logo abaixo: `saldoDaOrigem` já
         resolve o id por `D.obterConta`, e o Number virava NaN num id que não é
         número — a linha do saldo sumia justo ao escolher a conta. */
      $('#pagar-saldo').textContent = saldoDaOrigem(e.target.value);
    }
    if (e.target.id === 'transf-destino') {
      $('#transf-aviso').hidden = !destinoEhCartao(e.target.value);
    }
  });

  // Botão "Pagar" no cartão de faturas.
  document.querySelector('main').addEventListener('click', (e) => {
    const b = e.target.closest('.btn-pagar');
    if (!b) return;
    e.stopPropagation();
    abrirForm('Pagar fatura',
      formPagarFatura(idDaConta(b.dataset.cartao), b.dataset.fatura));
  });

  /* Toque num lançamento (em qualquer tela) abre a folha para corrigir ou
     apagar. O botão Pagar não precisa de guarda aqui: ele não fica dentro de
     uma `.lanc`, então o closest abaixo não o encontra. Uma guarda para ele
     seria código que não protege nada — e, se um dia houver um Pagar dentro da
     linha, o `stopPropagation` do ouvinte acima tampouco resolveria, porque
     não para outro ouvinte do MESMO elemento. */
  document.querySelector('main').addEventListener('click', (e) => {
    const b = e.target.closest('.lanc');
    if (b) abrirForm('Corrigir lançamento', formEditar(b.dataset.id));
  });

  $('#menu-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    $('#menu').hidden = !$('#menu').hidden;
  });
  document.addEventListener('click', () => { $('#menu').hidden = true; });
  $('#menu').addEventListener('click', (e) => e.stopPropagation());

  $('#exportar').addEventListener('click', () => { exportar(); $('#menu').hidden = true; });
  $('#importar').addEventListener('click', () => { $('#arquivo').click(); $('#menu').hidden = true; });
  $('#arquivo').addEventListener('change', (e) => {
    if (e.target.files[0]) importar(e.target.files[0]);
    e.target.value = '';
  });
  /* A oferta da tela vazia abre o MESMO seletor do menu: importar é um caminho
     só. Delegado, e não preso no botão, porque a tela vazia é reescrita a cada
     redesenho — um ouvinte por render vazaria um a cada mês navegado. */
  document.querySelector('main').addEventListener('click', (e) => {
    if (e.target.closest('#importar-backup')) $('#arquivo').click();
  });
  $('#apagar-tudo').addEventListener('click', () => { apagarTudo(); $('#menu').hidden = true; });
  $('#armazenamento').addEventListener('click', () => {
    $('#menu').hidden = true;
    abrirSaudeDoArmazenamento();
  });

  $('#instalar').addEventListener('click', instalarApp);
  $('#aviso-armazenamento-acao').addEventListener('click', agirNoAviso);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW:', e));
  }
});
