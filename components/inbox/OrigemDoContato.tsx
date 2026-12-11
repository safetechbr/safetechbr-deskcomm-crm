"use client";
import { useAuth } from "@/hooks/auth/AuthProvider";
import { useContactOrigins } from "@/hooks/inbox/useContactOrigins";
import { useOrigemDoContato, useTrocarOrigemDoContato } from "@/hooks/inbox/useOrigemDoContato";
import { useT } from "@/hooks/i18n/useT";
import { roleAtLeast } from "@/lib/auth/types";
import { corDaOrigem } from "@/lib/origem/cor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const NENHUMA = "none";

/**
 * De onde o cliente veio, no painel da conversa — com a troca à mão para quem
 * atende. O etiquetador preenche sozinho; aqui a pessoa corrige uma origem errada
 * ou marca a de um cliente que nenhuma regra reconheceu. Viewer só lê.
 */
export function OrigemDoContato({ contactId }: { contactId: string }) {
  const t = useT();
  const { activeOrg } = useAuth();
  const { data: origens } = useContactOrigins(activeOrg?.orgId ?? null);
  const { data: atual } = useOrigemDoContato(contactId);
  const trocar = useTrocarOrigemDoContato(contactId);
  const podeTrocar = roleAtLeast(activeOrg?.role, "agent");

  const todas = Array.isArray(origens) ? origens : [];
  const origemId = atual?.origem_id ?? null;
  // Desativada não se oferece para troca nova, mas a que o cliente já tem continua visível.
  const lista = todas.filter((o) => o.ativa || o.id === origemId);
  const nomeAtual = lista.find((o) => o.id === origemId)?.nome;
  // Sem nenhuma origem no catálogo e nenhuma no contato, não há o que escolher.
  if (lista.length === 0 && origemId == null) return null;

  const rotuloDeQuem =
    atual?.definida_por === "manual"
      ? t("Escolhida por alguém da equipe")
      : t("Identificada automaticamente");

  return (
    <section aria-label={t("Origem do cliente")} className="flex flex-col gap-1.5 px-4 py-3">
      <h3 className="text-xs font-semibold text-text-muted">{t("Origem do cliente")}</h3>
      {podeTrocar ? (
        <Select
          value={origemId ?? NENHUMA}
          disabled={trocar.isPending}
          onValueChange={(v) => trocar.mutate(v === NENHUMA ? null : v)}
        >
          <SelectTrigger className="h-8 text-xs" aria-label={t("Trocar a origem do cliente")}>
            <SelectValue placeholder={t("Sem origem identificada")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NENHUMA}>{t("Sem origem identificada")}</SelectItem>
            {lista.map((o) => (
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
      ) : (
        <p className="text-sm">{nomeAtual ?? t("Sem origem identificada")}</p>
      )}
      {origemId != null && <p className="text-[11px] text-text-subtle">{rotuloDeQuem}</p>}
    </section>
  );
}
