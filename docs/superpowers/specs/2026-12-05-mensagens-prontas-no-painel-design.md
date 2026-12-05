# Mensagens prontas no painel da conversa — design

Data: 2026-12-05 · Branch: `claude/mensagens-prontas` (a partir de `loja-de-carros`)

## Intenção

O operador da Inbox quer, no painel lateral da conversa (logo abaixo do cartão
"Atendimento"), escolher uma mensagem pronta de texto, foto, vídeo ou áudio e
mandá-la na conversa aberta. O áudio precisa parecer gravado na hora: chegar no
WhatsApp do cliente como mensagem de voz e, antes, mostrar "gravando áudio…" por
um tempo proporcional à duração.

## O que já existe (e muda o tamanho do trabalho)

- **Respostas rápidas** (`message_templates`, tela `/app/templates`) já são
  pessoais ou da equipe (equipe só manager+, RLS em `message_templates_write`),
  com ordem própria (0729) e marcação "Mostrar na barra do Inbox" (0742).
- **Mídia na resposta rápida**: coluna `midias jsonb` (0643, até 5 itens), bytes
  no bucket `whatsapp-media` em `<org>/templates/<id>/<uuid>.<ext>`, gravados por
  `POST /api/v1/message-templates/:id/midias`, que fareja o tipo pelos bytes
  (`lib/templates/midias.ts`). Hoje aceita **PNG/JPEG (5 MB)** e **áudio
  ogg/mp3/aac/amr/wav (16 MB)**.
- **Barra de recursos** no Composer: clicar numa resposta chama `applyTemplate`,
  que **só prepara** — texto no campo, mídia na fila de anexos — e o operador
  aperta Enviar (decisão de produto da #2833).
- **Áudio sai como voz**: o envio de `audio` pelo WAHA usa `sendVoice` com
  `convert: true` (`lib/waha/media-send.ts`).
- **Presença**: `WahaClient.setPresence(session, chatId, "typing"|"recording"|"paused")`
  e `lib/messaging/presenca.ts` (`sinalizarDigitando`, resolução de destino igual
  à do envio). Doc atual do WAHA (Context7, `/devlikeapro/waha-docs`):
  `POST /api/{session}/presence` com `recording` é suportado em NOWEB e GOWS;
  `sendVoice` exige OGG/Opus ou `convert: true`. O repo registra que no NOWEB a
  presença pode ser aceita sem efeito visível.

## Decisões do usuário

1. Mensagens prontas **são** as Respostas rápidas — mesma lista, mesmas regras
   de quem cria/edita (pessoal: agent+; equipe: manager+).
2. Claude faz tudo, base e tela (exceção acordada à divisão de
   `docs/colaboracao-codex-claude.md` para esta tarefa).
3. O "gravando…" é feito pelo **servidor**, segurando o envio (abordagem A).
4. Clicar no painel **só prepara** a caixa de digitar, como a barra; quem envia é
   o botão Enviar.

## Abordagens consideradas (para o "gravando")

- **A — servidor segura o envio (escolhida).** No caminho de envio já existente,
  antes de chamar o canal: liga `recording`, renova a cada ~10s, espera a
  duração (teto 30s), envia, manda `paused`. Menor peça nova; se o processo
  reiniciar no meio, a mensagem fica como falha/queued e o operador reenvia.
- **B — fila com worker.** Sobrevive a reinício, mas exige worker, reagendamento
  e estados novos para um caso raro.
- **C — espera no navegador.** Descartada: fechar a aba deixa o áudio pela metade.

## Escopo

### 1. Vídeo como tipo aceito em `midias`
- `lib/templates/midias.ts`: farejar MP4 (`ftyp` no byte 4) como `video/mp4`,
  extensão `mp4`, teto **16 MB**. Vídeo não é áudio: `ehMidiaDeAudio` continua
  falso para ele; `mimeDaMidia` passa a conhecer `mp4`.
- Nenhuma migration: `midias` é jsonb e o CHECK só limita a contagem. O RLS e o
  teste de isolamento de `message_templates` já existem e não mudam.
- Formulário `/app/templates`: o tipo "Vídeo" ganha campo de arquivo
  (`accept="video/mp4"`); "Foto" já existe como imagem anexada.
- Composer: vídeo de template entra na fila de anexos e leva legenda (já é o
  comportamento de `anexoLevaLegenda` para vídeo — conferir).

### 2. Lista no painel lateral
- Novo bloco `RespostasProntasDoPainel` em `components/inbox/`, renderizado em
  `CRMSidePanel.tsx` logo após o cartão da carteira/"Atendimento" e antes de
  "Ações da conversa", recolhível como os vizinhos (`useBlocoRecolhivel`).
- Lista as respostas que o usuário vê (mesma query do Composer / slash-menu), com
  ícone por tipo (texto, foto, vídeo, áudio) e busca simples por título quando
  houver mais de ~8.
- Clique → dispara um evento de janela (`inbox:aplicar-resposta`, com o id) que
  o Composer escuta e entrega ao **mesmo** `applyTemplate`. Um caminho só, como a
  barra (sem segundo plano de envio).
- Link "Gerenciar" para `/app/templates`.

### 3. "Gravando…" antes de áudio vindo de resposta pronta
- O Composer marca o anexo de áudio que veio de `applyTemplate` e, ao enviar,
  manda no corpo do `POST` de mensagem um campo opcional
  `simular_gravacao_ms` (inteiro), com a duração medida no navegador
  (`loadedmetadata` do arquivo).
- Servidor (`app/api/v1/messages/_handler.ts`): Zod aceita 0..600000 e o handler
  **limita a 30 000 ms**; só vale para `type = "audio"`. Antes de `adapter.send`,
  chama um novo `sinalizarGravando` (irmão de `sinalizarDigitando` em
  `lib/messaging/presenca.ts`, mesma resolução de destino, presença
  `recording`), renovando a cada 10s até completar o tempo; depois envia e manda
  `paused`. Falha de presença é engolida e logada (o envio nunca depende dela).
- Canal sem presença (Meta Cloud etc.): sem chamada e sem espera.
- `shortcut:` a duração vem do cliente; o teto de 30s limita o abuso a atrasar a
  própria mensagem. Medir no servidor (ffprobe) se surgir necessidade.
- Áudio gravado ao vivo no Composer não leva o campo: já é gravado de verdade.

## Não-objetivos

- Envio por clique direto (contraria #2833).
- Biblioteca separada, pastas, ou compartilhamento entre organizações.
- "digitando…" para texto pronto (não pedido).
- Vídeo em formatos além de MP4.

## Anti-objetivos

- Áudio chegar como arquivo (documento/áudio comum) e não como voz.
- O "gravando" atrasar o envio além de ~30s ou travar o envio quando a presença
  falha.
- Abrir caminho de Storage novo sem conferência de dono do arquivo.

## Pronto quando

- Unit: farejador de MP4 e teto; `simular_gravacao_ms` (teto, só áudio, presença
  renovada, falha de presença não bloqueia); evento painel → Composer.
- Teste de isolamento de `message_templates` segue verde.
- Fragmento em `.changes/`; typecheck, lint e testes verdes
  (`NODE_OPTIONS=--max-old-space-size=8192`).
- Prova pela tela com Playwright (painel lista, clique prepara anexo, vídeo
  cadastrado) com evidência em `evidence/`.
- Não verificável localmente: o "gravando" aparecendo num WhatsApp real — fica
  registrado como verificação manual na VPS (GOWS).

## Deixado ao implementador

- Texto e ícones exatos do bloco; ordem igual à da lista (`ordem`).
- Nome final do evento e do componente.
