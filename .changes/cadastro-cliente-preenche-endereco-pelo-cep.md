---
impacto: capacidade_nova
secao: adicionado
titulo: Endereço do cliente preenchido pelo CEP no cadastro do PDV
---

No cadastro de cliente do PDV, ao digitar o CEP o sistema busca e preenche rua, bairro, cidade e UF, e leva o cursor para o número. O CEP ganha o hífen sozinho. O que a pessoa já digitou nunca é sobrescrito, e se a consulta falhar ou o CEP não existir o formulário avisa e segue editável à mão. A consulta é feita pelo servidor (ViaCEP, com BrasilAPI de reserva); nada muda para quem não usa o campo.
