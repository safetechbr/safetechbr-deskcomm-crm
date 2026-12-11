/**
 * Decide a ORIGEM de um contato — função pura, sem banco.
 *
 * Ordem de prioridade (a primeira que responde vence):
 *   1. anúncio clique-para-WhatsApp já gravado no contato (`source_metadata`
 *      com `ad_platform = meta_ads`) → origem pela chave do anúncio;
 *   2. anúncio do Google / código de campanha de página (`google_ads` / `site`);
 *   3. frase cadastrada pela loja, no texto da PRIMEIRA mensagem do contato;
 *   4. nada → `null` ("Sem origem identificada", que é calculado, não gravado).
 *
 * Quem grava o `source_metadata` é a ingestão de cada canal
 * (`lib/leads/atribuicao-de-anuncio.ts`); aqui só se LÊ o formato agnóstico,
 * nunca o payload de um transporte.
 *
 * O texto do cliente é entrada não confiável: a frase serve só de RÓTULO de
 * origem, nunca de permissão. E só vale na primeira mensagem — quem chama passa
 * `null` em `textoDaPrimeiraMensagem` para qualquer outra.
 */
import type { TipoDeOrigemAutomatica } from "./tipos";

/** Uma origem do catálogo que se reconhece por frase. */
export interface OrigemPorFrase {
  id: string;
  frases: readonly string[];
  /** Origem juntada a outra: quem casa a frase recebe o destino da junção. */
  junta_em: string | null;
}

export interface EntradaDoResolvedor {
  sourceMetadata: unknown;
  /** O texto, SÓ se esta é a primeira mensagem do contato; senão `null`. */
  textoDaPrimeiraMensagem: string | null;
  origensPorFrase: readonly OrigemPorFrase[];
}

export type DecisaoDeOrigem =
  /** Origem automática pela chave externa — cria no catálogo se ainda não existe. */
  | { via: "chave"; tipo: TipoDeOrigemAutomatica; chave: string; nomeSugerido: string }
  /** Origem já cadastrada, reconhecida pela frase. */
  | { via: "frase"; origemId: string; frase: string };

/** Frase mais curta que isto casaria por acaso ("oi", "ok"). */
export const TAMANHO_MINIMO_DA_FRASE = 3;

const TAMANHO_MAXIMO_DO_NOME = 120;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/** Minúsculas, sem acento, espaços colapsados — "Corolla  2020" casa "corolla 2020". */
export function normalizarTexto(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

const nome = (s: string) => s.slice(0, TAMANHO_MAXIMO_DO_NOME);

/** Fontes 1 e 2: o que a ingestão já gravou no contato. */
function pelaAtribuicao(sourceMetadata: unknown): DecisaoDeOrigem | null {
  const m = obj(sourceMetadata);
  const plataforma = str(m?.ad_platform);
  if (!m || !plataforma) return null;

  if (plataforma === "meta_ads") {
    const adId = str(m.ad_id);
    const titulo = str(m.ad_title);
    if (adId) {
      return {
        via: "chave",
        tipo: "anuncio_meta",
        chave: adId,
        nomeSugerido: nome(titulo ?? `Anúncio ${adId.slice(-6)}`),
      };
    }
    // Sem id do anúncio (payload incompleto): ainda é anúncio pago, só não dá
    // para separar qual. Uma origem genérica é melhor que nenhuma.
    return {
      via: "chave",
      tipo: "anuncio_meta",
      chave: "meta_ads",
      nomeSugerido: "Anúncio Facebook/Instagram",
    };
  }

  if (plataforma === "google_ads") {
    return {
      via: "chave",
      tipo: "anuncio_google",
      chave: "google_ads",
      nomeSugerido: "Google Ads",
    };
  }

  if (plataforma === "site") {
    const campanha = str(m.utm_campaign);
    return {
      via: "chave",
      tipo: "site",
      chave: campanha ?? "site",
      nomeSugerido: nome(campanha ?? "Site"),
    };
  }

  return null;
}

/**
 * Fonte 3: a frase. Vence a frase MAIS LONGA que casar (a mais específica:
 * "corolla 2020" ganha de "corolla"); empate fica com a primeira da lista, que
 * quem chama entrega em ordem de criação.
 */
function pelaFrase(
  texto: string | null,
  origens: readonly OrigemPorFrase[],
): DecisaoDeOrigem | null {
  if (!texto) return null;
  const alvo = normalizarTexto(texto);
  if (!alvo) return null;

  let melhor: { origemId: string; frase: string; tamanho: number } | null = null;
  for (const origem of origens) {
    for (const frase of origem.frases) {
      const f = normalizarTexto(frase);
      if (f.length < TAMANHO_MINIMO_DA_FRASE) continue;
      if (!alvo.includes(f)) continue;
      if (!melhor || f.length > melhor.tamanho) {
        melhor = { origemId: origem.junta_em ?? origem.id, frase, tamanho: f.length };
      }
    }
  }
  return melhor ? { via: "frase", origemId: melhor.origemId, frase: melhor.frase } : null;
}

export function resolverOrigem(entrada: EntradaDoResolvedor): DecisaoDeOrigem | null {
  return (
    pelaAtribuicao(entrada.sourceMetadata) ??
    pelaFrase(entrada.textoDaPrimeiraMensagem, entrada.origensPorFrase)
  );
}
