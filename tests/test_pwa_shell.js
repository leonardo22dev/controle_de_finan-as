/* Confere a amarração entre app.js, index.html e styles.css.
 *
 *     node tests/test_pwa_shell.js
 *
 * Pega a classe de bug mais silenciosa do PWA: `$('#algo')` que não existe no
 * HTML devolve null e o app quebra só quando aquele caminho é usado — às vezes
 * só no celular de outra pessoa. Também confere se toda classe que o JS gera
 * tem regra no CSS (classe sem estilo = elemento sem aparência).
 */

const fs = require('fs');
const path = require('path');
const { razao, lerTokens } = require('./contraste');
const { criarElemento, montarArvore } = require('./dom-falso');

const PWA = path.join(__dirname, '..', 'pwa');
const ler = (a) => fs.readFileSync(path.join(PWA, a), 'utf8');

const app = ler('app.js');
const html = ler('index.html');
const css = ler('styles.css');
const sw = ler('sw.js');
const manifesto = JSON.parse(ler('manifest.json'));
const gerador = ler('gerar_icones.py');

let passou = 0;
const falhas = [];
const grupo = (n) => console.log('\n[' + n + ']');

function checar(nome, ok, detalhe) {
  if (ok) { passou++; console.log('  ok   ' + nome); }
  else { falhas.push(nome); console.log('  FALHA ' + nome + ' ' + (detalhe === undefined ? '' : detalhe)); }
}

const unicos = (xs) => [...new Set(xs)];

/* Todas as declarações das regras cujo seletor é exatamente este, juntando os
   blocos repetidos e os de dentro de @media. */
function regra(seletor) {
  const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...semComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, s]) => s.split(',').map((x) => x.trim()).includes(seletor))
    .map(([, , corpo]) => corpo).join(';');
}

function capturar(fonte, re, g) {
  const achados = [];
  let m;
  const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  while ((m = r.exec(fonte)) !== null) achados.push(m[g]);
  return unicos(achados);
}

// ---------------------------------------------------------------------------

function testarIds() {
  grupo('ids do JS existem no HTML');

  const idsNoHtml = new Set(capturar(html, /\sid="([^"]+)"/, 1));
  // Os formulários (conta, orçamento, pagamento) são montados em tempo de
  // execução, então os ids deles nascem no app.js, não no index.html. Um id
  // vale se existe num dos dois.
  const idsGeradosPeloJs = new Set(capturar(app, /\sid="([a-z0-9-]+)"/i, 1));
  const idsNoJs = capturar(app, /\$\('#([a-z0-9-]+)'\)/i, 1);

  checar('o JS referencia ids', idsNoJs.length > 10, String(idsNoJs.length));

  const faltando = idsNoJs.filter(
    (id) => !idsNoHtml.has(id) && !idsGeradosPeloJs.has(id),
  );
  checar('todo id usado no JS existe no HTML ou é gerado por ele',
    faltando.length === 0, 'faltando: ' + JSON.stringify(faltando));

  // Os ids criados dinamicamente pelo próprio JS (formulários) não estão no
  // HTML — mas precisam estar no HTML que o JS gera.
  const gerados = ['conta-nome', 'conta-tipo', 'conta-saldo', 'conta-fechamento',
    'conta-vencimento', 'conta-erro', 'conta-criar', 'campos-cartao',
    'orc-salvar', 'pagar-origem', 'pagar-erro', 'pagar-confirmar'];
  const semGeracao = gerados.filter((id) => !app.includes(`id="${id}"`));
  checar('todo id de formulário é gerado pelo JS', semGeracao.length === 0,
    'sem geração: ' + JSON.stringify(semGeracao));
}

function testarContainers() {
  grupo('cada cartão novo tem seu container');

  for (const [cartao, conteudo] of [
    ['card-contas', 'contas-conteudo'],
    ['card-faturas', 'faturas-conteudo'],
    ['card-orcamento', 'orcamento-conteudo'],
  ]) {
    checar(`${cartao} existe no HTML`, html.includes(`id="${cartao}"`));
    checar(`${conteudo} existe no HTML`, html.includes(`id="${conteudo}"`));
    checar(`${conteudo} é preenchido pelo JS`, app.includes(`#${conteudo}`));
  }

  // Lançamento rápido: os dois passos da folha.
  checar('passo da grade existe', html.includes('id="passo-grade"'));
  checar('passo do valor existe', html.includes('id="passo-valor"'));
  checar('grade tem container', html.includes('id="grade-categorias"'));
  checar('passo do valor começa escondido',
    /id="passo-valor"[^>]*hidden/.test(html));
  checar('a grade é preenchida pelo JS', app.includes('#grade-categorias'));
  checar('tile tem estilo', css.includes('.tile-cat'));

  // As pílulas-exemplo que gravavam valor inventado saíram.
  checar('pílula-exemplo de gasto removida',
    !html.includes('data-t="gastei 45 no mercado"'));
  checar('pílula-exemplo de parcelamento removida',
    !html.includes('em 12x no cartão"'));
  checar('pílulas de consulta continuam',
    html.includes('data-t="qual meu saldo?"'));

  // Nascem escondidos: lista vazia de conta/orçamento só ocupa tela.
  for (const cartao of ['card-contas', 'card-faturas', 'card-orcamento']) {
    const re = new RegExp(`id="${cartao}"[^>]*hidden`);
    checar(`${cartao} começa escondido`, re.test(html));
  }
}

function testarScripts() {
  grupo('scripts e cache');

  // Ordem de dependência: regras <- dados <- parser <- icones <- app.
  const ordem = ['./regras.js', './dados.js', './parser.js', './icones.js',
    './app.js']
    .map((a) => html.indexOf(`src="${a}"`));
  checar('todos os scripts estão no HTML', ordem.every((i) => i >= 0),
    JSON.stringify(ordem));
  checar('carregam na ordem de dependência',
    ordem.every((v, i) => i === 0 || v > ordem[i - 1]), JSON.stringify(ordem));

  // Service worker precisa cachear os arquivos novos, senão o app offline
  // continua servindo a versão sem contas.
  for (const a of ['./regras.js', './dados.js', './parser.js', './icones.js',
    './app.js', './styles.css', './index.html']) {
    checar(`sw cacheia ${a}`, sw.includes(`'${a}'`));
  }
  // A versão do cache tem que ter subido: cache-first serviria o antigo.
  checar('versão do cache subiu', /gastos-v([3-9]|\d{2,})/.test(sw),
    (sw.match(/gastos-v\d+/) || ['?'])[0]);
}

