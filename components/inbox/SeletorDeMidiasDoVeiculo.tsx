"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { Check, Play } from "@/lib/ui/icons";
import { tituloDoVeiculo, type Veiculo } from "@/lib/veiculos/regras";

interface Midia {
  caminho: string;
  url: string;
}
interface Midias {
  fotos: Midia[];
  video: Midia | null;
}

/** O que o atendente marcou: caminhos das fotos, se leva o vídeo e se leva a ficha. */
export interface EscolhaDeMidias {
  fotos: string[];
  video: boolean;
  comFicha: boolean;
}

interface Props {
  veiculo: Veiculo;
  /** O vídeo já vem marcado quando o atendente ligou "com vídeo" na lista. */
  videoMarcadoDeInicio: boolean;
  enviando: boolean;
  onFechar: () => void;
  onEnviar: (escolha: EscolhaDeMidias) => void;
}

/**
 * Janela para escolher QUAIS fotos e se o vídeo vão para o cliente.
 *
 * Não envia nada por conta própria: devolve a escolha para quem a abriu, que
 * segue o caminho de sempre (`preparar-envio` → `useSendMessage`), com janela de
 * 24 h, opt-out e limites do Inbox. Começa com todas as fotos marcadas; mandar
 * uma só é desmarcar as outras (ou "Limpar" e marcar a que quer).
 */
export function SeletorDeMidiasDoVeiculo({
  veiculo,
  videoMarcadoDeInicio,
  enviando,
  onFechar,
  onEnviar,
}: Props) {
  const t = useT();
  const midias = useQuery({
    queryKey: ["veiculos", "midias", veiculo.id],
    queryFn: async () =>
      (await apiClient.get<{ data: Midias }>(`/api/v1/veiculos/${veiculo.id}/midias`)).data,
    // Os links assinados duram 1 h; refazer a cada abertura evita mostrar um vencido.
    staleTime: 0,
    gcTime: 0,
  });

  // `null` = ninguém mexeu ainda: vale "todas as fotos". Evita um efeito só para pré-marcar.
  const [fotosMarcadas, definirFotosMarcadas] = useState<Set<string> | null>(null);
  const [videoMarcado, definirVideoMarcado] = useState<boolean | null>(null);
  const [comFicha, definirComFicha] = useState(false);

  const fotos = midias.data?.fotos ?? [];
  const video = midias.data?.video ?? null;
  const marcadas = fotosMarcadas ?? new Set(fotos.map((f) => f.caminho));
  const comVideo = !!video && (videoMarcado ?? videoMarcadoDeInicio);
  const total = fotos.length + (video ? 1 : 0);
  const escolhidos = marcadas.size + (comVideo ? 1 : 0);
  const nada = escolhidos === 0 && !comFicha;

  function alternarFoto(caminho: string) {
    const proximas = new Set(marcadas);
    if (proximas.has(caminho)) proximas.delete(caminho);
    else proximas.add(caminho);
    definirFotosMarcadas(proximas);
  }
  function marcarTudo() {
    definirFotosMarcadas(new Set(fotos.map((f) => f.caminho)));
    if (video) definirVideoMarcado(true);
  }
  function limpar() {
    definirFotosMarcadas(new Set());
    definirVideoMarcado(false);
  }
  function confirmar() {
    // Na ordem da tela, não na ordem em que foram clicadas.
    onEnviar({
      fotos: fotos.filter((f) => marcadas.has(f.caminho)).map((f) => f.caminho),
      video: comVideo,
      comFicha,
    });
  }

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && !enviando && onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" data-testid="seletor-de-midias">
        <DialogHeader>
          <DialogTitle>{t("Escolher fotos e vídeo")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{tituloDoVeiculo(veiculo)}</p>

        {midias.isPending ? (
          <div
            className="grid grid-cols-3 gap-2 sm:grid-cols-4"
            role="status"
            aria-label={t("Carregando…")}
          >
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="aspect-square animate-pulse rounded-md bg-muted" />
            ))}
          </div>
        ) : midias.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t("Não foi possível carregar as fotos e o vídeo.")}{" "}
            <button type="button" className="underline" onClick={() => void midias.refetch()}>
              {t("Tentar novamente")}
            </button>
          </p>
        ) : total === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("Este veículo ainda não tem fotos nem vídeo cadastrados.")}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span aria-live="polite" data-testid="contagem-de-midias">
                {escolhidos} {t("de")} {total} {t("selecionados")}
              </span>
              <span className="flex gap-1">
                <Button type="button" size="sm" variant="ghost" onClick={marcarTudo}>
                  {t("Marcar todos")}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={limpar}>
                  {t("Limpar")}
                </Button>
              </span>
            </div>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {video ? (
                <li>
                  <Quadro
                    marcado={comVideo}
                    rotulo={t("Vídeo")}
                    onAlternar={() => definirVideoMarcado(!comVideo)}
                  >
                    <video
                      src={video.url}
                      muted
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white">
                      <Play size={28} weight="fill" aria-hidden />
                    </span>
                    <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {t("Vídeo")}
                    </span>
                  </Quadro>
                </li>
              ) : null}
              {fotos.map((f, i) => (
                <li key={f.caminho}>
                  <Quadro
                    marcado={marcadas.has(f.caminho)}
                    rotulo={`${t("Foto")} ${i + 1}`}
                    onAlternar={() => alternarFoto(f.caminho)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    {i === 0 ? (
                      <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {t("Capa")}
                      </span>
                    ) : null}
                  </Quadro>
                </li>
              ))}
            </ul>
          </>
        )}

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={comFicha}
            onChange={(e) => definirComFicha(e.target.checked)}
          />
          {t("Enviar também a ficha (texto), depois das fotos")}
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" disabled={enviando} onClick={onFechar}>
            {t("Voltar")}
          </Button>
          <Button size="sm" disabled={enviando || nada || midias.isPending} onClick={confirmar}>
            {enviando ? t("Preparando…") : comFicha ? t("Conferir e enviar") : `${t("Enviar")} (${escolhidos})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Um quadradinho marcável: o clique em qualquer parte dele marca ou desmarca. */
function Quadro({
  marcado,
  rotulo,
  onAlternar,
  children,
}: {
  marcado: boolean;
  rotulo: string;
  onAlternar: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={marcado}
      aria-label={rotulo}
      onClick={onAlternar}
      className={`relative block aspect-square w-full overflow-hidden rounded-md border-2 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
        marcado ? "border-primary" : "border-transparent opacity-50"
      }`}
    >
      {children}
      <span
        className={`absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full border text-[11px] ${
          marcado
            ? "border-primary bg-primary text-primary-foreground"
            : "border-white/80 bg-black/40 text-transparent"
        }`}
        aria-hidden
      >
        <Check size={12} weight="bold" />
      </span>
    </button>
  );
}
