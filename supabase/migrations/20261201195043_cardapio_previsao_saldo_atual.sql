begin;

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.cardapio_previsao_saldo_atual(p_unidade bigint,p_versao bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  previsao jsonb;
  insumos jsonb;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  -- A previsão de origem valida a sessão, o perfil, o vínculo e a versão publicada.
  previsao := erp_private.cardapio_previsao_insumos(p_unidade,p_versao);

  select coalesce(jsonb_agg(i.item || jsonb_build_object(
    'categoria',c.descricao,
    'saldo_atual',case when medida.compativel then round(s.quantidade,6)::text end,
    'estoque_minimo',case when medida.compativel then pu.estoque_minimo::text end
  ) order by i.ordem),'[]'::jsonb) into insumos
  from jsonb_array_elements(previsao->'insumos') with ordinality i(item,ordem)
  join erp.produto p on p.unidade_id=p_unidade and p.id=(i.item->>'produto_id')::bigint
  join erp.categoria c on c.unidade_id=p.unidade_id and c.id=p.categoria_id
  left join erp.produto_unidade pu on pu.unidade_id=p.unidade_id and pu.produto_id=p.id
  cross join lateral (select p.unidade_medida_id=(i.item->>'medida_id')::bigint as compativel) medida
  left join lateral (
    select coalesce(sum(s.quantidade),0) as quantidade
    from erp.lote l
    join erp.saldo_lote_local s on s.unidade_id=l.unidade_id and s.lote_id=l.id
    where l.unidade_id=p_unidade and l.produto_id=p.id and s.quantidade>0
      and (l.validade>=hoje or (l.validade is null and not p.perecivel))
  ) s on medida.compativel;

  return jsonb_set(previsao,'{insumos}',insumos);
end;
$$;
alter function erp_private.cardapio_previsao_saldo_atual(bigint,bigint) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.cardapio_previsao_saldo_atual(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_previsao_saldo_atual(bigint,bigint) to authenticated;

create function erp.cardapio_previsao_saldo_atual(p_unidade bigint,p_versao bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.cardapio_previsao_saldo_atual(p_unidade,p_versao)
$$;
revoke all on function erp.cardapio_previsao_saldo_atual(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp.cardapio_previsao_saldo_atual(bigint,bigint) to authenticated;
revoke erp_stock_writer from current_user;

commit;