function testarClassesTemEstilo() {
  grupo('classes geradas pelo JS têm estilo');

  // Classes que o app.js escreve dentro de template string de HTML.
  const classes = capturar(app, /class="([a-z0-9 _-]+)"/i, 1)
    .flatMap((c) => c.split(/\s+/))
    .filter(Boolean)
    // Estados aplicados como modificador (conferidos um a um mais abaixo) e
    // ganchos usados só para o JS achar o elemento — `.orc-input` é um input
    // dentro de `.campo`, então quem o estiliza é a regra `.campo input`.
    .filter((c) => !['ok', 'alerta', 'estourou', 'entra', 'devendo',
      'orc-input'].includes(c));

  const semEstilo = classes.filter((c) => !css.includes('.' + c));
  checar('toda classe gerada tem regra no CSS', semEstilo.length === 0,
    'sem estilo: ' + JSON.stringify(semEstilo));

  // Os estados do orçamento precisam existir como modificadores.
  for (const estado of ['.orc-barra.alerta', '.orc-barra.estourou',
    '.orc-nota.alerta', '.orc-nota.estourou', '.conta-valor.devendo']) {
    checar(`modificador ${estado} tem estilo`, css.includes(estado));
  }
}

function testarAchadosDaRevisao() {
  grupo('achados da revisão final (CSS)');

  /* 3. A folha do + cresceu ~300px com a grade e o teclado. Sem altura máxima
     nem rolagem, o excedente sai pela borda de cima num aparelho pequeno e o
     botão Lançar fica inalcançável. A folha irmã já tem o padrão certo. */
  checar('a folha do + tem altura máxima',
    /\.folha\s*\{[^}]*max-height/.test(css));
  checar('e rola por dentro',
    /\.folha\s*\{[^}]*overflow-y:\s*auto/.test(css));

  /* 4. O chip de conta decide para onde o dinheiro vai; 36px está abaixo do
     piso de 44px que as restrições globais do plano fixaram. */
  const chip = css.match(/\.chip-conta\s*\{[^}]*min-height:\s*(\d+)px/);
  checar('chip de conta respeita o piso de 44px',
    chip !== null && Number(chip[1]) >= 44,
    chip ? chip[1] + 'px' : 'sem min-height');

  // E a marcação do chip não pode depender só de cor.
  checar('chip marcado se distingue sem depender da cor',
    /\.chip-conta\.ativo\s*\{[^}]*(font-weight|box-shadow|outline)/.test(css));

  // Todo alvo de toque novo cumpre o piso.
  for (const [classe, piso] of [['.tile-cat', 44], ['.tecla', 44],
    ['.btn-voltar', 44], ['.chip-conta', 44], ['.btn-secundario', 44],
    ['.aviso-botao', 44]]) {
    const m = css.match(new RegExp('\\' + classe + '\\s*\\{[^}]*min-height:\\s*(\\d+)px'));
    checar(`${classe} tem ao menos ${piso}px`,
      m !== null && Number(m[1]) >= piso, m ? m[1] + 'px' : 'sem min-height');
  }
}


function testarTema() {
  grupo('tema');

  // Todo token novo precisa de valor nos dois temas, senão o modo escuro
  // herda uma cor pensada para fundo branco.
  for (const token of ['--aviso', '--aviso-bg']) {
    const ocorrencias = (css.match(new RegExp(`${token}:`, 'g')) || []).length;
    checar(`${token} definido em claro e escuro`, ocorrencias >= 2,
      String(ocorrencias));
  }

  checar('modo escuro continua sob prefers-color-scheme',
    css.includes('@media (prefers-color-scheme: dark)'));
}

function testarSistemaVisual() {
  grupo('tokens do sistema visual');

  const claro = lerTokens(css, 'claro');
  const escuro = lerTokens(css, 'escuro');

  const NOVOS = ['--plano', '--marca', '--marca-forte', '--marca-tinta',
    '--escuro', '--escuro-tinta', '--escuro-fraca', '--tinta', '--tinta-2',
    '--tinta-fraca', '--sombra-1', '--sombra-2', '--sombra-acao',
    '--t-micro', '--t-xs', '--t-sm', '--t-md', '--t-lg', '--t-xl', '--t-2xl',
    '--t-3xl', '--t-4xl', '--e1', '--e2', '--e3', '--e4', '--e5', '--e6', '--e7',
    '--raio-sm', '--raio', '--raio-lg', '--raio-pill'];

  // Token esquecido em um tema herda cor pensada para o outro fundo.
  for (const t of NOVOS) {
    checar(`${t} existe no claro`, claro[t] !== undefined, JSON.stringify(claro[t]));
  }
  // O escuro herda o claro como base, então "existe" não basta: o valor precisa
  // ser outro.
  // A lista sai dos próprios tokens: toda cor ou sombra do claro, inclusive a
  // que ainda vai nascer, menos as que são iguais nos dois de propósito.
  const IGUAIS_NOS_DOIS = ['--escuro', '--escuro-tinta', '--escuro-fraca',
    '--s6', '--s-outros'];
  const deCor = Object.keys(claro).filter((t) => /#|rgb|hsl/.test(claro[t])
    && !IGUAIS_NOS_DOIS.includes(t));
  checar('a guarda do escuro enxerga as cores, --borda entre elas',
    deCor.includes('--borda') && deCor.length >= 25, String(deCor.length));
  for (const t of deCor) {
    checar(`${t} tem valor proprio no escuro`,
      escuro[t] !== undefined && escuro[t] !== claro[t], JSON.stringify(escuro[t]));
  }

  // A afirmação de 4,5:1 vira teste.
  for (const [tinta, piso] of [['--tinta', 4.5], ['--tinta-2', 4.5], ['--tinta-fraca', 4.5]]) {
    const r = razao(claro[tinta], '#ffffff');
    checar(`${tinta} passa ${piso}:1 sobre branco`, r >= piso, r.toFixed(2) + ':1');
    const re = razao(escuro[tinta], '#1e1e1e');
    checar(`${tinta} passa ${piso}:1 sobre #1e1e1e`, re >= piso, re.toFixed(2) + ':1');
  }
  for (const [nome, tema, tinta, fundo] of [
    ['texto sobre o acento', claro, '--marca-tinta', '--marca'],
    ['texto sobre o acento (escuro)', escuro, '--marca-tinta', '--marca'],
    ['texto sobre o painel escuro', claro, '--escuro-tinta', '--escuro'],
    ['rotulo sobre o painel escuro', claro, '--escuro-fraca', '--escuro'],
    ['texto sobre o painel escuro (escuro)', escuro, '--escuro-tinta', '--escuro'],
    ['rotulo sobre o painel escuro (escuro)', escuro, '--escuro-fraca', '--escuro'],
  ]) {
    // Token ausente conta como reprovado, sem derrubar a suíte.
    const r = tema[tinta] && tema[fundo] ? razao(tema[tinta], tema[fundo]) : 0;
    checar(`${nome} passa 4,5:1`, r >= 4.5, r.toFixed(2) + ':1');
  }

  // O acento de ação e a cor da primeira categoria não podem se confundir.
  // Vale nos dois temas, cada um contra o seu próprio --s1.
  for (const [nome, tema] of [['claro', claro], ['escuro', escuro]]) {
    const r = razao(tema['--marca'], tema['--s1']);
    checar(`acento e --s1 se separam por luminosidade (${nome})`,
      r >= 1.6, r.toFixed(2) + ':1');
  }

  // Tamanhos que a spec atribui pelo papel, não pelo vizinho mais próximo.
  for (const [classe, token] of [['.saldo-valor', '--t-2xl'],
    ['.valor-visor', '--t-4xl']]) {
    const m = css.match(new RegExp('\\' + classe + '\\s*\\{[^}]*font-size:\\s*var\\((--t-[a-z0-9]+)\\)'));
    checar(`${classe} usa ${token}`, m !== null && m[1] === token,
      m ? m[1] : 'sem font-size');
  }

  // A superfície e os slots categóricos não mudaram.
  checar('superficie clara continua branca', claro['--superficie'] === '#ffffff');
  checar('superficie escura continua #1e1e1e', escuro['--superficie'] === '#1e1e1e');
  checar('slots categoricos intactos',
    claro['--s1'] === '#2a78d6' && claro['--s2'] === '#eb6834'
    && claro['--s3'] === '#1baf7a' && claro['--s4'] === '#eda100');

  // Guarda permanente: todo tamanho de letra sai da escala, inclusive o que
  // vier escrito no atalho `font:`.
  const avulsos = [];
  const semComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, seletor, corpo] of semComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const decl of corpo.split(';').map((d) => d.trim())) {
      const tamanho = /^font-size\s*:/.test(decl)
        && !/^font-size\s*:\s*var\(--t-[a-z0-9]+\)$/.test(decl);
      const atalho = /^font\s*:/.test(decl)
        && !/^font\s*:\s*(inherit$|([a-z0-9]+\s+)*var\(--t-[a-z0-9]+\))/.test(decl);
      if (tamanho || atalho) avulsos.push(`${seletor.trim()} { ${decl} }`);
    }
  }
  checar('nenhum font-size fora da escala', avulsos.length === 0,
    'use var(--t-*) em vez de: ' + JSON.stringify(avulsos));

  // A escala é em rem: em px, a letra ignora o tamanho de fonte que a pessoa
  // escolheu no navegador.
  const escala = Object.keys(claro).filter((t) => t.startsWith('--t-'));
  const emRem = (v) => /^(\d*\.)?\d+rem$/.test(v);
  for (const [nome, tema] of [['claro', claro], ['escuro', escuro]]) {
    const foraDeRem = escala.filter((t) => !emRem(tema[t]))
      .map((t) => `${t}: ${tema[t]}`);
    checar(`toda a escala de tipo está em rem (${nome})`,
      escala.length > 0 && foraDeRem.length === 0, JSON.stringify(foraDeRem));
  }
  // --t-lg é a letra de #entrada e .campo input: abaixo de 16px o Safari do
  // iPhone dá zoom ao focar o campo.
  checar('--t-lg vale ao menos 1rem',
    emRem(claro['--t-lg'] || '') && parseFloat(claro['--t-lg']) >= 1,
    '--t-lg: ' + claro['--t-lg']);

  // Movimento.
  checar('ha transicao em estado tocavel',
    /transition:[^;]*(140|160)ms/.test(css), 'nenhuma transicao de 160ms');
  checar('a troca de passo tem sua propria duracao',
    /transition:[^;]*220ms/.test(css));
  // Nada pode entrar na tela invisivel esperando animacao, e tudo para quando a
  // pessoa pede menos movimento.
  checar('movimento encerrado em prefers-reduced-motion',
    /@media \(prefers-reduced-motion: reduce\)/.test(css));
  const blocoReduz = css.slice(css.indexOf('prefers-reduced-motion'));
  checar('a reducao zera transicao e animacao',
    /transition:\s*none/.test(blocoReduz) && /animation:\s*none/.test(blocoReduz),
    blocoReduz.slice(0, 160));
}

