"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { corDaOrigem } from "@/lib/origem/cor";
import { fraseEhGenerica } from "@/lib/origem/link-com-mensagem";

import { LinkComMensagem } from "./_link";
import { NovaOrigemPorFrase, lerFrases } from "./_nova-por-frase";

export interface LinhaDeOrigem {
  id: string;
  nome: string;
  cor: string | null;
  tipo: "anuncio_meta" | "anuncio_google" | "site" | "frase" | "manual";
  nova: boolean;
  ativa: boolean;
  frases: string[];
  mensagem_pronta: string | null;
  clientes: number;
}

const NOME_DO_TIPO: Record<LinhaDeOrigem["tipo"], string> = {
  anuncio_meta: "Anúncio Facebook/Instagram",
  anuncio_google: "Anúncio Google",
  site: "Site",
  frase: "Frase ou link",
  manual: "Criada à mão",
};

export function PainelDeOrigens({ origens }: { origens: LinhaDeOrigem[] }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-4">
      <NovaOrigemPorFrase />
      {origens.length === 0 ? (
        <p className="max-w-xl text-sm text-muted-foreground">
          {t(
            "Nenhuma origem ainda. Elas aparecem aqui quando chegar o primeiro cliente de um anúncio.",
          )}
        </p>
      ) : (
        <ul className="flex max-w-3xl flex-col gap-3">
          {origens.map((o) => (
            <CartaoDeOrigem
              key={o.id}
              origem={o}
              outras={origens.filter((x) => x.id !== o.id && x.ativa)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function CartaoDeOrigem({ origem, outras }: { origem: LinhaDeOrigem; outras: LinhaDeOrigem[] }) {
  const t = useT();
  const router = useRouter();
  const [nome, setNome] = useState(origem.nome);
  const [cor, setCor] = useState(corDaOrigem(origem));
  const [destino, setDestino] = useState("");
  const [frases, setFrases] = useState(origem.frases.join(", "));
  const [pendente, comecar] = useTransition();

  const rodar = (acao: () => Promise<unknown>, ok: string) =>
    comecar(async () => {
      try {
        await acao();
        toast.success(ok);
        router.refresh();
      } catch {
        toast.error(t("Não foi possível salvar. Tente de novo."));
      }
    });

  const url = `/api/v1/contact-origins/${origem.id}`;
  const frasesMudaram = lerFrases(frases).join("|") !== origem.frases.join("|");
  const mudou = nome.trim() !== origem.nome || cor !== corDaOrigem(origem);

  return (
    <li
      className="flex flex-col gap-3 rounded-lg border border-border p-4"
      data-testid="origem-cartao"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{t(NOME_DO_TIPO[origem.tipo])}</span>
        <span aria-hidden>·</span>
        <span>
          {origem.clientes} {origem.clientes === 1 ? t("cliente") : t("clientes")}
        </span>
        {origem.nova && (
          <span className="rounded-full bg-accent-soft px-2 py-0.5 font-medium text-accent">
            {t("Novo — dê um nome")}
          </span>
        )}
        {!origem.ativa && (
          <span className="rounded-full bg-muted px-2 py-0.5">{t("Desativada")}</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="color"
          value={cor}
          onChange={(e) => setCor(e.target.value)}
          aria-label={t("Cor da origem")}
          className="size-9 shrink-0 cursor-pointer rounded border border-border bg-transparent p-0.5"
        />
        <Input
          value={nome}
          maxLength={80}
          onChange={(e) => setNome(e.target.value)}
          aria-label={t("Nome da origem")}
          className="min-w-48 flex-1"
        />
        <Button
          disabled={pendente || (!mudou && !frasesMudaram) || nome.trim() === ""}
          onClick={() =>
            rodar(
              () =>
                apiClient.patch(url, {
                  nome: nome.trim(),
                  cor,
                  ...(frasesMudaram ? { frases: lerFrases(frases) } : {}),
                }),
              t("Origem salva."),
            )
          }
        >
          {t("Salvar")}
        </Button>
      </div>

      {origem.tipo === "frase" && (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("Frases que reconhecem esta origem (separe por vírgula)")}
            <Input
              value={frases}
              onChange={(e) => setFrases(e.target.value)}
              aria-label={t("Frases da origem")}
            />
          </label>
          {lerFrases(frases).some(fraseEhGenerica) && (
            <p role="alert" className="text-xs text-destructive">
              {t(
                "Frase curta ou comum demais — use um código como #C20 para não marcar o cliente errado.",
              )}
            </p>
          )}
          {origem.mensagem_pronta && <LinkComMensagem mensagem={origem.mensagem_pronta} />}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {outras.length > 0 && (
          <>
            <select
              value={destino}
              onChange={(e) => setDestino(e.target.value)}
              aria-label={t("Juntar com")}
              className="h-9 rounded-md border border-border bg-background px-2 text-sm"
            >
              <option value="">{t("Juntar com…")}</option>
              {outras.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nome}
                </option>
              ))}
            </select>
            <Button
              variant="outline"
              disabled={pendente || destino === ""}
              onClick={() => {
                const alvo = outras.find((o) => o.id === destino)?.nome ?? "";
                if (
                  !window.confirm(
                    `${t("Juntar")} “${origem.nome}” → “${alvo}”? ${t("Os clientes passam para a origem escolhida.")}`,
                  )
                )
                  return;
                rodar(
                  () => apiClient.post(`${url}/juntar`, { destino_id: destino }),
                  t("Origens juntadas."),
                );
              }}
            >
              {t("Juntar")}
            </Button>
          </>
        )}
        <Button
          variant="ghost"
          className="ml-auto"
          disabled={pendente}
          onClick={() =>
            rodar(
              () => apiClient.patch(url, { ativa: !origem.ativa }),
              origem.ativa ? t("Origem desativada.") : t("Origem reativada."),
            )
          }
        >
          {origem.ativa ? t("Desativar") : t("Reativar")}
        </Button>
      </div>
    </li>
  );
}
