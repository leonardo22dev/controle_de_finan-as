/* DOM de mentira para testar interação do PWA em node.
 *
 * Utilitário de teste — vai por `module.exports` e nunca para o navegador.
 *
 * O app monta a interface escrevendo string em `innerHTML` e escuta clique por
 * delegação (um ouvinte na folha, lendo `e.target.closest(...)`). Para testar
 * isso sem navegador, este módulo precisa de três coisas e nada além:
 * ler a string de volta como árvore, achar elemento por id, e propagar clique
 * até a raiz com `e.target` certo.
 *
 * Não é um navegador. Não há layout, CSS, foco real nem ordem de eventos
 * completa. É de propósito: o que ele cobre é a amarração entre o HTML que o
 * app gera e os ouvintes que o app registra, que é onde o bug mora.
 */

'use strict';

const VAZIOS = new Set(['input', 'br', 'img', 'meta', 'link', 'hr', 'source']);

function escaparTexto(s) {
  // Aspas passam cruas, como no innerHTML de um nó de texto no navegador.
  // Escapá-las aqui faria `escapar()` parecer seguro dentro de atributo.
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/* ------------------------------------------------------------- elemento */

function criarElemento(tag, atributos, dono) {
  const attrs = atributos || {};
  const el = {
    tagName: String(tag).toUpperCase(),
    id: attrs.id || '',
    dataset: {},
    filhos: [],
    pai: null,
    style: {},
    disabled: 'disabled' in attrs,
    value: attrs.value === undefined ? '' : attrs.value,
    _classes: new Set(),
    _ouvintes: {},
    _texto: '',
    _html: null,          // null = o último a ser escrito foi textContent
  };

  /* Select sem escolha feita: o navegador dá a opção `selected`, senão a
     primeira. Só depois de escrito o `value` passa a valer o que foi escrito.
     Diferença do navegador: o setter aceita um valor que nenhuma opção tem,
     onde o navegador deixaria ''. Nenhum teste pode se apoiar nisso. */
  if (el.tagName === 'SELECT') {
    let escolhido = null;
    Object.defineProperty(el, 'value', {
      get: () => {
        if (escolhido !== null) return escolhido;
        const opcoes = todos(el, 'option');
        const marcada = opcoes.find((o) => 'selected' in o.atributos) || opcoes[0];
        return marcada ? marcada.value : '';
      },
      set: (v) => { escolhido = String(v); },
    });
  }

  for (const [chave, valor] of Object.entries(attrs)) {
    if (chave.startsWith('data-')) {
      // data-nome-composto -> dataset.nomeComposto, como no navegador
      const nome = chave.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      el.dataset[nome] = valor;
    }
  }
  if (attrs.class) {
    for (const c of String(attrs.class).split(/\s+/)) if (c) el._classes.add(c);
  }

  let escondido = 'hidden' in attrs;
  Object.defineProperty(el, 'hidden', {
    get: () => escondido,
    set: (v) => {
      escondido = !!v;
      // No navegador, elemento em subárvore escondida perde o foco e ele volta
      // para o <body>. Sem isso, um teste de foco passaria achando que o foco
      // continua num botão que ninguém mais alcança.
      if (escondido && dono && dono._focado && contem(el, dono._focado)) {
        dono._focado = null;
      }
    },
    configurable: true,
  });

  el.classList = {
    contains: (c) => el._classes.has(c),
    add: (...cs) => cs.forEach((c) => el._classes.add(c)),
    remove: (...cs) => cs.forEach((c) => el._classes.delete(c)),
    toggle: (c, forcar) => {
      const ligar = forcar === undefined ? !el._classes.has(c) : !!forcar;
      if (ligar) el._classes.add(c); else el._classes.delete(c);
      return ligar;
    },
  };

  Object.defineProperty(el, 'className', {
    get: () => [...el._classes].join(' '),
    set: (v) => {
      el._classes = new Set(String(v).split(/\s+/).filter(Boolean));
    },
  });

  Object.defineProperty(el, 'textContent', {
    get: () => el._texto,
    set: (v) => {
      el._texto = String(v);
      el._html = null;
      el.filhos = [];
    },
  });

  // `escapar()` do app faz: createElement -> textContent = s -> lê innerHTML.
  // Por isso o getter devolve o texto escapado quando foi textContent o
  // último a ser escrito.
  Object.defineProperty(el, 'innerHTML', {
    get: () => (el._html === null ? escaparTexto(el._texto) : el._html),
    set: (v) => {
      el._html = String(v);
      el._texto = '';
      el.filhos = [];
      montarArvore(el._html, el, dono);
    },
  });

  /* Guarda os atributos crus, para `getAttribute` devolver qualquer um — os
     consertos de acessibilidade se verificam lendo aria-*, que nunca virou
     propriedade do elemento. */
  el.atributos = { ...attrs };

  el.setAttribute = (nome, valor) => {
    el.atributos[nome] = String(valor);
    if (nome === 'hidden') el.hidden = true;
    else if (nome === 'disabled') el.disabled = true;
    else if (nome.startsWith('data-')) {
      const n = nome.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      el.dataset[n] = valor;
    } else if (nome === 'class') el.className = valor;
    else if (nome === 'id') el.id = valor;
  };

  el.removeAttribute = (nome) => {
    delete el.atributos[nome];
    if (nome === 'hidden') el.hidden = false;
    else if (nome === 'disabled') el.disabled = false;
  };

  el.getAttribute = (nome) => {
    if (nome === 'id') return el.id || null;
    if (nome === 'class') return el.className || null;
    return nome in el.atributos ? el.atributos[nome] : null;
  };

  el.appendChild = (filho) => {
    filho.pai = el;
    el.filhos.push(filho);
    return filho;
  };

  el.addEventListener = (tipo, fn) => {
    (el._ouvintes[tipo] = el._ouvintes[tipo] || []).push(fn);
  };

  el.focus = () => {
    if (dono) dono._focado = el;
  };

  el.scrollTop = 0;

  /* O navegador não calcula caixa dentro de subárvore escondida, então
     scrollHeight é 0 ali. É o único fato de layout que este utilitário modela,
     porque é de onde vem o bug que ele precisa detectar: rolar a resposta
     ENQUANTO o passo está escondido não rola nada. A altura visível é um
     valor sintético proporcional aos filhos — só o zero/não-zero importa. */
  Object.defineProperty(el, 'scrollHeight', {
    get: () => (visivel(el) ? el.filhos.length * 40 : 0),
    configurable: true,
  });

  el.closest = (seletor) => {
    let atual = el;
    while (atual) {
      if (combina(atual, seletor)) return atual;
      atual = atual.pai;
    }
    return null;
  };

  el.querySelector = (seletor) => primeiro(el, seletor);
  el.querySelectorAll = (seletor) => todos(el, seletor);

  /* Dispara o clique como o navegador: os ouvintes do próprio elemento e
     depois os de cada ancestral, sempre com `e.target` no elemento clicado.
     É disso que a delegação de eventos do app depende — sem a subida, um
     ouvinte registrado na folha nunca veria o toque no botão. */
  el.click = () => {
    const evento = {
      target: el,
      currentTarget: el,
      stopPropagation: () => { evento._parou = true; },
      preventDefault: () => {},
      _parou: false,
    };
    let atual = el;
    while (atual && !evento._parou) {
      evento.currentTarget = atual;
      for (const fn of atual._ouvintes.click || []) fn(evento);
      atual = atual.pai;
    }
    return evento;
  };

  el.dispatchEvent = (tipo) => {
    const evento = { target: el, currentTarget: el, preventDefault: () => {},
      stopPropagation: () => {} };
    let atual = el;
    while (atual) {
      evento.currentTarget = atual;
      for (const fn of atual._ouvintes[tipo] || []) fn(evento);
      atual = atual.pai;
    }
  };

  return el;
}

/* Um elemento está visível quando nem ele nem nenhum ancestral está escondido. */
function visivel(el) {
  let atual = el;
  while (atual) {
    if (atual.hidden) return false;
    atual = atual.pai;
  }
  return true;
}

function contem(pai, candidato) {
  let atual = candidato;
  while (atual) {
    if (atual === pai) return true;
    atual = atual.pai;
  }
  return false;
}

/* ------------------------------------------------------------- seletores */

/* Casa um seletor simples ou composto: `div`, `#id`, `.classe`,
   `.chip-conta.ativo`, `button.tecla`. O app pergunta "qual conta está
   marcada" com `.chip-conta.ativo`, então duas classes no mesmo seletor
   precisam funcionar — sem isso a busca devolve null e o app parece errado
   quando o errado é este utilitário. */
function combina(el, seletor) {
  if (!seletor) return false;

  const partes = seletor.trim().match(/[#.]?[^#.\s]+/g);
  if (!partes) return false;

  return partes.every((parte) => {
    if (parte.startsWith('#')) return el.id === parte.slice(1);
    if (parte.startsWith('.')) return el.classList.contains(parte.slice(1));
    return el.tagName === parte.toUpperCase();
  });
}

function caminhar(raiz, visita) {
  for (const f of raiz.filhos) {
    if (visita(f) === false) return false;
    if (caminhar(f, visita) === false) return false;
  }
  return true;
}

function primeiro(raiz, seletor) {
  let achado = null;
  caminhar(raiz, (el) => {
    if (combina(el, seletor)) { achado = el; return false; }
    return true;
  });
  return achado;
}

function todos(raiz, seletor) {
  const lista = [];
  caminhar(raiz, (el) => { if (combina(el, seletor)) lista.push(el); return true; });
  return lista;
}

/* ------------------------------------------------------------- analisador */

const ETIQUETA = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)(\/?)>/g;
const ATRIBUTO = /([a-zA-Z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/g;

function lerAtributos(texto) {
  const attrs = {};
  if (!texto) return attrs;
  let m;
  ATRIBUTO.lastIndex = 0;
  while ((m = ATRIBUTO.exec(texto)) !== null) {
    const valor = m[2] !== undefined ? m[2]
      : m[3] !== undefined ? m[3]
        : m[4] !== undefined ? m[4] : '';
    // O navegador decodifica as entidades do valor do atributo.
    attrs[m[1].toLowerCase()] = valor.replace(/&(quot|lt|gt|amp);/g,
      (_, e) => ({ quot: '"', lt: '<', gt: '>', amp: '&' }[e]));
  }
  return attrs;
}

/* Lê a string de HTML que o app escreveu e pendura os elementos em `pai`.
   Não é um analisador completo: reconhece etiqueta de abertura com atributos,
   fechamento e elemento vazio. É o suficiente para o HTML que o app gera, que
   é sempre escrito por ele mesmo — não vem de fora. */
function montarArvore(html, pai, dono) {
  const donoEfetivo = dono || pai._dono || null;
  const pilha = [pai];
  let m;
  ETIQUETA.lastIndex = 0;

  let ultimoFim = 0;
  while ((m = ETIQUETA.exec(html)) !== null) {
    const [bruto, barra, tag, attrsTexto, autoFecha] = m;

    // Texto solto entre etiquetas vira textContent do pai corrente.
    const entre = html.slice(ultimoFim, m.index).trim();
    if (entre) {
      const topo = pilha[pilha.length - 1];
      if (topo && topo !== pai) topo._texto = (topo._texto + ' ' + entre).trim();
    }
    ultimoFim = m.index + bruto.length;

    if (barra) {
      if (pilha.length > 1) pilha.pop();
      continue;
    }

    const el = criarElemento(tag, lerAtributos(attrsTexto), donoEfetivo);
    el._dono = donoEfetivo;
    pilha[pilha.length - 1].appendChild(el);

    if (!autoFecha && !VAZIOS.has(tag.toLowerCase())) pilha.push(el);
  }

  const resto = html.slice(ultimoFim).trim();
  if (resto) {
    const topo = pilha[pilha.length - 1];
    if (topo && topo !== pai) topo._texto = (topo._texto + ' ' + resto).trim();
  }

  return pai;
}

/* ------------------------------------------------------------- a fábrica */

function criarDomFalso() {
  const instancia = { _focado: null };
  const raiz = criarElemento('body', {}, instancia);
  raiz._dono = instancia;

  const document = {
    createElement: (tag) => criarElemento(tag, {}),
    querySelector: (seletor) => primeiro(raiz, seletor),
    querySelectorAll: (seletor) => todos(raiz, seletor),
    getElementById: (id) => primeiro(raiz, '#' + id),
    addEventListener: (tipo, fn) => raiz.addEventListener(tipo, fn),
    body: raiz,
  };

  const porId = (id) => primeiro(raiz, '#' + id);

  const clicar = (id) => {
    const el = porId(id);
    if (!el) throw new Error(`clicar: não achei #${id} na árvore`);
    return el.click();
  };

  const digitar = (id, valor) => {
    const el = porId(id);
    if (!el) throw new Error(`digitar: não achei #${id} na árvore`);
    el.value = String(valor);
    el.dispatchEvent('input');
    el.dispatchEvent('change');
    return el;
  };

  Object.assign(instancia, {
    document,
    raiz,
    porId,
    clicar,
    digitar,
    /* Quem está com o foco agora, ou null (equivalente ao <body>). */
    focado: () => instancia._focado,
    montarArvore: (html, pai) => montarArvore(html, pai || raiz, instancia),
  });

  return instancia;
}

module.exports = { criarDomFalso, montarArvore, criarElemento, escaparTexto };