function testarFonteECromo() {
  grupo('fonte hospedada e cromo do app instalado');

  // Foco de revisão 5: a fonte é do app, não da rede.
  checar('fonte servida pelo proprio app',
    /@font-face/.test(css) && /fontes\/plus-jakarta-sans-400\.woff2/.test(css));
  checar('sem link para o Google Fonts no HTML',
    !/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(html));
  checar('sem @import de fonte no CSS', !/@import/.test(css));
  checar('cadeia de reserva do sistema',
    /font-family:[^;]*Plus Jakarta Sans[^;]*system-ui/.test(css));
  checar('font-display: swap', /font-display:\s*swap/.test(css));

  // Foco de revisão 4
  const faces = css.match(/@font-face\s*\{[^}]*\}/g) || [];
  for (const p of ['400', '600', '700', '800']) {
    // URL, peso, formato e swap conferidos no mesmo bloco: com um deles errado
    // o navegador troca de peso ou fabrica o negrito, sem avisar. Procura por
    // peso OU por arquivo, para o bloco defeituoso aparecer na mensagem.
    const url = new RegExp(`url\\(\\s*["']?\\./fontes/plus-jakarta-sans-${p}\\.woff2["']?\\s*\\)`);
    const peso = new RegExp(`font-weight:\\s*${p}\\s*;`);
    const doPeso = faces.filter((b) => peso.test(b)
      || b.includes(`plus-jakarta-sans-${p}.`));
    checar(`@font-face do peso ${p} amarra peso, arquivo, formato e swap`,
      doPeso.length === 1 && url.test(doPeso[0]) && peso.test(doPeso[0])
      && /format\(\s*["']woff2["']\s*\)/.test(doPeso[0])
      && /font-display:\s*swap\s*;/.test(doPeso[0]),
      '\n' + (doPeso.join('\n') || `nenhum @font-face para o peso ${p}`));

    checar(`sw cacheia o peso ${p}`, sw.includes(`./fontes/plus-jakarta-sans-${p}.woff2`));
    // Os bytes "wOF2" no começo: página de erro salva com o nome certo passaria.
    const arquivo = path.join(PWA, 'fontes', `plus-jakarta-sans-${p}.woff2`);
    checar(`o peso ${p} é um woff2 de verdade`, fs.existsSync(arquivo)
      && fs.readFileSync(arquivo).subarray(0, 4).toString() === 'wOF2');
  }

  // A OFL exige que licença e copyright acompanhem os arquivos da fonte.
  const licenca = path.join(PWA, 'fontes', 'OFL.txt');
  const texto = fs.existsSync(licenca) ? fs.readFileSync(licenca, 'utf8') : '';
  checar('a licença OFL acompanha a fonte',
    /Copyright .*Plus Jakarta Sans Project Authors/.test(texto)
    && /SIL OPEN FONT LICENSE Version 1\.1/.test(texto));
  checar('sw cacheia a licença', sw.includes("'./fontes/OFL.txt'"));

  // Campo de texto não herda a família sozinho: sem isto sai na do sistema.
  checar('o campo da frase usa a fonte do app',
    /#entrada\s*\{[^}]*font-family:\s*inherit/.test(css));

  // A 320px um valor de milhões não pode empurrar o layout: a pílula desce.
  checar('as pílulas descem quando não cabem lado a lado',
    /\.pilulas\s*\{[^}]*flex-wrap:\s*wrap/.test(css));

  checar('o valor do orçamento desce quando não cabe ao lado do nome',
    /\.orc-topo\s*\{[^}]*flex-wrap:\s*wrap/.test(css));

  // O cromo do app instalado acompanha o acento.
  checar('theme-color do HTML e o acento', /content="#1e40af"/i.test(html));
  checar('manifest usa o acento',
    manifesto.theme_color.toLowerCase() === '#1e40af');
  checar('fundo do manifest e o plano claro',
    manifesto.background_color.toLowerCase() === '#e8edf3');
  checar('gerar_icones usa o acento novo',
    /30,\s*64,\s*175/.test(gerador), 'FUNDO ainda em teal');
}

function testarInicio() {
  grupo('tela de Inicio');
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, '');

  const pagar = regra('.btn-pagar');
  const piso = [...pagar.matchAll(/min-height:\s*(\d+)px/g)].map((m) => Number(m[1]));
  checar('.btn-pagar tem ao menos 44px', piso.length > 0 && Math.min(...piso) >= 44,
    JSON.stringify(piso));
  checar('.btn-pagar sem borda, no preenchimento',
    /border:\s*0\b/.test(pagar) && /background:\s*var\(--preenchimento\)/.test(pagar), pagar);
  for (const nome of ['claro', 'escuro']) {
    const t = lerTokens(css, nome);
    const r = razao(t['--marca'], t['--preenchimento']);
    checar(`texto do Pagar passa 4,5:1 (${nome})`, r >= 4.5, r.toFixed(2) + ':1');
  }
  // O fundo das pilulas pode ser translucido: o contraste se mede sobre a
  // mistura dele com a superficie do cartao.
  const sobre = (fundo, base) => {
    if (!fundo.startsWith('rgb')) return fundo;
    const [r, g, b, alfa] = fundo.match(/[\d.]+/g).map(Number);
    const atras = base.slice(1).match(/../g).map((x) => parseInt(x, 16));
    return '#' + [r, g, b].map((v, i) => Math.round(v * alfa + atras[i] * (1 - alfa))
      .toString(16).padStart(2, '0')).join('');
  };
  for (const nome of ['claro', 'escuro']) {
    const t = lerTokens(css, nome);
    for (const tom of ['--receita', '--despesa']) {
      const r = razao(t[tom], sobre(t[tom + '-bg'], t['--superficie']));
      checar(`${tom} passa 4,5:1 na sua pilula (${nome})`, r >= 4.5, r.toFixed(2) + ':1');
    }
  }
  /* Decisao do parceiro, entre tres alternativas: o painel escuro aparece so no
     teclado do lancamento. A tela de Inicio segue com cartoes claros, o de
     saldo inclusive. */
  const abre = html.indexOf('id="tela-inicio"');
  const fecha = html.indexOf('</section>', abre);
  const inicio = html.slice(abre, fecha);
  checar('a tela de Inicio foi recortada inteira',
    abre > 0 && fecha > abre && inicio.includes('id="saldo-valor"')
    && inicio.includes('id="recentes-conteudo"'));
  checar('o HTML do Inicio nao tem painel escuro', !inicio.includes('painel-valor'));
  const escurecidas = [...limpo.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, s, corpo]) => /\.card\b|\.saldo-|#card-contas|#tela-inicio/.test(s)
      && corpo.includes('var(--escuro'))
    .map(([, s]) => s.trim());
  checar('cartoes e saldo nao usam as cores do painel escuro',
    escurecidas.length === 0, JSON.stringify(escurecidas));
  checar('titulo de cartao no tamanho de titulo',
    /font-size:\s*var\(--t-xl\)/.test(regra('.card-titulo')));
  // "R$" numa linha e o numero na outra nao se le como um valor.
  for (const s of ['.pilula-val', '.conta-total strong']) {
    checar(`${s} nao quebra no meio`, /white-space:\s*nowrap/.test(regra(s)));
  }
  checar('o total das contas desce quando nao cabe',
    /flex-wrap:\s*wrap/.test(regra('.conta-total')));
}

