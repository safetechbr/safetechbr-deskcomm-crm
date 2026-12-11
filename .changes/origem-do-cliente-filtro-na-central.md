---
impacto: capacidade_nova
secao: adicionado
titulo: Central de conversas — filtro "Origem" e selo de origem em cada conversa
---

Na Central de conversas (`/app/inbox`), a barra de filtros ganhou o seletor "Filtrar por origem": dá para ver só as conversas de um anúncio, campanha ou link, ou só as que nenhuma origem reconheceu ("Sem origem identificada"). Os números das abas respeitam o filtro. Cada conversa cuja origem foi identificada mostra um selo pequeno com a bolinha colorida e o nome da origem, ao lado das etiquetas. O seletor só aparece depois que existe ao menos uma origem cadastrada. A atualização do banco vem no próprio `baseline.sql`; nada a fazer na VPS.
