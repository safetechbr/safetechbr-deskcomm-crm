"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { fraseEhGenerica, sugerirCodigoCurto } from "@/lib/origem/link-com-mensagem";

import { LinkComMensagem } from "./_link";

/** Frases digitadas separadas por vírgula ou por linha. */
export function lerFrases(texto: string): string[] {
  return texto
    .split(/[,\n]/)
    .map((f) => f.trim())
    .filter(Boolean);
}

/**
 * Nova origem por frase/link: o nome, o código curto sugerido (`#C20`) e a
 * mensagem pronta que o cliente vai mandar. O código vira a frase que reconhece.
 */
export function NovaOrigemPorFrase() {
  const t = useT();
  const router = useRouter();
  const [nome, setNome] = useState("");
  const [codigo, setCodigo] = useState("");
  const [codigoEditado, setCodigoEditado] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [mensagemEditada, setMensagemEditada] = useState(false);
  const [pendente, comecar] = useTransition();

  const aoMudarONome = (v: string) => {
    setNome(v);
    const c = codigoEditado ? codigo : sugerirCodigoCurto(v);
    if (!codigoEditado) setCodigo(c);
    if (!mensagemEditada)
      setMensagem(v.trim() ? `${t("Olá! Vi o anúncio")} ${v.trim()} ${c}`.trim() : "");
  };

  const aviso = codigo !== "" && fraseEhGenerica(codigo);
  const pronto = nome.trim() !== "" && codigo.trim() !== "" && mensagem.includes(codigo.trim());

  return (
    <section
      aria-label={t("Nova origem por link")}
      className="flex max-w-3xl flex-col gap-3 rounded-lg border border-dashed border-border p-4"
    >
      <h2 className="text-sm font-semibold">{t("Nova origem por link ou frase")}</h2>
      <p className="text-xs text-muted-foreground">
        {t(
          "Para anúncio de portal, cartaz ou bio: você gera um link com mensagem pronta e, quando o cliente manda a mensagem, o sistema reconhece de onde veio.",
        )}
      </p>
      <Input
        value={nome}
        maxLength={80}
        placeholder={t("Nome da origem (ex.: Corolla 2020)")}
        aria-label={t("Nome da nova origem")}
        onChange={(e) => aoMudarONome(e.target.value)}
      />
      <Input
        value={codigo}
        maxLength={80}
        placeholder="#C20"
        aria-label={t("Código curto")}
        onChange={(e) => {
          setCodigo(e.target.value);
          setCodigoEditado(true);
        }}
        className="max-w-48"
      />
      {aviso && (
        <p role="alert" className="text-xs text-destructive">
          {t(
            "Frase curta ou comum demais — use um código como #C20 para não marcar o cliente errado.",
          )}
        </p>
      )}
      <Input
        value={mensagem}
        maxLength={300}
        aria-label={t("Mensagem pronta")}
        onChange={(e) => {
          setMensagem(e.target.value);
          setMensagemEditada(true);
        }}
      />
      {mensagem && !mensagem.includes(codigo.trim()) && codigo.trim() !== "" && (
        <p role="alert" className="text-xs text-destructive">
          {t("A mensagem precisa conter o código, senão o sistema não reconhece.")}
        </p>
      )}
      <LinkComMensagem mensagem={mensagem} />
      <Button
        className="self-start"
        disabled={pendente || !pronto}
        onClick={() =>
          comecar(async () => {
            try {
              await apiClient.post("/api/v1/contact-origins", {
                nome: nome.trim(),
                frases: [codigo.trim()],
                mensagem_pronta: mensagem.trim(),
              });
              toast.success(t("Origem criada."));
              setNome("");
              setCodigo("");
              setMensagem("");
              setCodigoEditado(false);
              setMensagemEditada(false);
              router.refresh();
            } catch {
              toast.error(t("Não foi possível criar. A frase pode já estar em uso."));
            }
          })
        }
      >
        {t("Criar origem")}
      </Button>
    </section>
  );
}
