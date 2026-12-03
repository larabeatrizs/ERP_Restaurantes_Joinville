begin;
grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.cardapio_previsao_com_margens(p_unidade bigint,p_versao bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  previsao jsonb;
  itens jsonb;
  pode_editar boolean;
begin
  previsao := erp_private.cardapio_previsao_saldo_atual(p_unidade,p_versao);
  select exists(select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id
    where u.id=(select erp_private.ator_autenticado()) and p.codigo in ('ADMIN','NUTRICIONISTA')) into pode_editar;
  select coalesce(jsonb_agg(i.item || jsonb_build_object(
    'categoria_id',c.id::text,
    'margem_aplicada',coalesce(trim_scale(case when c.tipo_item='ALIMENTO' then c.margem_previsao_percentual end)::text,previsao->>'margem_percentual'),
    'pode_editar_margem',pode_editar and c.tipo_item='ALIMENTO'
  ) order by i.ordem),'[]'::jsonb) into itens
  from jsonb_array_elements(previsao->'insumos') with ordinality i(item,ordem)
  join erp.produto p on p.unidade_id=p_unidade and p.id=(i.item->>'produto_id')::bigint
  join erp.categoria c on c.unidade_id=p.unidade_id and c.id=p.categoria_id;
  return jsonb_set(previsao,'{insumos}',itens);
end;
$$;
alter function erp_private.cardapio_previsao_com_margens(bigint,bigint) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.cardapio_previsao_com_margens(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_previsao_com_margens(bigint,bigint) to authenticated;
create function erp.cardapio_previsao_com_margens(p_unidade bigint,p_versao bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.cardapio_previsao_com_margens(p_unidade,p_versao)
$$;
revoke all on function erp.cardapio_previsao_com_margens(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp.cardapio_previsao_com_margens(bigint,bigint) to authenticated;
revoke erp_stock_writer from current_user;
commit;
