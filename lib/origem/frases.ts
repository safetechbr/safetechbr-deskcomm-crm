import { z } from "zod";

import { TAMANHO_MINIMO_DA_FRASE, normalizarTexto } from "./resolver";

/** As frases que reconhecem uma origem: curtas o bastante para digitar, longas o bastante para não etiquetar errado. */
export const frasesSchema = z
  .array(z.string().trim().min(TAMANHO_MINIMO_DA_FRASE).max(80))
  .max(10)
  .transform((l) => {
    const vistas = new Set<string>();
    return l.filter((f) => {
      const k = normalizarTexto(f);
      if (vistas.has(k)) return false;
      vistas.add(k);
      return true;
    });
  });

export const mensagemProntaSchema = z.string().trim().max(300).nullable();

/**
 * Frase que já identifica OUTRA origem da empresa: duas origens brigando pela
 * mesma frase fariam o cliente cair numa ou noutra sem ninguém saber por quê.
 */
export function fraseEmConflito(
  frases: readonly string[],
  outras: ReadonlyArray<{ frases: readonly string[] | null }>,
): string | null {
  const usadas = new Set(outras.flatMap((o) => (o.frases ?? []).map(normalizarTexto)));
  return frases.find((f) => usadas.has(normalizarTexto(f))) ?? null;
}
