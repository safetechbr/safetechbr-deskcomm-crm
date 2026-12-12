---
impacto: capacidade_nova
secao: adicionado
titulo: Vistoria de entrada na compra e na troca do PDV
---

Na ficha do veículo comprado e do veículo recebido na troca há o bloco opcional "Vistoria de entrada", o mesmo do estoque: data de hoje e km já preenchidas, 14 itens "não verificado" e o botão "Marcar tudo como Bom". Ao concluir a negociação, a vistoria vai junto para o veículo no estoque e vira o ponto de partida do laudo da venda. Exige a atualização do banco (migration 9062), que o `update.sh` aplica sozinho.
