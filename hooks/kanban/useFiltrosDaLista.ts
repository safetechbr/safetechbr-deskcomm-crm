"use client";
/**
 * O ESTADO DA LISTA DO FUNIL NA URL (#3172, fatia 2).
 *
 * Filtros e ordem moram na query string da PÁGINA (`?visao=lista&status=open&…`),
 * com os mesmos nomes de parâmetro da rota. É o que torna o endereço da Lista
 * compartilhável e faz o filtro sobreviver ao F5 — e, na fatia 3, é o que a visão
 * salva guarda.
 *
 * Os DEMAIS parâmetros ficam onde estão: escrever o filtro não apaga `?visao=` nem
 * `?lead=` (o filtro do quadro já aprendeu isto — ver `_client.tsx`). Só as chaves
 * de `CHAVES_DA_LISTA_NA_URL` são reescritas.
 *
 * URL inválida (um link colado à mão) cai no estado SEM filtro e entrega `recusa`
 * para a tela MOSTRAR: a rota responde 422 e a tela não pode quebrar, mas também
 * não pode descartar em silêncio.
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

import {
  CHAVES_DA_LISTA_NA_URL,
  filtrosParaParams,
  lerListaDaUrl,
  type FiltrosDaLista,
  type OrdemDaLista,
} from "@/lib/leads/filtros-da-lista";

export function useFiltrosDaLista() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const leitura = useMemo(() => lerListaDaUrl(searchParams), [searchParams]);

  const escrever = useCallback(
    (filtros: FiltrosDaLista, ordem: OrdemDaLista | null) => {
      const p = new URLSearchParams(searchParams.toString());
      for (const chave of CHAVES_DA_LISTA_NA_URL) p.delete(chave);
      for (const [chave, valor] of filtrosParaParams(filtros, ordem)) p.append(chave, valor);
      const qs = p.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams],
  );

  const setFiltros = useCallback(
    (filtros: FiltrosDaLista) => escrever(filtros, leitura.ordem),
    [escrever, leitura.ordem],
  );
  const setOrdem = useCallback(
    (ordem: OrdemDaLista | null) => escrever(leitura.filtros, ordem),
    [escrever, leitura.filtros],
  );
  const limpar = useCallback(() => escrever({}, null), [escrever]);
  // Filtros E ordem numa escrita só (abrir uma visão salva): duas escritas seguidas
  // fariam a segunda ler o estado da URL ANTES da primeira.
  const aplicar = useCallback(
    (filtros: FiltrosDaLista, ordem: OrdemDaLista | null) => escrever(filtros, ordem),
    [escrever],
  );

  return {
    filtros: leitura.filtros,
    ordem: leitura.ordem,
    recusa: leitura.recusa,
    setFiltros,
    setOrdem,
    limpar,
    aplicar,
  };
}