function testarListaDeLancamentos() {
  grupo('lista de lancamentos');
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, '');
  /* Todo valor que `prop` recebe em qualquer regra que mire a classe, inclusive
     por seletor mais especifico (".lanc-cat .marca") ou dentro de @media. */
  const valores = (classe, prop) => {
    const mira = new RegExp(`\\.${classe}(?![\\w-])[^\\s>+~]*$`);
    return [...limpo.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, s]) => s.split(',').some((x) => mira.test(x.trim())))
      .flatMap(([, , corpo]) => corpo.split(';'))
      .map((d) => d.split(':').map((x) => x.trim()))
      .filter(([nome]) => nome === prop)
      .map(([, valor]) => valor.replace(/\s+/g, ''));
  };
  const sempre = (classe, prop, teste) => {
    const v = valores(classe, prop);
    checar(`.${classe}: ${prop}`, v.length > 0 && v.every((x) => teste.test(x)),
      JSON.stringify(v));
  };
  // Os quatro juntos: nowrap sozinho alarga a linha e empurra o valor para fora.
  sempre('marca', 'white-space', /^nowrap$/);
  sempre('marca', 'max-width', /^100%$/);
  sempre('marca', 'overflow', /^hidden$/);
  sempre('marca', 'text-overflow', /^ellipsis$/);
  // E so ha o que cortar se a coluna do texto puder encolher abaixo do chip.
  sempre('lanc', 'grid-template-columns', /minmax\(0(px)?,1fr\)/);
}

