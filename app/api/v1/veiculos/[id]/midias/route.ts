/**
 * GET /api/v1/veiculos/:id/midias — as fotos e o vídeo do veículo com link
 * temporário (1 h), para o atendente ESCOLHER o que mandar na conversa.
 *
 * Só leitura: não copia nada e não envia nada. O envio continua sendo o
 * `preparar-envio` + `POST /api/v1/messages`. Só caminhos que pertencem a esta
 * organização e a este veículo são assinados (`arquivoPertenceAoVeiculo`), na
 * ordem da tela — a primeira foto é a capa.
 */
import { randomUUID } from "node:crypto";
import { type NextRequest } from "next/server";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { traduzir } from "@/lib/i18n/dicionario";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  arquivoPertenceAoVeiculo,
  BUCKET_DAS_FOTOS_DE_VEICULO,
  BUCKET_DO_VIDEO_DE_VEICULO,
} from "@/lib/veiculos/regras";

export const dynamic = "force-dynamic";

const UMA_HORA = 3600;

export interface MidiaDoVeiculo {
  caminho: string;
  url: string;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const requestId = randomUUID();
  const authz = await requireRole("agent", { requestId, resource: "veiculos" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const orgId = authz.org.orgId;
  const { id } = await params;

  const supabase = await createClient();
  const { data: v } = await supabase
    .from("veiculos")
    .select("id, fotos, video")
    .eq("organization_id", orgId)
    .eq("id", id)
    .maybeSingle();
  if (!v) return fail("not_found", t("Veículo não encontrado."), 404, { requestId });

  const linha = v as unknown as { fotos: string[] | null; video: string | null };
  const caminhosDasFotos = (linha.fotos ?? []).filter((c) => arquivoPertenceAoVeiculo(c, orgId, id));
  const caminhoDoVideo =
    linha.video && arquivoPertenceAoVeiculo(linha.video, orgId, id, "video") ? linha.video : null;

  const admin = createAdminClient();
  const urlsDasFotos: Record<string, string> = {};
  if (caminhosDasFotos.length > 0) {
    const { data: assinadas } = await admin.storage
      .from(BUCKET_DAS_FOTOS_DE_VEICULO)
      .createSignedUrls(caminhosDasFotos, UMA_HORA);
    for (const a of assinadas ?? []) if (a.path && a.signedUrl) urlsDasFotos[a.path] = a.signedUrl;
  }
  let video: MidiaDoVeiculo | null = null;
  if (caminhoDoVideo) {
    const { data: assinado } = await admin.storage
      .from(BUCKET_DO_VIDEO_DE_VEICULO)
      .createSignedUrl(caminhoDoVideo, UMA_HORA);
    if (assinado?.signedUrl) video = { caminho: caminhoDoVideo, url: assinado.signedUrl };
  }

  // Foto sem link (falha ao assinar) fica fora: melhor não mostrar do que mostrar quebrada.
  const fotos: MidiaDoVeiculo[] = caminhosDasFotos
    .filter((c) => urlsDasFotos[c])
    .map((c) => ({ caminho: c, url: urlsDasFotos[c]! }));

  return ok({ fotos, video }, { requestId });
}
