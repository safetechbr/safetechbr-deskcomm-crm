# Inbox — mover a etapa do funil sem sair da resposta

**Estado:** desenho aprovado pelo dono em 11/12/2026 ("Desenho aprovado"). Destino: **núcleo** — o Inbox é central e a operação comum continua inteira sem extensão nenhuma.

## Problema

Quem atende no Inbox (`/app/inbox`, "Central de conversas") perde tempo nas tarefas *depois* de responder. A mais lenta é mover o lead de etapa.

> **Correção de 11/12/2026 (achada na implementação).** A primeira versão desta spec dizia que o seletor de etapa já existia no painel lateral. Isso valia só para branches antigas: em 25/11/2026 o commit `e703fe04b` ("remove seções extras do painel do contato") tirou do painel os "Leads recentes (etapa/funil)", e `EtapaDoNegocio`/`InboxLeadEditor` ficaram em `CRMSidePanel.tsx` como código que nada renderiza. **Na `main`, hoje o Inbox não tem nenhum jeito de mudar a etapa do lead** — quem atende precisa sair para o quadro do funil, achar o card e arrastá-lo. O dono confirmou em 11/12/2026 que a feature segue, agora como o único caminho. Consequência: não há seletor do painel para manter em sincronia, então a ponte de recarga prevista no plano foi descartada.

## Decisão

Duas portas para a **mesma ação**, sem rota nova, sem migration, sem mudança de schema:

1. **Hooks compartilhados** — `useNegocioDaConversa` (lê `crm-summary` por react-query e aplica a regra "exatamente um negócio aberto", em `lib/inbox/negocio-da-conversa.ts`), `useMoverEtapaDoNegocio` (`useBulkAction` → `/api/v1/leads/bulk`, que já grava atividade, evento e auditoria) e `useEscolherEtapa` (o gesto de escolher, com o desvio da etapa de perda para o diálogo de motivo).
2. **Chip de etapa no compositor (A)** — mostra a etapa atual do negócio, **na linha das abas Responder / Nota interna, à direita (ajustado em 12/12/2026; antes era uma linha própria acima da caixa)** (e não ao lado do botão de enviar, para não estourar a largura a 390px); clicar abre a lista; escolher **move na hora** e mostra o toast "Etapa atualizada". Mover não depende de enviar a mensagem.
3. **Atalho `m` (B)** — abre uma paleta pesquisável de etapas (digitar "neg" + Enter; `Dialog` com busca, porque o projeto não tem `cmdk`). Entra em `InboxKeyboardShortcuts` e na ajuda `?`. `j`, `k`, `r`, `a`, `e` ficam iguais.

**Regra do negócio (decisão do dono, 11/12/2026):** só com **exatamente um negócio aberto** no contato. Com dois ou mais, o chip some e a paleta avisa "mova pelo funil" — escolher entre dois negócios do mesmo contato é adivinhação, a mesma régua que o servidor já usa ao transferir a conversa (`lib/inbox/negocio-aberto-do-contato.ts`).

## Casos de borda

- **Etapa de perda** (`is_lost`): não move direto; abre o `LoseLeadDialog` pedindo o motivo, igual ao Kanban.
- **Sem negócio aberto, vários negócios abertos, ou funil sem etapas ativas:** o chip não aparece; o atalho `m` abre nada e diz o motivo num aviso.
- **RBAC:** piso `agent`, o mesmo da rota `/api/v1/leads/bulk`; `viewer` não vê o chip e a paleta não abre. Modo suporte somente leitura: o atalho não existe.
- **Falha da API:** o hook já mostra o erro; a etapa só muda na tela depois da confirmação do servidor.
- **Atalhos com confirmação aberta:** a paleta segue a regra de `InboxKeyboardShortcuts` — não dispara enquanto um diálogo de confirmação está aberto.

## Fora de escopo

- **IA sugerir a etapa** ("mover para Negociando?"): fica para uma segunda fase, porque pede decisão de governança e se encaixa no flywheel do roadmap.
- Mover para **outro funil** (já existe em `MoveToOtherPipelineDialog`).
- Qualquer mudança de schema, rota ou migration.

## Prova (Definition of Done)

- Testes unitários do hook e do chip; teste do atalho ao lado de `InboxKeyboardShortcuts.test.tsx`.
- Spec Playwright que move a etapa pelo chip e pelo atalho, em ambiente fresco estilo VPS (`baseline.sql` + `bootstrap-owner`), com evidência em `evidence/<entrega>/`. Curl não conta como prova de UX.
- Fragmento em `.changes/` com efeito `capacidade_nova` (`pnpm release:conferir`).
- Living System Checklist respondido: a feature não é ilha — consome a ação que já emite atividade, evento e auditoria; aparece na tela; não cria tela nova (sem porta a declarar em `lib/navigation/catalogo.ts`).

## Divisão Claude / Codex

`docs/colaboracao-codex-claude.md`: Claude cuida de estrutura (`hooks`, `lib`), Codex cuida do visual (`components`). Esta feature cruza as duas áreas, então é feita **em sequência**: (1) hook e contrato; (2) chip e paleta; (3) prova pela tela.
