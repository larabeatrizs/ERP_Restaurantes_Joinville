# DOM-003 — Catálogos por unidade

Em 30/11/2026, a responsável solicitou que cada unidade tenha seus próprios catálogos. A decisão substitui o compartilhamento registrado no [DOM-002](DOM-002-AJUSTES-12-11.md). Preserve os IDs do [DRS](../requisitos/Requisitos_Software_Restaurantes_Populares_Joinville.md). O modelo global de RF-003 e os contratos de RF-002, RF-004, RF-005 e RF-036 precisam refletir a mudança. RN-012 e RNF-002 continuam sendo a referência para isolamento e autorização.

## Escopo

| Grupo | Contrato operacional |
| --- | --- |
| Unidades de medida e categorias | Cadastro, pesquisa, edição, ciclo de vida e CSV limitados à unidade selecionada. Descrições iguais podem existir em unidades diferentes. |
| Produtos | Cada produto pertence a uma unidade e referencia somente medidas e categorias dela. O fluxo de vincular um produto do catálogo compartilhado deixa de se aplicar. Estoque, recebimentos e histórico continuam referenciando produtos da própria unidade. |
| Fornecedores | Cadastro e pesquisa por unidade. O mesmo documento pode constar em unidades independentes. A unicidade de notas fiscais precisa ser revista com o contrato de recebimentos antes de mudar a regra que hoje opera entre unidades. |
| Pratos e fichas técnicas | Prato, versões e insumos pertencem à mesma unidade. O cardápio só aceita versões da própria unidade e preserva a versão vinculada. |
| Importação e catálogos auxiliares | A consulta e a conclusão de itens importados devem usar a unidade atribuída à origem. Revisar também motivos de perda e demais listas operacionais que possam ser alteradas no configurador. |

O isolamento deve funcionar na tela, nas exportações, nas RPCs e nas restrições do banco. Selecionar uma unidade limita a operação àquele contexto inclusive para usuários vinculados às duas. O banco deve recusar referências cruzadas entre produtos, medidas, categorias, fornecedores, fichas e operações, com unicidade composta quando aplicável.

## Inventário do staging em 30/11/2026

A consulta ao banco encontrou zero medidas, categorias, fornecedores, produtos, pratos e motivos de perda. A prévia contém 60 itens globais e 114 referências de origem, conforme o [inventário de carga](../fundacao/CARGA-002-PREVIA-FONTES.md). Uma recontagem antes da migração deve detectar cadastros criados depois deste inventário.

O plano usa a correspondência já confirmada no CARGA-002, da aba RP1 para Bucarein e da aba RP2 para Adhemar Garcia. Um nome com origem nas duas abas gera dois pendentes independentes no ensaio, cada qual com as referências de sua aba. Origem sem correspondência comprovada fica em revisão administrativa. A reconciliação por aba e a contagem dos pendentes resultantes fazem parte da validação da migração antes da aplicação.

## Critérios para integração

- Na mesma sessão, alternar Bucarein e Adhemar Garcia atualiza listas, buscas, seleção de referências e CSV. Dados de uma unidade não aparecem na outra.
- Criar itens equivalentes nas duas unidades e editar ou inativar em apenas uma. A outra unidade conserva seus próprios valores e estado.
- A API e o banco recusam referências de outra unidade mesmo quando o usuário tem vínculo com ambas. Consultas e alterações continuam sujeitas às permissões do perfil.
- Validar a sequência de migrations em PostgreSQL descartável, incluindo continuidade das referências históricas, antes da publicação. Remover avisos e fluxos de catálogo compartilhado quando o isolamento estiver efetivo no respectivo cadastro.
