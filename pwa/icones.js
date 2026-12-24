/* Os ícones de traço que substituem o emoji na interface do app.
 *
 * O que tests/test_icones.js garante para todos:
 *  - mesma moldura: caixa 24, traço 1,9, `currentColor`, sem preenchimento;
 *  - nada desenhado fora da caixa;
 *  - retas verticais e horizontais de <path> lado a lado ficam a 4 unidades ou
 *    mais entre centros (~2px de vão a 22px), salvo as exceções que ele lista;
 *  - dois <rect> do mesmo ícone ficam a 4 unidades ou mais um do outro, na
 *    horizontal ou na vertical.
 *
 * O que ele NÃO garante: curvas, diagonais e <circle> não são medidos, nem a
 * distância de um <rect> a um <path> ou <circle>,
 * e há vãos e detalhes abaixo de 2px (em `dinheiro`, `apagar`, `corrente` e nas
 * rodas de `transporte` e `mercado`, por exemplo), aceitos porque leem bem.
 * Desenho novo ou alterado: renderize a 22px e olhe. Teste não vê forma.
 *
 * A cor é sempre `currentColor`, nunca a da categoria: quem usa o ícone não
 * passa cor, e o foco/estado herda.
 */

(function (window) {
  'use strict';

  const CAIXA = 24;
  const TRACO = 1.9;

  /* Só o miolo do <svg>. A moldura é montada por `svg()`. */
  const CORPO = {
    // --------------------------------------------------- categorias de gasto
    mercado:
      '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/>'
      + '<path d="M2 3h3l2.6 11.4a2 2 0 0 0 2 1.6h7.5a2 2 0 0 0 2-1.5L21 7H6"/>',

    // Garfo e faca: dois objetos, não um prato, porque "comer fora" é o
    // sentido — mercado já tem o carrinho. São dois dentes: três não cabem com
    // 2px de vão a 22px. O cabo da faca sai do meio da lâmina; no
    // prolongamento do dorso, o desenho lê como o algarismo 4.
    alimentacao:
      '<path d="M4.5 3v5a2.25 2.25 0 0 0 4.5 0M9 3v5M6.75 10.25v10.75"/>'
      + '<path d="M19 3c-3 1-4.6 5-4.6 9.5V14H19ZM17 14v7"/>',

    transporte:
      '<path d="M5 17h14M4 17v-4l2-5h12l2 5v4"/>'
      + '<circle cx="7.5" cy="17.5" r="1.6"/><circle cx="16.5" cy="17.5" r="1.6"/>',

    moradia:
      '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>'
      + '<path d="M10 21v-6h4v6"/>',

    // Coração, não cruz: cruz lê como hospital/emergência; saúde aqui é
    // farmácia, consulta, academia.
    saude:
      '<path d="M12 21s-7-4.6-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.4-7 10-7 10Z"/>',

    // Ingresso picotado: cinema, show, viagem — o que lazer costuma ser.
    lazer:
      '<path d="M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4Z"/><path d="M14 7v10"/>',

    compras:
      '<path d="M5 8h14l-1 12H6Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',

    // Tela com pé: streaming e serviço recorrente.
    assinaturas:
      '<rect x="3" y="5" width="18" height="12" rx="2"/>'
      + '<path d="M8 21h8M12 17v4"/>',

    // Livro aberto: fechado, a 22px, lê como caixa ou tablet.
    educacao:
      '<path d="M12 7c-2-2-5-2.5-9-2v13c4-.5 7 0 9 2 2-2 5-2.5 9-2V5c-4-.5-7 0-9 2ZM12 7v13"/>',

    // Tesoura: salão, barbeiro, conserto.
    servicos:
      '<circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/>'
      + '<path d="M8 7.5 19 18M8 16.5 19 6"/>',

    // Caixa com dois pontos: deliberadamente neutro, para não sugerir
    // categoria nenhuma.
    outros:
      '<rect x="4" y="4" width="16" height="16" rx="3"/>'
      + '<circle cx="9" cy="12" r="1.1"/><circle cx="15" cy="12" r="1.1"/>',

    // -------------------------------------------------- categorias de receita
    // Maleta de trabalho.
    salario:
      '<rect x="3" y="8" width="18" height="12" rx="2"/>'
      + '<path d="M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>',

    // Notebook, sem o pé de `assinaturas`: trabalho por conta própria.
    freelance:
      '<path d="M5 14V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7"/>'
      + '<path d="M3 14h18v2.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',

    // Etiqueta de preço.
    vendas:
      '<path d="M4 4h7.5l8.5 8.5-7.5 7.5L4 11.5Z"/><circle cx="8.5" cy="8.5" r="1.1"/>',

    // Linha que sobe.
    rendimentos: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',

    // --------------------------------------------------------- tipos de conta
    // Fachada de banco. Um retângulo com faixa se confundiria com `cartao`.
    corrente: '<path d="M3 9l9-5 9 5ZM6 12v5M12 12v5M18 12v5M3 20h18"/>',

    cartao:
      '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10.5h18"/>'
      + '<path d="M7 15h3"/>',

    // Cédula.
    dinheiro:
      '<rect x="2.5" y="7" width="19" height="10" rx="2"/>'
      + '<circle cx="12" cy="12" r="2.4"/><path d="M6 10.5v3M18 10.5v3"/>',

    // Duas setas inteiras, em sentidos opostos.
    transferencia: '<path d="M4 8h15M16 5l3 3-3 3M20 16H5M8 13l-3 3 3 3"/>',

    // -------------------------------------------------------------- interface
    enviar: '<path d="M5 12h14M13 6l6 6-6 6"/>',

    voltar: '<path d="M15 18l-6-6 6-6"/>',

    // Três pontos, como o botão de hoje.
    menu:
      '<circle cx="5" cy="12" r="1.1"/><circle cx="12" cy="12" r="1.1"/>'
      + '<circle cx="19" cy="12" r="1.1"/>',

    avancar: '<path d="M9 18l6-6-6-6"/>',

    // O + do botão de lançar.
    adicionar: '<path d="M12 5v14M5 12h14"/>',

    // Alvo.
    orcamentos:
      '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/>'
      + '<circle cx="12" cy="12" r="1.1"/>',

    // Par espelhado: a seta sai da bandeja ou entra nela. A bandeja os separa
    // de `instalar`, que aparece na tela junto com o menu aberto.
    exportar: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4 15v5h16v-5"/>',
    importar: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4 15v5h16v-5"/>',

    // Painel em blocos: o Início é o resumo. Casa não, porque é `moradia`.
    // Blocos pequenos de propósito: maiores, pesam bem mais que o vizinho da
    // barra de navegação, `transacoes`.
    inicio:
      '<rect x="4.5" y="4.5" width="4.5" height="4.5" rx="1.2"/>'
      + '<rect x="15" y="4.5" width="4.5" height="4.5" rx="1.2"/>'
      + '<rect x="4.5" y="15" width="4.5" height="4.5" rx="1.2"/>'
      + '<rect x="15" y="15" width="4.5" height="4.5" rx="1.2"/>',

    // Lista com marcadores.
    transacoes:
      '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.1"/>'
      + '<circle cx="4.5" cy="12" r="1.1"/><circle cx="4.5" cy="18" r="1.1"/>',

    // Seta descendo até a base.
    instalar: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',

    // Lixeira.
    apagar:
      '<path d="M3.5 7h17M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'
      + '<path d="M5 7l1 11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-11M9.9 11v5M14.1 11v5"/>',
  };

  const NOMES = Object.keys(CORPO);

  function tem(nome) {
    return Object.prototype.hasOwnProperty.call(CORPO, nome);
  }

  /* Devolve a marcação pronta. Decorativo sempre: o nome aparece escrito ao
     lado (ou o botão tem aria-label), então anunciar o ícone seria repetição. */
  function svg(nome, tamanho) {
    if (!tem(nome)) return '';
    const t = tamanho || 22;
    return `<svg width="${t}" height="${t}" viewBox="0 0 ${CAIXA} ${CAIXA}"`
      + ` fill="none" stroke="currentColor" stroke-width="${TRACO}"`
      + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
      + CORPO[nome] + '</svg>';
  }

  window.Icones = { svg, tem, NOMES, CAIXA, TRACO };
}(window));
