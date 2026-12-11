/**
 * Do clique no anúncio (formato GOWS, o engine da produção) até a ORIGEM do contato.
 *
 * A fixture usa os NOMES DE CAMPO do proto do WhatsApp como o GOWS os serializa
 * (`sourceID`, `sourceURL`, `thumbnailURL`, `ctwaClid`, `sourceType`), com dados
 * inventados. Ela NÃO substitui a prova com um anúncio real na produção — essa
 * ficou para a primeira campanha (ver `docs/plans/etiquetador-origem-anuncio.md`,
 * Etapa 0). O que este teste fecha é o encadeamento dentro do código: tradução
 * GOWS → extrator → formato gravado no contato → resolvedor de origem.
 */
import { describe, expect, it } from "vitest";

import { dataGowsComoNoweb } from "@/lib/waha/gows";
import { extrairAtribuicaoWaha } from "@/lib/waha/atribuicao-de-anuncio";
import { resolverOrigem } from "@/lib/origem/resolver";

function cliqueGows(externalAdReply: Record<string, unknown>) {
  return {
    Info: {
      ID: "3A0000000000000000AB",
      Type: "text",
      Chat: "111111111111111@lid",
      Sender: "111111111111111@lid",
      SenderAlt: "5511999990000@s.whatsapp.net",
      IsFromMe: false,
      IsGroup: false,
      PushName: "Cliente Teste",
    },
    Message: {
      extendedTextMessage: {
        text: "Olá! Tenho interesse e queria mais informações, por favor.",
        contextInfo: { externalAdReply },
      },
    },
  };
}

/** O que `estamparAtribuicaoDoContato` grava em `contacts.source_metadata`. */
function comoGravadoNoContato(a: NonNullable<ReturnType<typeof extrairAtribuicaoWaha>>) {
  return {
    ad_platform: a.plataforma,
    ad_source_id: a.sourceId,
    ad_id: a.adId,
    ad_title: a.titulo,
    ad_body: a.corpo,
    ad_source_url: a.sourceUrl,
  };
}

describe("anúncio clique-para-WhatsApp no GOWS vira origem do contato", () => {
  it("lê id do anúncio, título e clique do formato GOWS", () => {
    const noweb = dataGowsComoNoweb(
      cliqueGows({
        title: "Corolla XEi 2020 — Feirão",
        body: "Entrada facilitada",
        sourceType: "ad",
        sourceID: "120210000000000001",
        sourceURL: "https://fb.me/abc",
        thumbnailURL: "https://scontent.example/thumb.jpg",
        ctwaClid: "ARAkLkA-clique",
      }),
    ) as { message?: unknown };

    const atribuicao = extrairAtribuicaoWaha(noweb.message);
    expect(atribuicao).not.toBeNull();
    expect(atribuicao?.adId).toBe("120210000000000001");
    expect(atribuicao?.sourceId).toBe("ARAkLkA-clique");
    expect(atribuicao?.titulo).toBe("Corolla XEi 2020 — Feirão");
    expect(atribuicao?.sourceUrl).toBe("https://fb.me/abc");

    const decisao = resolverOrigem({
      sourceMetadata: comoGravadoNoContato(atribuicao!),
      textoDaPrimeiraMensagem: null,
      origensPorFrase: [],
    });
    expect(decisao).toEqual({
      via: "chave",
      tipo: "anuncio_meta",
      chave: "120210000000000001",
      nomeSugerido: "Corolla XEi 2020 — Feirão",
    });
  });

  it("post orgânico compartilhado não vira anúncio", () => {
    const noweb = dataGowsComoNoweb(
      cliqueGows({ title: "Post da loja", sourceType: "post", sourceID: "999" }),
    ) as { message?: unknown };
    expect(extrairAtribuicaoWaha(noweb.message)).toBeNull();
  });
});
