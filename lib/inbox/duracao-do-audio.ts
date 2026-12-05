/**
 * A duração (ms) de um arquivo de áudio, lida pelo próprio navegador.
 *
 * Usada só para o "gravando áudio…" da resposta pronta: o servidor aplica teto,
 * então um valor errado no máximo atrasa a própria mensagem. `null` quando o
 * navegador não consegue ler (formato que ele não toca, ou demora > 3s) — e
 * então o áudio sai sem simular gravação.
 * shortcut: a duração vem do cliente; medir no servidor (ffprobe) se precisar.
 */
const PRAZO_MS = 3000;

export function duracaoDoAudioMs(file: File): Promise<number | null> {
  const audio = new Audio();
  // Formato que este navegador não toca nunca dispara `loadedmetadata`:
  // responder já, em vez de segurar o envio pelos 3s do prazo.
  if (audio.canPlayType(file.type) === "") return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const fim = (valor: number | null) => {
      clearTimeout(prazo);
      URL.revokeObjectURL(url);
      resolve(valor);
    };
    const prazo = setTimeout(() => fim(null), PRAZO_MS);
    audio.preload = "metadata";
    audio.onloadedmetadata = () =>
      fim(Number.isFinite(audio.duration) && audio.duration > 0 ? Math.round(audio.duration * 1000) : null);
    audio.onerror = () => fim(null);
    audio.src = url;
  });
}
