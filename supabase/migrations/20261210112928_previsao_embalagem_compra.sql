begin;
grant erp_stock_writer to current_user;
do $patch$
declare
  fonte text := pg_get_functiondef('erp_private.cardapio_previsao_com_margens(bigint,bigint)'::regprocedure);
  campo text := '''pode_editar_margem'',pode_editar and c.tipo_item=''ALIMENTO''';
begin
  if strpos(fonte,campo)=0 then raise exception 'Ponto de integração da embalagem mudou'; end if;
  execute replace(fonte,campo,campo||',
    ''embalagem_compra'',case when p.unidade_medida_id=(i.item->>''medida_id'')::bigint then
      jsonb_build_object(''descricao'',p.apresentacao_compra,''quantidade'',p.quantidade_apresentacao::text)
    end');
end;
$patch$;
revoke erp_stock_writer from current_user;
commit;
