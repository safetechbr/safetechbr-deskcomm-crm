"use client";
import { useContext } from "react";
import { QueryClientContext } from "@tanstack/react-query";

import { useAuth } from "@/hooks/auth/AuthProvider";
import { useContactOrigins } from "@/hooks/inbox/useContactOrigins";
import { useT } from "@/hooks/i18n/useT";
import { SEM_ORIGEM } from "@/lib/inbox/origem-do-filtro";
import { corDaOrigem } from "@/lib/origem/cor";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const TODAS = "all";

/**
 * Filtro "por origem" da Central: de qual anúncio, campanha ou link o cliente
 * veio. Só aparece quando a organização já tem alguma origem cadastrada (ou o
 * filtro já está ativo) — sem catálogo, o seletor ofereceria só "Sem origem" e
 * ensinaria o olho a ignorar a barra de filtros.
 */
export function SeletorDeOrigem(props: {
  value: string | undefined;
  onChange: (origem: string | undefined) => void;
}) {
  // Sem o provedor de consultas (telas montadas isoladas) não há de onde ler o
  // catálogo: o seletor simplesmente não aparece, como o de atendente.
  const temProvedor = useContext(QueryClientContext) !== undefined;
  return temProvedor ? <SeletorComCatalogo {...props} /> : null;
}

function SeletorComCatalogo({
  value,
  onChange,
}: {
  value: string | undefined;
  onChange: (origem: string | undefined) => void;
}) {
  const t = useT();
  const { activeOrg } = useAuth();
  const { data } = useContactOrigins(activeOrg?.orgId ?? null);
  const origens = Array.isArray(data) ? data : [];
  if (origens.length === 0 && value == null) return null;
  const foraDaLista = value != null && value !== SEM_ORIGEM && !origens.some((o) => o.id === value);

  return (
    <Select value={value ?? TODAS} onValueChange={(v) => onChange(v === TODAS ? undefined : v)}>
      <SelectTrigger
        className={cn(
          "h-8 min-w-0 flex-1 rounded-full border-transparent bg-surface-elevated px-3 text-xs shadow-none",
          value != null && "border-accent bg-accent-soft text-accent",
        )}
        aria-label={t("Filtrar por origem")}
      >
        <SelectValue placeholder={t("Todas as origens")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={TODAS}>{t("Todas as origens")}</SelectItem>
        <SelectItem value={SEM_ORIGEM}>{t("Sem origem identificada")}</SelectItem>
        {foraDaLista && value != null && (
          <SelectItem value={value}>{t("Origem removida")}</SelectItem>
        )}
        {origens.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: corDaOrigem(o) }}
              />
              {o.nome}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
