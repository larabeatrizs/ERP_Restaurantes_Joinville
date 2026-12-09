begin;

grant erp_stock_writer to current_user;
do $patch$
declare
  fonte text := pg_get_functiondef('erp_private.inventario_consultar(bigint,bigint,integer)'::regprocedure);
  campos text := 'i.quantidade_contada,i.quantidade_referencia,l.codigo';
  cabecalho text := '''escopo'',atual.escopo,''contagem_cega'',atual.contagem_cega';
  referencia text := '''referencia'',case when not atual.contagem_cega then quantidade_referencia::text end';
begin
  if strpos(fonte,campos)=0 or strpos(fonte,cabecalho)=0 or strpos(fonte,referencia)=0 then
    raise exception 'Pontos de integração da revisão de inventário mudaram';
  end if;
  fonte := replace(fonte,campos,'i.quantidade_contada,i.quantidade_referencia,i.valor_unitario_referencia,l.codigo');
  fonte := replace(fonte,cabecalho,cabecalho||',
    ''encerrado'',atual.aprovado_em is not null,
    ''pode_aprovar'',perfil=''GESTOR_UNIDADE'' and atual.aprovado_em is null,
    ''pendentes'',case when perfil=''GESTOR_UNIDADE'' then (
      select count(*) from erp.inventario_item j
      where j.unidade_id=p_unidade and j.inventario_id=p_inventario and j.quantidade_contada is null
    ) end');
  fonte := replace(fonte,referencia,
    '''referencia'',case when not atual.contagem_cega or perfil=''GESTOR_UNIDADE'' then quantidade_referencia::text end,
     ''valor_unitario_referencia'',case when perfil=''GESTOR_UNIDADE'' then valor_unitario_referencia::text end');
  execute fonte;
end;
$patch$;
revoke erp_stock_writer from current_user;
commit;
