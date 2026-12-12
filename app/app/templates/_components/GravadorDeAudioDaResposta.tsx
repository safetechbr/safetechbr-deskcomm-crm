"use client";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { gravacaoParaWav } from "@/lib/templates/gravacao-wav";
import { Microphone, Stop, Trash } from "@/lib/ui/icons";

/** Teto da gravação: 5 min em WAV 16 kHz mono ≈ 9,6 MB, dentro dos 16 MB da rota. */
const TETO_DA_GRAVACAO_S = 5 * 60;

interface Props {
  /** O arquivo do formulário; só é "gravação" se nasceu aqui (nome `gravacao-…`). */
  arquivo: File | null;
  onGravado: (arquivo: File | null) => void;
}

function formatar(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Grava a voz na hora, dentro do formulário da resposta rápida:
 * Gravar → (timer) → Parar → prévia com play → Regravar ou Criar.
 */
export function GravadorDeAudioDaResposta({ arquivo, onGravado }: Props) {
  const t = useT();
  const [gravando, setGravando] = React.useState(false);
  const [convertendo, setConvertendo] = React.useState(false);
  const [segundos, setSegundos] = React.useState(0);
  const recorder = React.useRef<MediaRecorder | null>(null);
  const stream = React.useRef<MediaStream | null>(null);
  const pedacos = React.useRef<Blob[]>([]);
  const descartar = React.useRef(false);
  const iniciando = React.useRef(false);

  const gravacao = arquivo && arquivo.name.startsWith("gravacao-") ? arquivo : null;
  const previa = React.useMemo(() => (gravacao ? URL.createObjectURL(gravacao) : null), [gravacao]);
  React.useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);

  React.useEffect(() => {
    if (!gravando) return;
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [gravando]);

  const soltarMicrofone = () => {
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
  };

  // Fechar o formulário no meio da gravação não pode deixar o microfone aberto.
  React.useEffect(
    () => () => {
      descartar.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      soltarMicrofone();
    },
    [],
  );

  const parar = React.useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  // Teto de duração: para sozinho para o arquivo caber na rota.
  React.useEffect(() => {
    if (gravando && segundos >= TETO_DA_GRAVACAO_S) parar();
  }, [gravando, segundos, parar]);

  async function iniciar() {
    if (iniciando.current || gravando) return;
    iniciando.current = true;
    try {
      const fluxo = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.current = fluxo;
      const rec = new MediaRecorder(fluxo);
      pedacos.current = [];
      descartar.current = false;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) pedacos.current.push(e.data);
      };
      rec.onstop = () => {
        soltarMicrofone();
        setGravando(false);
        setSegundos(0);
        if (descartar.current || pedacos.current.length === 0) return;
        const bruto = new Blob(pedacos.current, { type: rec.mimeType || "audio/webm" });
        setConvertendo(true);
        gravacaoParaWav(bruto)
          .then((wav) => onGravado(wav))
          .catch(() => toast.error(t("Não consegui processar a gravação. Tente de novo.")))
          .finally(() => setConvertendo(false));
      };
      recorder.current = rec;
      rec.start();
      setSegundos(0);
      setGravando(true);
    } catch {
      soltarMicrofone();
      toast.error(t("Não consegui acessar o microfone. Verifique a permissão do navegador."));
    } finally {
      iniciando.current = false;
    }
  }

  if (gravando) {
    return (
      <div className="flex items-center gap-3 rounded-md border border-destructive/40 px-3 py-2" role="status">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-destructive" aria-hidden />
        <span className="text-sm tabular-nums text-destructive">
          {t("Gravando…")} {formatar(segundos)}
        </span>
        <div className="ml-auto flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t("Cancelar gravação")}
            onClick={() => {
              descartar.current = true;
              parar();
            }}
          >
            <Trash size={16} aria-hidden />
          </Button>
          <Button type="button" size="sm" onClick={parar} aria-label={t("Parar gravação")}>
            <Stop size={16} weight="fill" aria-hidden /> {t("Parar")}
          </Button>
        </div>
      </div>
    );
  }

  if (convertendo) {
    return <p className="text-sm text-muted-foreground" role="status">{t("Preparando o áudio…")}</p>;
  }

  if (gravacao && previa) {
    return (
      <div className="space-y-2">
        <audio controls src={previa} className="h-9 w-full" aria-label={t("Prévia da gravação")} />
        <Button type="button" size="sm" variant="outline" onClick={() => { onGravado(null); void iniciar(); }}>
          <Microphone size={16} aria-hidden /> {t("Gravar de novo")}
        </Button>
      </div>
    );
  }

  return (
    <Button type="button" variant="outline" onClick={iniciar}>
      <Microphone size={16} weight="fill" aria-hidden /> {t("Gravar áudio agora")}
    </Button>
  );
}
