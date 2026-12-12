import type { Vistoria } from "./laudo-vistoria";

/** Depois disto a vistoria de entrada pede revisão: o carro pode ter mudado. */
export const DIAS_DE_VALIDADE_DA_VISTORIA_DE_ENTRADA = 30;

const DIA_MS = 86_400_000;

/** Dias inteiros entre duas datas `AAAA-MM-DD` (nulo quando falta uma delas). */
export function diasEntre(de?: string, ate?: string): number | null {
  if (!de || !ate) return null;
  const a = Date.parse(`${de}T00:00:00Z`);
  const b = Date.parse(`${ate}T00:00:00Z`);
  return Number.isNaN(a) || Number.isNaN(b) ? null : Math.floor((b - a) / DIA_MS);
}

/** A vistoria de entrada é velha demais (ou sem data): confirmar sem olhar não vale. */
export function vistoriaDeEntradaVencida(entrada: Vistoria, hoje: string): boolean {
  const dias = diasEntre(entrada.data, hoje);
  return dias == null || dias > DIAS_DE_VALIDADE_DA_VISTORIA_DE_ENTRADA;
}

/** Há algum item já marcado no laudo da venda? Então não oferecemos copiar por cima. */
export function laudoTemItens(v: Vistoria | undefined): boolean {
  return Object.values(v?.itens ?? {}).some((i) => i?.estado);
}

/**
 * Laudo da venda a partir da vistoria de entrada. NUNCA é silencioso: só roda no clique
 * do vendedor e grava a data da vistoria de origem (`confirmada_da_entrada`).
 * Não copia a identificação (placa, chassi, motor, Renavam), que é conferida com o
 * documento na hora, nem "o comprador acompanhou", que é desta venda.
 */
export function confirmarVistoriaDeEntrada(
  entrada: Vistoria,
  { hoje, km, atual }: { hoje: string; km?: number | null; atual?: Vistoria },
): Vistoria {
  const { identificacao: _id, comprador_acompanhou: _ca, ...resto } = entrada;
  void _id;
  void _ca;
  return {
    ...resto,
    itens: structuredClone(entrada.itens ?? {}),
    avarias: entrada.avarias ? structuredClone(entrada.avarias) : undefined,
    cautelar: entrada.cautelar ? structuredClone(entrada.cautelar) : undefined,
    data: hoje,
    hora: "",
    // A km conferida na venda é a do cadastro; sem ela, a da entrada.
    km: km ?? entrada.km,
    vistoriador: atual?.vistoriador || entrada.vistoriador || "",
    ...(atual?.comprador_acompanhou != null ? { comprador_acompanhou: atual.comprador_acompanhou } : {}),
    confirmada_da_entrada: entrada.data,
  };
}

/** Placa, chassi, motor e Renavam conferem e não há sinal de remarcação. */
export function identificacaoConferida(v: Vistoria | undefined): boolean {
  const id = v?.identificacao;
  return (
    id?.placa === "confere" &&
    id?.chassi === "confere" &&
    id?.motor === "confere" &&
    id?.renavam === "confere" &&
    id?.remarcacao === "nao"
  );
}

/** Marca (ou desmarca) a conferência de identificação com o documento. */
export function conferirIdentificacao(v: Vistoria, conferido: boolean): Vistoria {
  return {
    ...v,
    identificacao: conferido
      ? { placa: "confere", chassi: "confere", motor: "confere", renavam: "confere", remarcacao: "nao" }
      : undefined,
  };
}
