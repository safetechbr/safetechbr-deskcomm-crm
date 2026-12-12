/**
 * Gravação do navegador → WAV mono de 16 kHz.
 *
 * Por que WAV: o Chrome grava WebM e o Safari grava M4A, e a rota de mídia das
 * respostas rápidas recusa os dois (415) — ela só aceita OGG, MP3, AAC, AMR e
 * WAV, decididos pelos BYTES. WAV é o único que dá para produzir no próprio
 * navegador sem biblioteca, e o canal (WAHA com `convert: true`) o converte
 * para nota de voz. 16 kHz mono é o suficiente para voz: ~32 KB/s, ou seja,
 * o teto de 16 MB cobre mais de 8 minutos.
 */

export const TAXA_DA_GRAVACAO = 16_000;

/** PCM 16 bits, mono, com cabeçalho RIFF/WAVE de 44 bytes. */
export function codificarWav(amostras: Float32Array, taxa: number = TAXA_DA_GRAVACAO): ArrayBuffer {
  const bytesDeDados = amostras.length * 2;
  const buffer = new ArrayBuffer(44 + bytesDeDados);
  const v = new DataView(buffer);
  const texto = (deslocamento: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) v.setUint8(deslocamento + i, s.charCodeAt(i));
  };
  texto(0, "RIFF");
  v.setUint32(4, 36 + bytesDeDados, true);
  texto(8, "WAVE");
  texto(12, "fmt ");
  v.setUint32(16, 16, true); // tamanho do bloco fmt
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, taxa, true);
  v.setUint32(28, taxa * 2, true); // bytes por segundo
  v.setUint16(32, 2, true); // bytes por amostra
  v.setUint16(34, 16, true); // bits por amostra
  texto(36, "data");
  v.setUint32(40, bytesDeDados, true);
  for (let i = 0; i < amostras.length; i += 1) {
    const s = Math.max(-1, Math.min(1, amostras[i] ?? 0));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

/** Decodifica o que o MediaRecorder gravou e devolve um File WAV pronto para subir. */
export async function gravacaoParaWav(gravado: Blob): Promise<File> {
  const bruto = await gravado.arrayBuffer();
  const contexto = new AudioContext();
  try {
    const decodificado = await contexto.decodeAudioData(bruto);
    const total = Math.max(1, Math.ceil(decodificado.duration * TAXA_DA_GRAVACAO));
    // OfflineAudioContext mono de 16 kHz faz o downmix e a reamostragem.
    const offline = new OfflineAudioContext(1, total, TAXA_DA_GRAVACAO);
    const fonte = offline.createBufferSource();
    fonte.buffer = decodificado;
    fonte.connect(offline.destination);
    fonte.start();
    const pronto = await offline.startRendering();
    const wav = codificarWav(pronto.getChannelData(0), TAXA_DA_GRAVACAO);
    return new File([wav], `gravacao-${Date.now()}.wav`, { type: "audio/wav" });
  } finally {
    void contexto.close();
  }
}
