---
impacto: nada_mudou
secao: corrigido
titulo: Notas fiscais separam homologação e produção
---

O módulo de notas fiscais passa a tratar homologação e produção como ambientes separados. Cada ambiente usa o seu próprio acesso ao provedor fiscal e a sua própria numeração, então as notas de teste não deixam mais buracos na numeração real. A nota de teste só pode ser emitida em homologação. O sistema registra sozinho o aviso de mudança de status no provedor, e o próximo número de nota não pode mais voltar para um número já usado. Cancelar uma nota agora desfaz o vínculo dela com o veículo, e o pacote mensal do contador traz só as notas de produção, com a margem calculada sobre o custo da nota de entrada. Lojas que já enviaram o certificado devem reenviá-lo uma vez para ativar o acesso de homologação separado.