function testarSemResiduo() {
  grupo('nada do modelo antigo ficou para trás');

  // `DADOS` e `salvar(` eram do armazenamento que saiu para dados.js. Se algum
  // sobrou, é referência a variável que não existe mais — erro em tempo de uso.
  checar('app.js não usa mais DADOS', !/\bDADOS\b/.test(app),
    (app.match(/.{0,40}\bDADOS\b.{0,40}/) || [''])[0]);
  checar('app.js não chama mais salvar()', !/\bsalvar\(/.test(app),
    (app.match(/.{0,40}\bsalvar\(.{0,40}/) || [''])[0]);
  checar('app.js não define mais a chave do localStorage',
    !app.includes("'financebot.dados.v1'"));
  checar('dados.js é quem guarda a chave',
    ler('dados.js').includes("'financebot.dados.v1'"));
}

/* ------------------------------------------------- atributo interpolado ---
 *
 * GUARDA PERMANENTE de uma classe inteira de defeito, não de um site.
 *
 * A classe: um id que o usuário controla (ele vem do acervo, e o saneamento de
 * dados.js NÃO reescreve id que serve) é interpolado cru dentro de um atributo
 * HTML; uma aspa nele FECHA o atributo cedo; o `dataset` ou o `value` devolve
 * só o pedaço antes da aspa; e a ação cai na linha errada — às vezes sem erro
 * nenhum na tela. Este ramo já consertou isso em `data-id`, `data-fixa`,
 * `data-cartao`/`data-fatura`, `data-conta` e no `value` do "Pagar com": cinco
 * sites, o mesmo defeito. Esta guarda existe para não haver um sexto.
 *
 * Mesma forma da guarda "nenhum font-size fora da escala": a regra passa a
 * valer sozinha para o código futuro, em vez de depender de alguém lembrar.
 *
 * Atenção: `escapar()` NÃO serve aqui. Ele monta o texto por `textContent` e o
 * innerHTML resultante deixa a aspa passar inteira — por isso a guarda só
 * aceita `escaparAtributo()`, e as duas linhas que usam `escapar()` dentro de
 * atributo precisam de isenção com motivo próprio.
 */

/* Acha todo `nome="…${…}…"` no fonte e devolve uma entrada por interpolação.
   Varre à mão em vez de usar regex porque a interpolação pode cair em mais de
   uma linha (é o caso de `aria-label` em renderCategorias) e porque o valor
   pode ter texto em volta do `${}` (`id="chip-conta-${…}"`) — foi justamente
   por isso que uma regex de `atributo="${…}"` inteiro deixou passar o
   `id="chip-conta-${c.id}"`, que é do mesmo defeito. */
function interpolacoesEmAtributo(fonte) {
  const achados = [];
  // Exige espaço antes do nome: atributo sempre vem depois de espaço ou quebra,
  // e isso mantém fora um `x="…"` de JavaScript comum.
  const abre = /\s([A-Za-z_:][A-Za-z0-9_:.-]*)=(["'])/g;
  let m;
  while ((m = abre.exec(fonte)) !== null) {
    const [nome, aspa] = [m[1], m[2]];
    let i = m.index + m[0].length;
    const expressoes = [];
    let fechou = false;
    while (i < fonte.length) {
      if (fonte[i] === aspa) { fechou = true; break; }
      if (fonte[i] === '$' && fonte[i + 1] === '{') {
        // Conta chaves: `${f({a: 1})}` tem de sair inteiro, não cortado no
        // primeiro `}`.
        let nivel = 1;
        let j = i + 2;
        while (j < fonte.length && nivel > 0) {
          if (fonte[j] === '{') nivel++;
          else if (fonte[j] === '}' && --nivel === 0) break;
          j++;
        }
        expressoes.push(fonte.slice(i + 2, j).replace(/\s+/g, ' ').trim());
        i = j + 1;
        continue;
      }
      i++;
    }
    if (!fechou || !expressoes.length) continue;
    const antes = fonte.slice(0, m.index + 1);
    const linha = antes.split('\n').length;
    /* A função que envolve o site entra na chave da isenção. Sem ela, um motivo
       escrito para `value="${c}"` de formFixas (categoria, constante) isentaria
       calado um futuro `value="${c}"` noutra função em que `c` é conta — que é
       o defeito, não a exceção. app.js declara tudo em coluna zero. */
    const decls = antes.match(/(?:^|\n)function ([A-Za-z0-9_]+)\(/g) || [];
    const onde = decls.length
      ? decls[decls.length - 1].replace(/[\n]?function |\($/g, '') : 'TOPO';
    for (const expr of expressoes) achados.push({ linha, onde, nome, expr });
    abre.lastIndex = m.index + m[0].length;
  }
  return achados;
}

/* A chave de uma isenção: função, atributo e expressão. */
const chaveDe = (a) => `${a.onde}\t${a.nome}\t${a.expr}`;

/* O CORAÇÃO DA GUARDA. Cada isenção carrega o motivo pelo qual aquele valor
   NÃO PODE conter aspas — não "já conferi", que é um buraco com cara de teste.
   Chave: `função \t atributo \t expressão`, com os espaços da expressão
   normalizados. Mexer na expressão, ou mover o site para outra função, tira a
   isenção de baixo dele e a guarda fica vermelha — que é o desejado: o motivo
   foi escrito para AQUELE valor naquele lugar. */
const TABELA_ISENCOES = [
  ['renderCategorias\taria-label\tescapar(descricao)',
    'descricao é montada só com `Parser.ROTULOS[s.categoria]` e `Math.round`; '
    + 'categoria fora de ROTULOS vira o literal "undefined", nunca a chave'],
  ['renderCategorias\tstyle\ts.total',
    'inteiro de centavos: sanearLancamentos passa valorCentavos por centavos(), '
    + 'e soma de inteiros é Number — String(Number) só emite dígitos'],
  ["renderCategorias\tstyle\tCORES_CAT[s.categoria] || 'var(--s-outros)'",
    'valor de CORES_CAT, constante do próprio app.js (conferida abaixo)'],
  ['renderCategorias\ttitle\tescapar(Parser.ROTULOS[s.categoria])',
    'consulta em ROTULOS SEM cair de volta na chave: categoria desconhecida dá '
    + '"undefined" (ROTULOS conferida abaixo). Note que `escapar()` sozinho não '
    + 'protegeria — ele deixa a aspa passar; o que protege é a origem do valor'],
  ['renderCategorias\ttitle\tpct.toFixed(0)',
    'toFixed só emite dígito, "-", "." e as palavras NaN/Infinity'],
  ["renderCategorias\tstyle\tCORES_CAT[l.categoria] || 'var(--s-outros)'",
    'valor de CORES_CAT, constante do próprio app.js (conferida abaixo)'],
  ["renderContas\tclass\tehCartao && valor > 0 ? 'devendo' : ''",
    'ternário entre dois literais do código'],
  ['renderOrcamento\taria-label\tMath.round(s.fracao * 100)',
    'Math.round devolve Number; String(Number) não tem aspas'],
  ['renderOrcamento\tclass\testado',
    "um de 'estourou'/'alerta'/'ok', literais do ternário três linhas acima"],
  ['renderOrcamento\tstyle\tpct',
    'Math.min(s.fracao, 1) * 100 é Number; String(Number) não tem aspas'],
  ["itemLancamento\tclass\tl.tipo === 'receita' ? 'entra' : ''",
    'ternário entre dois literais do código'],
  ['verOrcamento\tclass\tclasse',
    "um de 'estourou'/'alerta'/'ok', literais do par desestruturado acima"],
  ['renderGrade\tid\tc',
    'D.categoriasMaisUsadas devolve PERMUTAÇÃO de ORDEM_PADRAO (ela ordena '
    + '[...ORDEM_PADRAO]), nunca a categoria do lançamento (conferida abaixo)'],
  ['renderGrade\tdata-cat\tc',
    'D.categoriasMaisUsadas devolve PERMUTAÇÃO de ORDEM_PADRAO (ela ordena '
    + '[...ORDEM_PADRAO]), nunca a categoria do lançamento (conferida abaixo)'],
  ["renderPassoValor\tclass\tt === 'C' || t === 'apagar' ? 'tecla-aux' : ''",
    'ternário entre dois literais do código'],
  ['renderPassoValor\tid\tt',
    'item de TECLAS, constante do próprio app.js (conferida abaixo)'],
  ['renderPassoValor\tdata-tecla\tt',
    'item de TECLAS, constante do próprio app.js (conferida abaixo)'],
  ["renderPassoValor\taria-label\tt === 'apagar' ? 'Apagar último dígito' : t === 'C' ? 'Limpar' : t",
    'literais do código ou item de TECLAS (conferida abaixo)'],
  ["renderPassoValor\tclass\tString(c.id) === String(marcada) ? ' ativo' : ''",
    'ternário entre dois literais do código'],
  ['renderPassoValor\taria-pressed\tString(c.id) === String(marcada)',
    'comparação: o valor é o booleano true ou false, nunca o id'],
  ['formOrcamento\tdata-cat\tcat',
    'item de Parser.CATEGORIAS_GASTO, constante do parser (conferida abaixo)'],
  ['formOrcamento\tvalue\tvalor',
    '(limiteCentavos / 100).toFixed(2) com a vírgula trocada: toFixed só emite '
    + 'dígito, "-", "." e NaN/Infinity — e centavos() já garante inteiro ou 0'],
  ['itemFixa\tdata-fixa\tid',
    '`id` é `escaparAtributo(r.id)`, feito uma vez no topo de itemFixa'],
  ['formFixas\tvalue\tc',
    'item de Parser.CATEGORIAS_GASTO, constante do parser (conferida abaixo)'],
];
/* Em array, e só depois em Map: `new Map` com chave repetida deixa a ÚLTIMA
   calada, e aí dois motivos diferentes ficariam na tabela com um deles morto. */
const ISENCOES = new Map(TABELA_ISENCOES);

/* Os blocos de constante em que as isenções se apoiam, como texto do fonte.
   Conferir aqui é o que separa um motivo de uma promessa: se alguém puser uma
   aspa num rótulo ou numa cor, a guarda avisa em vez de a isenção virar
   mentira silenciosa. */
function blocoDaConstante(fonte, nome, fecha) {
  const i = fonte.search(new RegExp('\\bconst ' + nome + '\\s*=\\s*\\' + (fecha === ']' ? '[' : '{')));
  if (i < 0) return null;
  const f = fonte.indexOf(fecha, i);
  return f < 0 ? null : fonte.slice(i, f + 1);
}

function testarAtributosEscapados() {
  grupo('todo id em atributo passa por escaparAtributo');

  const achados = interpolacoesEmAtributo(app);

  /* Sem isto a guarda inteira passaria verde se a varredura quebrasse: zero
     achado também satisfaz "nenhum cru". app.js tem dezenas de atributos
     interpolados; abaixo de 35 é varredura quebrada, não código limpo. */
  checar('a varredura acha os atributos interpolados do app.js',
    achados.length >= 35, String(achados.length) + ' achados');

  const crus = achados.filter((a) => !a.expr.includes('escaparAtributo(')
    && !ISENCOES.has(chaveDe(a)));
  checar('nenhuma interpolação crua em atributo', crus.length === 0,
    'use escaparAtributo() ou isente com motivo: '
    + JSON.stringify(crus.map(
      (a) => `app.js:${a.linha} (${a.onde}) ${a.nome}="\${${a.expr}}"`)));

  /* Isenção que não cobre mais nada é lixo que dá cara de rigor a um teste que
     não está segurando nada. */
  const vistas = new Set(achados.map(chaveDe));
  const sobrando = [...ISENCOES.keys()].filter((k) => !vistas.has(k));
  checar('nenhuma isenção sobrando na tabela', sobrando.length === 0,
    'não existe mais no app.js: '
    + JSON.stringify(sobrando.map((k) => k.replace(/\t/g, ' '))));

  checar('nenhuma chave de isenção repetida',
    ISENCOES.size === TABELA_ISENCOES.length,
    `${TABELA_ISENCOES.length} linhas viraram ${ISENCOES.size} chaves`);

  // Isenção sem motivo escrito é exatamente o buraco que a guarda evita.
  const semMotivo = TABELA_ISENCOES
    .filter(([, motivo]) => typeof motivo !== 'string' || motivo.trim().length < 20)
    .map(([k]) => k.replace(/\t/g, ' '));
  checar('toda isenção tem motivo escrito', semMotivo.length === 0,
    JSON.stringify(semMotivo));

  // As constantes citadas nos motivos, conferidas de verdade.
  const parser = ler('parser.js');
  const dados = ler('dados.js');
  for (const [rotulo, bloco] of [
    ['CORES_CAT', blocoDaConstante(app, 'CORES_CAT', '}')],
    ['TECLAS', blocoDaConstante(app, 'TECLAS', ']')],
    ['Parser.CATEGORIAS_GASTO', blocoDaConstante(parser, 'CATEGORIAS_GASTO', ']')],
    ['Parser.ROTULOS', blocoDaConstante(parser, 'ROTULOS', '}')],
    ['ORDEM_PADRAO', blocoDaConstante(dados, 'ORDEM_PADRAO', ']')],
  ]) {
    checar(`${rotulo} não tem aspa dentro (a isenção depende disso)`,
      bloco !== null && !bloco.includes('"'),
      bloco === null ? 'não achei a declaração' : bloco.replace(/\s+/g, ' '));
  }
}

function testarFolhaConfianca() {
  grupo('folha de lancamento e de formulario');
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, '');

  checar('.selo tem regra', regra('.selo') !== '');
  checar('#painel-valor é o painel escuro',
    /background:\s*var\(--escuro\)/.test(regra('#painel-valor')));
  checar('nenhuma outra regra pinta com o painel escuro',
    (limpo.match(/background:\s*var\(--escuro\)/g) || []).length === 1);
  checar('foco visível dentro do painel escuro',
    /outline:[^;]*var\(--escuro-tinta\)/.test(regra('#painel-valor .btn-voltar:focus-visible')));

  // O que se toca é carregado pelo preenchimento, sem borda.
  for (const s of ['.tile-cat', '.tecla', '.chip-conta', '.dica', '#entrada',
    '.campo input']) {
    const r = regra(s);
    checar(`${s} sem borda`, /border:\s*0\b/.test(r) && !/var\(--borda\)/.test(r), r);
    checar(`${s} usa o preenchimento`, /background:\s*var\(--preenchimento\)/.test(r), r);
  }
  // O que separa continua com borda.
  for (const s of ['.card', '.lanc', '.linha-cat', '.conta-linha', '.form-conta']) {
    checar(`${s} mantém --borda`, /var\(--borda\)/.test(regra(s)));
  }

  // Segunda folha e botão principal nos tokens novos.
  checar('botão principal tem o brilho de ação',
    /box-shadow:\s*var\(--sombra-acao\)/.test(regra('.btn-principal')));
  // "Lançar" travado é o estado em que o passo do valor abre: tem de se ler.
  // Opacidade esmaece texto e fundo juntos; as cores vão explícitas.
  const travado = regra('.btn-principal[disabled]');
  checar('botão travado não usa opacidade', !/opacity\s*:/.test(travado), travado);
  const cor = (prop) => (travado.match(
    new RegExp(`(?:^|;)\\s*${prop}:\\s*var\\((--[a-z0-9-]+)\\)`)) || [])[1];
  for (const nome of ['claro', 'escuro']) {
    const t = lerTokens(css, nome);
    const fundo = t[cor('background')];
    const tinta = t[cor('color')];
    const r = fundo && tinta ? razao(tinta, fundo) : 0;
    checar(`texto do botão travado passa 4,5:1 (${nome})`, r >= 4.5, r.toFixed(2) + ':1');
  }
  checar('botão travado perde o brilho',
    /box-shadow:\s*none/.test(regra('.btn-principal[disabled]')));
  for (const s of ['.folha-titulo', '.campo input', '.btn-principal']) {
    checar(`${s} usa tokens`, /var\(--(t|e|raio)/.test(regra(s)), regra(s));
  }
  checar('título da folha no tamanho de título',
    /font-size:\s*var\(--t-xl\)/.test(regra('.folha-titulo')));

  for (const s of ['.dica', '.btn-arquivar', '.btn-pausar-fixa',
    '.btn-remover-fixa']) {
    const m = regra(s).match(/min-height:\s*(\d+)px/);
    checar(`${s} tem ao menos 44px`, m !== null && Number(m[1]) >= 44,
      m ? m[1] : 'sem min-height');
  }

  const temas = [['claro', lerTokens(css, 'claro')], ['escuro', lerTokens(css, 'escuro')]];
  checar('preenchimento tem valor próprio no escuro',
    temas[1][1]['--preenchimento'] !== temas[0][1]['--preenchimento']);
  for (const [nome, t] of temas) {
    for (const fundo of ['--preenchimento', '--preenchimento-forte']) {
      for (const tinta of ['--tinta', '--tinta-2', '--tinta-fraca']) {
        // --tinta-fraca não vive sobre o estado pressionado.
        if (fundo === '--preenchimento-forte' && tinta === '--tinta-fraca') continue;
        const r = t[fundo] ? razao(t[tinta], t[fundo]) : 0;
        checar(`${tinta} sobre ${fundo} (${nome}) passa 4,5:1`, r >= 4.5, r.toFixed(2));
      }
    }
    const a = t['--preenchimento'] ? razao(t['--aviso'], t['--preenchimento']) : 0;
    checar(`--aviso sobre o balão (${nome}) passa 4,5:1`, a >= 4.5, a.toFixed(2));
  }

  // Em aparelho baixo o "Lançar" não pode ficar escondido abaixo da dobra.
  checar('o Lançar fica preso ao rodapé da folha',
    /position:\s*sticky/.test(regra('.rodape-lancar'))
    && /(^|;)\s*bottom\s*:/.test(regra('.rodape-lancar'))
    && /background:\s*var\(--superficie\)/.test(regra('.rodape-lancar')),
    regra('.rodape-lancar'));
  // A regra só vale se a marcação a alcança. O sticky se prende dentro do pai:
  // o rodapé precisa ser o último filho direto do passo do valor, com o botão.
  const marcacao = (app.match(
    /\$\('#passo-valor'\)\.innerHTML\s*=\s*`([^`]*)`/) || ['', ''])[1];
  const passo = criarElemento('div');
  montarArvore(marcacao.replace(/\$\{[^}]*\}/g, ''), passo);
  const ultimo = passo.filhos[passo.filhos.length - 1];
  const temLancar = (el) => el.id === 'btn-lancar' || el.filhos.some(temLancar);
  checar('e o Lançar está dentro desse rodapé, no fim do passo do valor',
    ultimo !== undefined && ultimo.classList.contains('rodape-lancar')
    && temLancar(ultimo),
    ultimo ? `último filho: class="${ultimo.className}" id="${ultimo.id}"`
      : 'marcação não encontrada');
  checar('tela baixa aperta o passo do valor',
    /@media \(max-height:\s*640px\)/.test(limpo));
  const alturas = [...regra('.tecla').matchAll(/min-height:\s*(\d+)px/g)]
    .map((m) => Number(m[1]));
  checar('nem apertada a tecla desce de 44px',
    alturas.length === 2 && alturas.every((h) => h >= 44), JSON.stringify(alturas));

  checar('cache na versão v7 ou acima', /gastos-v([7-9]|\d{2,})'/.test(sw));
}

function testarCromo() {
  grupo('cromo: cabecalho, menu e navegacao');

  // Nenhum emoji sobra na interface do app. Esta é a checagem que fecha o
  // objetivo inteiro: vale para o HTML e para todo texto que o JS escreve.
  const emojiNoHtml = (html.match(/\p{Extended_Pictographic}/gu) || []);
  checar('index.html sem emoji', emojiNoHtml.length === 0,
    JSON.stringify(emojiNoHtml.slice(0, 8)));
  const emojiNoJs = (app.match(/\p{Extended_Pictographic}/gu) || []);
  checar('app.js sem emoji', emojiNoJs.length === 0,
    JSON.stringify(emojiNoJs.slice(0, 8)));
  /* Ícone desenhado como texto, ou `content:` num pseudo-elemento, também é
     interface. O parser.js entrou nesta varredura: a isenção dizia que o
     `Parser.ICONES` era "texto do bot", e isso nunca se sustentou — o bot é
     Python e não lê JS. O mapa não tinha consumidor nenhum. */
  for (const [nome, fonte] of [['icones.js', ler('icones.js')],
    ['parser.js', ler('parser.js')], ['styles.css', css]]) {
    const achados = fonte.match(/\p{Extended_Pictographic}/gu) || [];
    checar(`${nome} sem emoji`, achados.length === 0,
      JSON.stringify(achados.slice(0, 8)));
  }

  // O bot continua com emoji — é texto, e é não-objetivo declarado.
  const brain = fs.readFileSync(path.join(__dirname, '..', 'app', 'brain.py'), 'utf8');
  checar('o bot mantem os emoji', /\p{Extended_Pictographic}/u.test(brain));

  // Os substitutos tipográficos (◧ ☰ ‹ › ⋯ +) também saíram: todo botão do
  // cromo desenha com o sistema de traço.
  const janela = {};
  // eslint-disable-next-line no-new-func
  new Function('window', ler('icones.js'))(janela);
  const botoes = new Map([...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)]
    .map(([, atrib, miolo]) => [(atrib.match(/\sid="([^"]+)"/) || [])[1],
      { atrib, miolo }]));
  const soIcone = ['mes-ant', 'mes-prox', 'instalar', 'menu-btn', 'fab'];
  for (const id of [...soIcone, 'nova-conta', 'orcamentos', 'contas-fixas',
    'exportar', 'importar', 'armazenamento',
    'apagar-tudo', 'nav-inicio', 'nav-transacoes']) {
    const b = botoes.get(id) || { atrib: '', miolo: '' };
    const nome = (b.miolo.match(/data-icone="([^"]+)"/) || [])[1];
    checar(`#${id} pede um icone que existe`, janela.Icones.tem(nome), String(nome));
    const texto = b.miolo.replace(/<[^>]*>/g, '').trim();
    if (soIcone.includes(id)) {
      checar(`#${id} so de icone, com aria-label`,
        texto === '' && /\saria-label="[^"]+"/.test(b.atrib), JSON.stringify(texto));
    } else {
      checar(`#${id} tem rotulo escrito`, /^\p{L}/u.test(texto), JSON.stringify(texto));
    }
  }

  // Alvo de toque: 44px de caixa, devolvidos em margem negativa e padding
  // — o círculo desenhado continua com 2,2rem.
  const sem = (s) => s.replace(/\s+/g, '');
  checar('a folga completa 44px', sem(regra('.topo'))
    .includes('--folga:max(0px,(44px-2.2rem)/2)'), regra('.topo'));
  for (const s of ['.mes-nav button', '.topo-acoes button']) {
    const r = sem(regra(s));
    for (const decl of ['width:calc(2.2rem+2*var(--folga))',
      'height:calc(2.2rem+2*var(--folga))', 'margin:calc(-1*var(--folga))',
      'padding:var(--folga)', 'background-clip:content-box',
      'position:relative']) {
      checar(`${s}: ${decl}`, r.includes(decl), r);
    }
    // O atalho `background` devolveria o clip ao padrão e o círculo cresceria.
    checar(`${s}:active não usa o atalho background`,
      /background-color\s*:/.test(regra(s + ':active'))
      && !/(^|;)\s*background\s*:/.test(regra(s + ':active')), regra(s + ':active'));
    checar(`${s} não declara display (venceria o hidden)`,
      !/(^|;)\s*display\s*:/.test(regra(s)), regra(s));
  }
  checar('os dois botões da direita não sobrepõem o toque',
    sem(regra('.topo-acoes')).includes('gap:max(.1rem,2*var(--folga))'),
    regra('.topo-acoes'));

  // Entre os grupos, o mesmo: a seta do mês e o instalar ficam vizinhos a 320px.
  // O vão de dentro da navegação é zero para a soma ainda caber nessa largura.
  checar('a seta do mês e o instalar não sobrepõem o toque',
    sem(regra('.topo')).includes('gap:max(.5rem,2*var(--folga))'), regra('.topo'));
  checar('a navegação do mês não gasta largura com vão',
    !/(^|;)\s*gap\s*:/.test(regra('.mes-nav')), regra('.mes-nav'));

  // Fonte do navegador grande a 320px: o menu saía da tela. Os grupos quebram
  // em duas linhas, o mês pode encolher e o painel nunca passa da tela.
  checar('o cabeçalho quebra em vez de empurrar o menu para fora',
    sem(regra('.topo')).includes('flex-wrap:wrap')
    && sem(regra('.topo-acoes')).includes('margin-left:auto'), regra('.topo'));
  checar('a largura mínima do mês tem teto relativo à tela',
    sem(regra('.mes-nome')).includes('min-width:min(8.5rem,40vw)'), regra('.mes-nome'));
  checar('o painel do menu não fica mais largo que a tela',
    sem(regra('#menu')).includes('min-width:min(15rem,calc(100vw-1.5rem))'), regra('#menu'));

  checar('cache na versão v10 ou acima', /gastos-v([1-9]\d+)'/.test(sw));
  checar('cache na versão v12 ou acima',
    /gastos-v(1[2-9]|[2-9]\d|\d{3,})'/.test(sw), sw.match(/gastos-v\d+/));
  /* O conserto do atributo cru mudou app.js (v14), a transferência guiada
     mudou de novo (v15) e a revisão da leva mexeu em app.js e styles.css
     (v16). Sem subir o cache o aparelho continua servindo os arquivos velhos:
     antes o JS que mandava o gasto para a conta do vizinho, agora o que revoga
     o endereço do arquivo no mesmo tique do clique — e aí o backup da
     instalação não salva nada, calado. O v17 é a frase da tela vazia que
     prometia que os dados ainda estariam na aba antiga. */
  /* v18: o ouvinte de `storage` e o formulário de orçamentos que só salva o
     que foi mexido. Com o app.js velho em cache, a aba parada continuaria
     apagando o limite definido na outra. O v19 são a chave que some sem
     levar o acervo junto e a releitura na volta à tela. O v20 é o campo de
     valor da fatura: com o app.js velho o botão seguiria prometendo o total
     e tirando só o restante. */
  checar('cache na versão v20 ou acima',
    /gastos-v([2-9]\d|\d{3,})'/.test(sw), sw.match(/gastos-v\d+/));

  /* O piso de toque do botão de transferir é checado no laço tabelado de
     testarAchadosDaRevisao, junto com os outros alvos novos. Aqui fica só o que
     é dele: `display: flex` na regra venceria o atributo hidden, e o botão
     apareceria mesmo sem duas contas. */
  checar('o botão de transferir escondido some de verdade',
    sem(regra('.btn-secundario[hidden]')).includes('display:none'),
    regra('.btn-secundario[hidden]'));
}

// ---------------------------------------------------------------------------

function testarBarraDeAviso() {
  grupo('barra de aviso');

  checar('o alert() de iOS saiu', !/Para instalar no iPhone/.test(app));

  // `display:flex` na barra venceria o atributo hidden, como no #menu.
  checar('a barra escondida some de verdade',
    /display:\s*none/.test(regra('.aviso-armazenamento[hidden]')));

  /* Dentro do fluxo do <main>: uma barra fixa ou fora dele taparia ou
     espremeria o conteúdo. O + mora no <nav>, que é fixo.

     As DUAS regras da barra entram na conta. `regra()` casa seletor exato,
     então olhar só `.aviso-armazenamento` deixaria passar um `position: fixed`
     posto em `.aviso-armazenamento.alerta` — a mesma família de furo que a
     revisão da Tarefa 2 achou, e o modificador existe de verdade. */
  const main = html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
  const barraCss = regra('.aviso-armazenamento') + ';' + regra('.aviso-armazenamento.alerta');
  checar('a barra rola junto com o conteudo',
    main.includes('id="aviso-armazenamento"')
    && !/position\s*:/.test(barraCss), barraCss);

  checar('a barra usa os tokens de aviso',
    /var\(--aviso-bg\)/.test(regra('.aviso-armazenamento.alerta'))
    && /var\(--aviso\)/.test(regra('.aviso-botao')));
  for (const tema of ['claro', 'escuro']) {
    const t = lerTokens(css, tema);
    for (const tinta of ['--tinta', '--aviso']) {
      const r = razao(t[tinta], t['--aviso-bg']);
      checar(`${tema}: ${tinta} sobre --aviso-bg tem 4,5:1`, r >= 4.5, r.toFixed(2));
    }
  }
}

function main() {
  console.log('='.repeat(60));
  console.log('  finance-bot · amarração do PWA');
  console.log('='.repeat(60));

  testarIds();
  testarContainers();
  testarScripts();
  testarClassesTemEstilo();
  testarAchadosDaRevisao();
  testarTema();
  testarSistemaVisual();
  testarFonteECromo();
  testarInicio();
  testarListaDeLancamentos();
  testarSemResiduo();
  testarAtributosEscapados();
  testarFolhaConfianca();
  testarCromo();
  testarBarraDeAviso();

  console.log('\n' + '='.repeat(60));
  if (falhas.length) {
    console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
    process.exit(1);
  }
  console.log(`  Tudo passou. (${passou} checagens)`);
}

main();
