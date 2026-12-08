/**
 * O painel lateral da conversa entrega uma resposta pronta ao Composer.
 *
 * Os dois são irmãos na tela, sem estado em comum: o painel dispara um evento
 * de janela e o Composer o entrega ao MESMO `applyTemplate` da barra e do `/`.
 * Um caminho só — o painel não envia nada, só prepara (decisão da #2833).
 */
import type { Recurso } from "@/lib/inbox/recursos";

export const EVENTO_APLICAR_RESPOSTA = "inbox:aplicar-resposta";

export interface AplicarRespostaDetalhe {
  recurso: Recurso;
}

export function aplicarRespostaNoComposer(recurso: Recurso): void {
  window.dispatchEvent(
    new CustomEvent<AplicarRespostaDetalhe>(EVENTO_APLICAR_RESPOSTA, { detail: { recurso } }),
  );
}
