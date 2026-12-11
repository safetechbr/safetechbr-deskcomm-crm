import { normalizarTexto } from "./resolver";

/**
 * O link com mensagem pronta (`https://wa.me/<número>?text=<mensagem>`), que a
 * loja cola no anúncio de portal, no cartaz, na bio do Instagram ou vira QR Code.
 * Quando o cliente toca, o WhatsApp abre com a mensagem já escrita; a frase da
 * origem reconhece essa mensagem na primeira conversa.
 *
 * Função pura: nada aqui lê banco nem rede.
 */

/** O WhatsApp aceita bem mais, mas mensagem longa vira link ilegível e o cliente edita. */
export const TAMANHO_MAXIMO_DA_MENSAGEM = 300;

/**
 * Só dígitos, com o 55 do Brasil quando o número vier sem país (10 ou 11 dígitos).
 * `null` quando não parece um telefone.
 */
export function normalizarNumeroDoLink(bruto: string): string | null {
  const digitos = bruto.replace(/\D/g, "");
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  if (digitos.length >= 12 && digitos.length <= 15) return digitos;
  return null;
}

export function montarLinkComMensagem(numero: string, mensagem: string): string | null {
  const n = normalizarNumeroDoLink(numero);
  const texto = mensagem.trim();
  if (!n || texto === "" || texto.length > TAMANHO_MAXIMO_DA_MENSAGEM) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

/**
 * Sugere o código curto que vai no fim da mensagem: "Corolla 2020" → "#C20".
 * Inicial de cada palavra de letras + últimos dois dígitos de cada número.
 */
export function sugerirCodigoCurto(nome: string): string {
  const partes = normalizarTexto(nome)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((p) => (/^\d+$/.test(p) ? p.slice(-2) : p[0]!.toUpperCase()));
  const codigo = partes.join("").slice(0, 8);
  return codigo.length >= 2 ? `#${codigo}` : "";
}

const FRASES_GENERICAS = new Set([
  "ola",
  "oi",
  "bom dia",
  "boa tarde",
  "boa noite",
  "quero",
  "tenho interesse",
  "gostaria de saber mais",
  "mais informacoes",
  "vi o anuncio",
  "vi seu anuncio",
]);

/** Frase curta ou comum etiqueta cliente errado: a tela avisa e sugere o código. */
export function fraseEhGenerica(frase: string): boolean {
  const f = normalizarTexto(frase)
    .replace(/[!?.,]/g, "")
    .trim();
  return f.length < 5 || FRASES_GENERICAS.has(f);
}
