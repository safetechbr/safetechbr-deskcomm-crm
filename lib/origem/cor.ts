/**
 * A cor da bolinha de uma origem. A loja ainda não escolhe cor (a tela de
 * configuração vem depois), então a cor nasce do id: cada origem ganha SEMPRE a
 * mesma, e duas origens ao lado na lista raramente se confundem. Quando a coluna
 * `cor` trouxer um `#rrggbb`, ele vale.
 *
 * É só a bolinha; o texto do chip segue a cor neutra da tela, que é o que garante
 * contraste em qualquer tema.
 */
const HEX = /^#[0-9a-f]{6}$/i;

export function corDaOrigem(origem: { id: string; cor: string | null }): string {
  if (origem.cor && HEX.test(origem.cor)) return origem.cor;
  let h = 0;
  for (let i = 0; i < origem.id.length; i++) h = (h * 31 + origem.id.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 65% 48%)`;
}
