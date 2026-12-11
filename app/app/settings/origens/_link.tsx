"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/hooks/i18n/useT";
import { montarLinkComMensagem } from "@/lib/origem/link-com-mensagem";

const CHAVE_DO_NUMERO = "origens:numero-do-whatsapp";

/**
 * O link `wa.me` com a mensagem pronta, o botão Copiar e o QR Code. O número é o
 * do WhatsApp da loja; fica lembrado neste navegador para não digitar de novo.
 */
export function LinkComMensagem({ mensagem }: { mensagem: string }) {
  const t = useT();
  const [numero, setNumero] = useState("");
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    try {
      setNumero(window.localStorage.getItem(CHAVE_DO_NUMERO) ?? "");
    } catch {
      /* navegador sem armazenamento: segue sem lembrar */
    }
  }, []);

  const link = montarLinkComMensagem(numero, mensagem);

  useEffect(() => {
    let vivo = true;
    if (!link) return;
    QRCode.toDataURL(link, { margin: 1, width: 192 })
      .then((url) => vivo && setQr(url))
      .catch(() => vivo && setQr(null));
    return () => {
      vivo = false;
    };
  }, [link]);

  return (
    <div className="flex flex-col gap-2 rounded-md bg-muted/40 p-3">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t("WhatsApp da loja (com DDD)")}
        <Input
          value={numero}
          inputMode="tel"
          placeholder="(11) 99999-9999"
          onChange={(e) => {
            setNumero(e.target.value);
            try {
              window.localStorage.setItem(CHAVE_DO_NUMERO, e.target.value);
            } catch {
              /* ignora */
            }
          }}
          className="max-w-xs"
        />
      </label>
      {link ? (
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <code className="rounded bg-background p-2 text-xs break-all" data-testid="link-wame">
              {link}
            </code>
            <Button
              variant="outline"
              className="self-start"
              onClick={() => {
                void navigator.clipboard
                  .writeText(link)
                  .then(() => toast.success(t("Link copiado.")))
                  .catch(() => toast.error(t("Não foi possível copiar.")));
              }}
            >
              {t("Copiar link")}
            </Button>
          </div>
          {qr && link && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qr}
              alt={t("QR Code do link")}
              width={96}
              height={96}
              className="rounded bg-white p-1"
            />
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {t("Preencha o número e a mensagem pronta para ver o link e o QR Code.")}
        </p>
      )}
    </div>
  );
}
