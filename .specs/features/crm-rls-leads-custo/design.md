# Design: custo da RLS de `crm_leads`

**Spec:** [spec.md](spec.md)

## O que se sabe (medido, ver V2 de `crm-visoes-salvas`)

- Plano de toda ordem nova: lê as linhas pelo índice de posição, avalia a RLS em cada uma e só depois ordena. O ordenamento custa microssegundos.
- `crm_leads_select` = `fn_can_view_lead(organization_id, owner_user_id)`. A função, por linha: `fn_is_platform_admin()`, `fn_user_role_in_org(org)` (duas vezes no caminho de agente), e `organizations.settings` quando precisa.
- A regra, em palavras: administrador de plataforma vê tudo. Sem vínculo com a org, nada. viewer/manager/admin veem tudo da org. Os demais veem o que é seu; o resto depende de `visibility_mode`: `all` vê tudo, `own_and_unassigned` (padrão) vê também os sem dono, qualquer outro valor só vê o seu.

## Por que é lento e o que é barato de resolver

O resultado de papel, administrador e modo **não dependem da linha**: dependem só da organização da linha, e uma pessoa tem poucas organizações. Só o dono (`owner_user_id`) varia por linha. O Postgres só calcula uma vez o que está dentro de uma subconsulta escalar sem referência à linha (um InitPlan). Hoje a função recebe a coluna da linha, então nada é reaproveitado.

## R1 — medida "antes" (2026-12-03)

Script: `pacote-producao/scripts/medir-lista-rls.sh`. Cria 3.901 negócios dentro de uma transação (gatilhos desligados), mede como `authenticated` com `explain (analyze)` e termina em `rollback`: nada fica no banco (o script confere 0 negócios no fim e recusa rodar se a organização já tiver algum). Gerente e agente são lidos de `user_organizations`. Supabase local, uma máquina, três rodadas seguidas.

| Consulta (3.901 negócios) | Gerente | Agente |
| --- | --- | --- |
| Ordem do quadro, página 1 | 4.296 a 5.212 ms | 4.685 a 4.847 ms |
| Ordem do quadro, última página | 4.301 a 4.731 ms | 4.254 a 4.644 ms |
| Ordem por valor, página 1 | 4.472 a 4.533 ms | 4.328 a 4.349 ms |
| Busca de texto (poucos acertos) | 4.283 a 4.352 ms | 4.293 a 4.549 ms |
| Dono + aberto + 30 dias parado | 690 a 695 ms | 713 a 789 ms |

A primeira rodada (esquentando o banco) deu 5,7 a 10,4 s e foi descartada.

**O que a medida mostra, e o que muda no plano:**

1. **Confirma a causa:** o plano é `Seq Scan` com `Filter: ... fn_can_view_lead(organization_id, owner_user_id)` sobre todas as linhas, depois `top-N heapsort`. Cerca de 1,1 ms por linha, mais que os 0,75 ms da V2.
2. **Não é igual à V2:** lá, a ordem do quadro na página 1 levou ~180 ms (índice de posição, parando cedo). Aqui o planejador escolhe varredura sequencial, porque os dados acabaram de ser criados na mesma transação. Os números absolutos **não substituem** os da V2; servem para comparar **antes e depois** com o mesmo script. A meta de 500 ms vale para o conjunto de consultas medido aqui.
3. **O agente não é mais lento que o gerente**, apesar de a regra dele consultar mais. O custo dominante é o das chamadas, não o ramo.
4. **O "dono + aberto + 30 dias" ficou em ~0,7 s** porque o filtro por dono (índice) reduz as linhas antes da RLS; é o único caso em que o filtro ajuda.
5. **Achado para a R2/R3:** `fn_user_role_in_org` também consulta `fn_support_context()` (acesso de suporte à organização, que dá papel `admin` ou `viewer` a quem não é membro). A matriz de equivalência da R2 precisa incluir **acesso de suporte** ativo, senão a nova leitura pode negar a quem hoje enxerga, ou o contrário.

## R4 — medida "depois" (2026-12-03, migration 9702)

Mesmo script, mesma carga de 3.901 negócios, três rodadas seguidas.

| Consulta | Gerente antes | Gerente depois | Agente antes | Agente depois |
| --- | --- | --- | --- | --- |
| Ordem do quadro, página 1 | 4.296 a 5.212 ms | 3,3 a 4,4 ms | 4.685 a 4.847 ms | 2,5 a 3,8 ms |
| Ordem do quadro, última página | 4.301 a 4.731 ms | 2,6 a 3,4 ms | 4.254 a 4.644 ms | 2,6 a 5,4 ms |
| Ordem por valor, página 1 | 4.472 a 4.533 ms | 2,1 a 2,7 ms | 4.328 a 4.349 ms | 2,2 a 3,4 ms |
| Busca de texto | 4.283 a 4.352 ms | 4,6 a 5,4 ms | 4.293 a 4.549 ms | 3,1 a 4,6 ms |
| Dono + aberto + 30 dias | 690 a 695 ms | 1,9 a 3,6 ms | 713 a 789 ms | 1,4 a 2,6 ms |

Cerca de 1.000 vezes mais rápido; a meta era 500 ms. O agente, pior caso da regra, não ficou atrás do gerente. O ganho aparece em todas as consultas porque o custo estava na política, não no filtro.

