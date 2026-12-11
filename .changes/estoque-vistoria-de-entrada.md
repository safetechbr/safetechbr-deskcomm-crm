---
impacto: capacidade_nova
secao: adicionado
titulo: Vistoria de entrada no cadastro do estoque
---

No cadastro do veículo (Estoque) há um bloco opcional "Vistoria de entrada": data de hoje e quilometragem do cadastro já preenchidas, 14 itens que começam como "não verificado" e o botão "Marcar tudo como Bom", para mudar só o que tiver avaria ou desgaste. A vistoria fica guardada no veículo e será o ponto de partida do laudo da venda. Exige a atualização do banco (migration 9062), que o `update.sh` aplica sozinho.
