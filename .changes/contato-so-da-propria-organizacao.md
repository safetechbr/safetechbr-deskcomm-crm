---
impacto: nada_mudou
secao: corrigido
titulo: Registros só se ligam a contatos da própria organização
---

O banco passou a recusar que um registro de uma organização aponte para o contato
de outra (tarefas, notas, conversas, mensagens, pedidos, demandas, cadências e as
filas internas, 34 tabelas ao todo). Antes ele conferia só que o contato existia.
Não havia leitura de dado alheio por esse caminho, mas a referência ficava errada e
a anonimização de uma organização podia alterar registros de outra. A regra vale
para gravações novas; o que já estava gravado não é tocado. Para conferir se uma
instalação tem registros antigos nessa situação, rode
`scripts/relatorio-contato-cruzado.sh` (só leitura). Nada mais precisa ser feito.