**Provas:** matriz da R2 (41 testes) verde com a política nova; suíte completa de invariantes `test:db` (cópia temporária, sem o passo de rede): 528 de 529 arquivos e 4.220 testes verdes. A única falha é a que já existia, `eco-do-proprio-envio-nao-cria-segunda-mensagem` (falta `neq` em `tests/pg-como-supabase.ts`, assunto do Zernio, sem relação com `crm_leads`). E2E da Lista com visões salvas: 2 de 2 verdes, no banco com a política nova.

**Limite honesto:** as medidas são num banco local, com a carga criada dentro da transação. Num banco real, com planos de índice e cache diferentes, os números vão variar, mas a ordem de grandeza (milissegundos, não segundos) vem de a política não chamar mais função por linha.

## Opções

| | Opção | Efeito | Risco |
| --- | --- | --- | --- |
| **A (recomendada)** | Reescrever **só** a política `SELECT` em forma de conjunto: `organization_id in (select orgs_em_que_vejo_tudo())` **ou** `owner_user_id = (select auth.uid())` **ou** (`owner_user_id is null` e `organization_id in (select orgs_que_mostram_sem_dono())`) **ou** administrador de plataforma, tudo em subconsultas que o Postgres resolve uma vez. A função antiga continua para o resto. | Custo por linha cai para comparações; segurança da regra idêntica por construção, provada pela matriz. | Duas formas da mesma regra convivendo. Mitigação: a matriz roda as duas lado a lado e falha se divergirem. |
| B | Marcar `fn_can_view_lead` como `LEAKPROOF` | O Postgres a avaliaria depois dos filtros, e o filtro passaria a ajudar. | **Rejeitada.** `LEAKPROOF` exige superusuário, e a função consulta tabelas e pode vazar por erro. É afirmar uma garantia que a função não dá. |
| C | A rota da Lista lê com a chave de serviço, depois de conferir papel no código | Sem custo de RLS. | **Rejeitada.** Tira a defesa do banco justamente na tela com mais dados; um erro no código vira vazamento entre organizações. |
| D | Coluna ou visão materializada de "quem vê o quê" | Rápida. | Dado derivado de segurança que precisa ficar em dia com papel e modo: mais peças que quebram em silêncio. Desproporcional ao ganho de A. |

## Desenho da opção A

Duas funções auxiliares **de conjunto**, `STABLE`, `SECURITY DEFINER`, `set search_path = public`, `revoke` de `public` e `anon`, `grant` a `authenticated` e `service_role` (mesma doutrina da 9701):

- `fn_orgs_onde_vejo_todos_os_negocios()`: orgs em que o usuário é viewer, manager ou admin.
- `fn_orgs_onde_vejo_os_sem_dono()`: orgs em que ele é membro com qualquer outro papel e o modo é ausente ou `own_and_unassigned`; mais as com modo `all` para qualquer membro.

A política vira (esboço, a forma final sai do plano de execução medido):

```sql
using (
  (select public.fn_is_platform_admin())
  or organization_id in (select public.fn_orgs_onde_vejo_todos_os_negocios())
  or owner_user_id = (select auth.uid())  -- só vale se for membro: ver nota
  or (owner_user_id is null
      and organization_id in (select public.fn_orgs_onde_vejo_os_sem_dono()))
)
```

**Nota de segurança (a armadilha):** na regra atual, `p_owner_user_id = auth.uid()` só vale **depois** de confirmar que a pessoa é membro da org (`fn_user_role_in_org is null` → falso vem antes). Quem saiu da organização e ainda é dono de um negócio **não** pode continuar vendo-o. O ramo `owner_user_id = auth.uid()` precisa de `and organization_id in (select fn_user_org_ids())`. A matriz tem um caso exato para isto (dono, sem vínculo com a org).

Se o plano medido mostrar que ainda há custo por linha, o próximo passo é mover o ramo do dono para dentro das subconsultas; o contrato (a matriz) não muda.

## Verificação

1. **Matriz de equivalência** (`tests/invariants/crm-leads-rls-equivalencia.test.ts`): cria usuários e organizações de teste para cada papel e modo, insere negócios de cada tipo de dono, e compara, linha a linha, `fn_can_view_lead(...)` com o que o PostgREST de fato devolve ao papel. Escrita **antes** da migration e verde contra a política atual.
2. **Medida repetível** (`scripts/medir-lista-rls.sh` ou SQL equivalente): mesma carga de 3.901 negócios criada e apagada, papel `authenticated` com `request.jwt.claims`, `explain (analyze, buffers)`, para manager e para agente.
3. **Isolamento**: `rls-isolation.test.ts` e a varredura de completude, sem tocar nos casos.

## Decisões para o responsável

- **DR1 — Qual opção.** Recomendação: **A**.
- **DR2 — Escopo.** Recomendação: só `SELECT`. `INSERT`/`UPDATE`/`DELETE` ficam, porque escrever é um negócio por vez e mexer neles amplia o risco sem ganho medido.
- **DR3 — Quando.** A migration pega o número 9702 deste pacote; conferir colisão contra o repositório público antes de qualquer PR (precisa baixá-lo, com a sua autorização).
