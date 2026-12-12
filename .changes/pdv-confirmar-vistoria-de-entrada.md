---
impacto: capacidade_nova
secao: adicionado
titulo: Venda: confirmar a vistoria de entrada em um clique
---

No contrato da venda, quando o carro tem vistoria de entrada no cadastro, aparece o botão "Confirmar vistoria, igual à de entrada": ele copia os 14 itens para o laudo da venda (com a data de hoje e a quilometragem do cadastro) e o vendedor corrige só o que mudou. A placa, o chassi, o motor e o Renavam continuam sendo conferidos com o documento, agora em uma única caixinha de declaração, e "o comprador acompanhou" continua sendo respondido a cada venda. Vistoria de entrada com mais de 30 dias avisa e pede revisão. O laudo impresso registra em qual vistoria de entrada se baseou. Exige a migration 9062 (o `update.sh` aplica).
