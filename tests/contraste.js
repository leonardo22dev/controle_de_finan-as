/* Contraste WCAG e leitura dos tokens de tema, para que as afirmações de
 * acessibilidade do projeto virem teste.
 */

function luminancia(hex) {
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error('cor inválida: ' + hex);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function razao(hexA, hexB) {
  const [claro, escuro] = [luminancia(hexA), luminancia(hexB)].sort((a, b) => b - a);
  return (claro + 0.05) / (escuro + 0.05);
}

function declaracoes(css, seletor) {
  const bloco = css.match(seletor);
  if (!bloco) throw new Error('bloco de tema não encontrado: ' + seletor);
  const mapa = {};
  for (const [, nome, valor] of bloco[1].matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/gi)) {
    mapa[nome] = valor.replace(/\s+/g, '').toLowerCase();
  }
  return mapa;
}

// O escuro só sobrescreve parte dos tokens; o resto vem do claro.
function lerTokens(css, tema) {
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const claro = declaracoes(limpo, /(?:^|\})\s*:root\s*\{([^}]*)\}/);
  if (tema === 'claro') return claro;
  return {
    ...claro,
    ...declaracoes(limpo,
      /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-tema="claro"\]\)\s*\{([^}]*)\}/),
  };
}

module.exports = { razao, lerTokens };
