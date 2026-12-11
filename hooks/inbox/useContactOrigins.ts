"use client";
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";
import type { OrigemDoCatalogo } from "@/lib/origem/catalogo";

/**
 * O catálogo de origens da organização — alimenta o seletor "Origem" da Central
 * e o chip de cada conversa. A chave leva a organização: trocar de organização
 * nunca pode mostrar o catálogo da anterior.
 */
export function useContactOrigins(orgId: string | null) {
  return useQuery({
    queryKey: ["contact-origins", orgId],
    enabled: !!orgId,
    // Origem nova nasce sozinha quando chega o primeiro cliente do anúncio; um
    // minuto de cache basta, e o chip cai no rótulo genérico até a lista renovar.
    staleTime: 60_000,
    queryFn: () =>
      apiClient.get<{ data: OrigemDoCatalogo[] }>("/api/v1/contact-origins").then((r) => r.data),
  });
}
