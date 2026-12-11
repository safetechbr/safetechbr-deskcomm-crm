---
impacto: nada_mudou
secao: adicionado
titulo: Base da origem do cliente — cada contato novo passa a guardar de qual anúncio, campanha ou frase veio
---

Primeira parte da origem do cliente. Cada contato novo do WhatsApp passa a receber automaticamente uma origem: o anúncio "Clique para o WhatsApp" do Facebook/Instagram (pelo id do anúncio, com o título como nome provisório), o anúncio do Google, a campanha vinda do site ou uma frase cadastrada pela loja na primeira mensagem. A origem é gravada uma vez só e não muda quando a pessoa volta por outro anúncio. Contatos que já tinham anúncio gravado recebem a origem na atualização. Ainda não há tela: o filtro "Origem" na Central e a tela para renomear origens chegam nas próximas versões. A atualização do banco vem no próprio `baseline.sql`; nada a fazer na VPS.
