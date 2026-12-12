import type { EtapaDoFunil } from "./negocio-da-conversa";

/** Minúscula e sem acento: "NEGOCIAÇÃO" e "negociacao" são a mesma busca. */
function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * A busca da paleta de etapas (`m` no Inbox): trecho do nome, em qualquer lugar
 * dele, sem diferença de acento nem de caixa. Busca vazia devolve todas.
 *
 * Mantém a ORDEM do funil — a paleta mostra o quadro como o atendente o conhece,
 * não por "relevância".
 */
export function filtrarEtapas<E extends Pick<EtapaDoFunil, "name">>(
  etapas: readonly E[],
  busca: string,
): E[] {
  const q = normalizar(busca);
  if (!q) return [...etapas];
  return etapas.filter((e) => normalizar(e.name).includes(q));
}
