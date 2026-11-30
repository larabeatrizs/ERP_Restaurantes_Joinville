begin;

set local lock_timeout = '5s';
grant erp_stock_writer to current_user with inherit true;

insert into erp.perfil_permissao(perfil_id, permissao)
select p.id, permissao
from erp.perfil p
cross join unnest(array[
  'CONFIGURACAO_LER','CONFIGURACAO_EDITAR','CONFIGURACAO_HISTORICO',
  'PRODUTO_LER','PRODUTO_GERIR','PRODUTO_CICLO_VIDA','CALENDARIO_EDITAR','ESTOQUE_LER',
  'RECEBIMENTO_GERIR','RECEBIMENTO_APROVAR_DIVERGENCIA',
  'CATEGORIA_EDITAR','CATEGORIA_CICLO_VIDA','MEDIDA_EDITAR','MEDIDA_CICLO_VIDA',
  'FORNECEDOR_EDITAR','FORNECEDOR_CICLO_VIDA','REQUISICAO_REGISTRAR','REQUISICAO_CONFERIR'
]) permissao
where p.codigo = 'ADMIN'
on conflict do nothing;

-- Preserve os escopos de unidade, estados, auditoria e demais regras das operações.
do $patch$
declare
  alvo record;
  fonte text;
begin
  for alvo in
    select * from (values
      ('cardapio_rascunho(bigint,text,jsonb)', 'NUTRICIONISTA'),
      ('cardapio_consultar_rascunhos(bigint,bigint,bigint)', 'NUTRICIONISTA'),
      ('cardapio_editar_estimativas(bigint,bigint,jsonb)', 'NUTRICIONISTA'),
      ('cardapio_pratos(bigint,bigint,jsonb)', 'NUTRICIONISTA'),
      ('prato_ficha_web(bigint,text,jsonb)', 'NUTRICIONISTA'),
      ('perda_registrar_pendente(bigint,jsonb)', 'ESTOQUISTA'),
      ('perda_registro_web(bigint,jsonb)', 'ESTOQUISTA'),
      ('perda_registrar_lote(bigint,jsonb)', 'ESTOQUISTA'),
      ('perda_revisar(bigint,bigint,text)', 'NUTRICIONISTA'),
      ('perda_painel(bigint,bigint,text)', 'NUTRICIONISTA'),
      ('perda_anexo_consultar(bigint,bigint)', 'NUTRICIONISTA')
    ) as operacoes(assinatura, perfil)
  loop
    fonte := pg_get_functiondef(('erp_private.' || alvo.assinatura)::regprocedure);
    if strpos(fonte, format('p.codigo=%L', alvo.perfil)) = 0 then
      raise exception 'Regra de perfil ausente em %', alvo.assinatura;
    end if;
    execute replace(fonte, format('p.codigo=%L', alvo.perfil), format('p.codigo in (%L,%L)', alvo.perfil, 'ADMIN'));
  end loop;

  fonte := pg_get_functiondef('erp_private.prato_primeira_ficha(bigint,text,jsonb)'::regprocedure);
  if strpos(fonte, $perfil$perfil<>'NUTRICIONISTA'$perfil$) = 0 then
    raise exception 'Regra de perfil ausente na ficha técnica';
  end if;
  execute replace(fonte, $perfil$perfil<>'NUTRICIONISTA'$perfil$, $perfil$perfil not in ('NUTRICIONISTA','ADMIN')$perfil$);
end;
$patch$;

revoke erp_stock_writer from current_user;
commit;
