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

const PWA = path.join(__dirname, '..', 'pwa');
const ler = (a) => fs.readFileSync(path.join(PWA, a), 'utf8');

const app = ler('app.js');
const html = ler('index.html');
const css = ler('styles.css');
const sw = ler('sw.js');

let passou = 0;
const falhas = [];
const grupo = (n) => console.log('\n[' + n + ']');

function checar(nome, ok, detalhe) {
  if (ok) { passou++; console.log('  ok   ' + nome); }
  else { falhas.push(nome); console.log('  FALHA ' + nome + ' ' + (detalhe === undefined ? '' : detalhe)); }
}

const unicos = (xs) => [...new Set(xs)];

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

  // Ordem de dependência: regras <- dados <- parser <- app.
  const ordem = ['./regras.js', './dados.js', './parser.js', './app.js']
    .map((a) => html.indexOf(`src="${a}"`));
  checar('todos os scripts estão no HTML', ordem.every((i) => i >= 0),
    JSON.stringify(ordem));
  checar('carregam na ordem de dependência',
    ordem.every((v, i) => i === 0 || v > ordem[i - 1]), JSON.stringify(ordem));

  // Service worker precisa cachear os arquivos novos, senão o app offline
  // continua servindo a versão sem contas.
  for (const a of ['./regras.js', './dados.js', './parser.js', './app.js',
    './styles.css', './index.html']) {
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
    ['.btn-voltar', 44], ['.chip-conta', 44]]) {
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

// ---------------------------------------------------------------------------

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
  testarSemResiduo();

  console.log('\n' + '='.repeat(60));
  if (falhas.length) {
    console.log(`  ${falhas.length} FALHA(S): ${falhas.join(', ')}`);
    process.exit(1);
  }
  console.log(`  Tudo passou. (${passou} checagens)`);
}

main();
