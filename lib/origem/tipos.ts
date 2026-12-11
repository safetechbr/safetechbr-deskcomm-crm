/**
 * Vocabulário da origem do contato — as MESMAS listas que os CHECKs de
 * `contact_origins.tipo` e `contacts.origem_definida_por` (migration 9710).
 * Vigiado por `tests/invariants/vocabulario-banco-x-typescript.test.ts`.
 */

/**
 * De onde a origem saiu:
 *  - `anuncio_meta`   anúncio clique-para-WhatsApp (chave = id do anúncio)
 *  - `anuncio_google` anúncio do Google (chave fixa: não há id de anúncio nesse caminho)
 *  - `site`           código de campanha vindo de página (chave = `utm_campaign`)
 *  - `frase`          frase/código no texto da primeira mensagem, cadastrada pela loja
 *  - `manual`         criada pela loja para marcar à mão
 */
export const TIPOS_DE_ORIGEM = [
  "anuncio_meta",
  "anuncio_google",
  "site",
  "frase",
  "manual",
] as const;
export type TipoDeOrigem = (typeof TIPOS_DE_ORIGEM)[number];

/** Quem definiu a origem do contato. */
export const ORIGEM_DEFINIDA_POR = ["automatico", "manual"] as const;
export type OrigemDefinidaPor = (typeof ORIGEM_DEFINIDA_POR)[number];

/** Os tipos que a criação AUTOMÁTICA usa (os de chave externa). */
export type TipoDeOrigemAutomatica = Extract<
  TipoDeOrigem,
  "anuncio_meta" | "anuncio_google" | "site"
>;
