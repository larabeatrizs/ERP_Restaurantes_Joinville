begin;
grant erp_stock_writer to current_user;
do $patch$
declare
  fonte text := pg_get_functiondef('erp_private.cardapio_previsao_com_margens(bigint,bigint)'::regprocedure);
  campo text := '''pode_editar_margem'',pode_editar and c.tipo_item=''ALIMENTO''';
  origem text := 'join erp.categoria c on c.unidade_id=p.unidade_id and c.id=p.categoria_id';
begin
  if strpos(fonte,campo)=0 or strpos(fonte,origem)=0 then
    raise exception 'Pontos de integração da data de primeiro uso mudaram';
  end if;
  fonte := replace(fonte,campo,campo||',
    ''primeiro_uso'',to_char(uso.data,''YYYY-MM-DD''),
    ''vespera_primeiro_uso'',to_char(uso.data-1,''YYYY-MM-DD'')');
  execute replace(fonte,origem,origem||'
  left join (
    select l.produto_id,l.medida_id,min(l.data) as data
    from erp_private.cardapio_previsao_linhas(p_unidade,p_versao) l
    where l.quantidade>0
    group by l.produto_id,l.medida_id
  ) uso on uso.produto_id=p.id and uso.medida_id=(i.item->>''medida_id'')::bigint');
end;
$patch$;
revoke erp_stock_writer from current_user;
commit;
