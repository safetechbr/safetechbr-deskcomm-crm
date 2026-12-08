# CRM Custo da RLS de `crm_leads`

**Slug:** `crm-rls-leads-custo`
**Status:** Entregue em 2026-12-03 (migration 9702). Nasce da DV5 da feature `crm-visoes-salvas` (opção a: o custo da RLS fica numa spec separada). Nada aqui foi implementado.
**Base lida (CONFIRMADO):** `supabase/baseline.sql` (`fn_can_view_lead`, políticas `crm_leads_*`), medida V2 em `crm-visoes-salvas/design.md`.

---

## Problem Statement

Num funil de milhares de negócios, cada filtro ou ordem novos da Lista leva cerca de 3 segundos. A medida (3.901 negócios, Supabase local, papel `authenticated`) mostrou que o custo não é o filtro nem a ordenação: é a política de leitura `crm_leads_select`, que chama `fn_can_view_lead(organization_id, owner_user_id)` **uma vez por linha**. Essa função é `STABLE SECURITY DEFINER`, não é `LEAKPROOF`, e a cada chamada consulta `fn_is_platform_admin()` e `fn_user_role_in_org()` (e, para agente, `organizations.settings`). São cerca de 0,75 ms por linha, mesmo para manager, que vê tudo. Como a função não é `LEAKPROOF`, o Postgres a avalia antes dos filtros do usuário, então filtrar não reduz o custo.

A mesma política vale para o quadro, o inbox, os relatórios e o agente: quem lê `crm_leads` por RLS paga esse custo em proporção ao tamanho da tabela lida.

## Goals

- [ ] Uma página da Lista com filtro ou ordem novos, num funil de ~4 mil negócios, responde em **menos de 500 ms** no mesmo ambiente da medida (hoje ~3 s).
- [ ] **Ninguém passa a ver um negócio que não via antes, e ninguém deixa de ver um que via.** A nova leitura é provada equivalente à atual para todo papel, modo de visibilidade e dono.
- [ ] O isolamento entre organizações continua provado por teste de comportamento com dois tenants.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Mudar quem enxerga o quê (papéis, `visibility_mode`) | Esta spec só muda **como** a regra é calculada, nunca **o que** ela decide. |
| Políticas de `INSERT`, `UPDATE` e `DELETE` de `crm_leads` | Têm o mesmo desenho, mas escrita é um negócio por vez: o custo por linha não aparece. Ficam como estão (ver DR2). |
| Outras tabelas com a mesma forma de política (`crm_contacts`, conversas) | Medir primeiro; cada uma vira decisão própria. |
| Índices novos para filtros | A medida mostra que índice sozinho não ajuda enquanto a RLS roda por linha. Só se reavalia depois desta spec. |
| Paginação por cursor da Lista | Outro assunto; a Lista pagina por deslocamento hoje. |

---

## Requisitos

| ID | Requisito |
| --- | --- |
| RLSL-01 | A leitura de `crm_leads` decide a visibilidade **sem** consultar papel, administrador de plataforma ou configuração da organização uma vez por linha. Esses dados são resolvidos uma vez por consulta. |
| RLSL-02 | Para toda combinação de {administrador de plataforma, acesso de suporte ativo (completo e leitura), sem vínculo com a org, viewer, manager, admin, agent, outro papel} × {`visibility_mode` = `all`, `own_and_unassigned`, ausente, outro valor} × {negócio do próprio usuário, de outra pessoa, sem dono, de outra org}, a nova leitura e `fn_can_view_lead` dão o **mesmo** resultado. Prova por matriz exaustiva contra o banco real. |
| RLSL-03 | O isolamento entre duas organizações segue provado em `rls-isolation.test.ts` sem afrouxar nenhum caso. |
| RLSL-04 | `fn_can_view_lead` continua existindo com a mesma assinatura e o mesmo resultado: outras políticas, funções e o `INSERT`/`UPDATE` dependem dela. |
| RLSL-05 | A mudança é uma migration idempotente, com apêndice em `baseline.sql` antes do bloco `VARREDURA anon`, e reversível por outra migration que recoloca a política antiga. |
| RLSL-06 | A medida antes e depois é um script que se repete (mesma carga, mesmo papel), e os números entram no `design.md`. |

## Critérios de aceitação

- Com a matriz de RLSL-02 verde **antes** de qualquer mudança (provando que o teste mede a regra atual) e verde depois.
- Tempo da página 1 e da última página da Lista, com busca de texto e com ordem por valor, abaixo de 500 ms em 3.901 negócios, papel manager.
- Papel agente (visibilidade restrita) também medido, porque é o caso em que a regra consulta a organização: não pode ficar mais lento que hoje.
- Suíte do quadro, inbox e `pnpm test:db` sem regressão nova.
