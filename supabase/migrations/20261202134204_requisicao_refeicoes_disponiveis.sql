begin;
grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.requisicao_refeicoes_disponiveis(p_unidade bigint,p_item bigint,p_data date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not erp_private.estoque_vinculado(p_unidade) then
    raise exception 'Unidade indisponível' using errcode='PT404';
  end if;
  if not erp_private.estoque_capacidade(p_unidade,'REQUISICAO_CONFERIR') then
    raise exception 'Conciliação não permitida' using errcode='PT403';
  end if;
  if not exists(select 1 from erp.requisicao_item where unidade_id=p_unidade and id=p_item) then
    raise exception 'Item indisponível' using errcode='PT404';
  end if;
  if p_data is null or not isfinite(p_data) then raise exception 'Data inválida' using errcode='PT422'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id::text,'cardapio_id',d.cardapio_id::text,'data',to_char(d.data,'YYYY-MM-DD'),'tipo_refeicao',r.tipo_refeicao
    ) order by d.data,r.tipo_refeicao,r.id),'[]'::jsonb)
    from erp.cardapio_dia d
    join erp.cardapio_versao v on v.unidade_id=d.unidade_id and v.id=d.cardapio_versao_id
    join erp.cardapio_refeicao r on r.unidade_id=d.unidade_id and r.cardapio_dia_id=d.id
    where d.unidade_id=p_unidade and (
      (d.data=p_data and v.estado='PUBLICADO') or exists(
        select 1 from erp.requisicao_refeicao a where a.unidade_id=p_unidade
          and a.requisicao_item_id=p_item and a.cardapio_refeicao_id=r.id
      )
    )
  );
end;
$$;
alter function erp_private.requisicao_refeicoes_disponiveis(bigint,bigint,date) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.requisicao_refeicoes_disponiveis(bigint,bigint,date) from public,anon,authenticated,service_role;
grant execute on function erp_private.requisicao_refeicoes_disponiveis(bigint,bigint,date) to authenticated;
create function erp.requisicao_refeicoes_disponiveis(p_unidade bigint,p_item bigint,p_data date)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.requisicao_refeicoes_disponiveis(p_unidade,p_item,p_data)
$$;
revoke all on function erp.requisicao_refeicoes_disponiveis(bigint,bigint,date) from public,anon,authenticated,service_role;
grant execute on function erp.requisicao_refeicoes_disponiveis(bigint,bigint,date) to authenticated;
revoke erp_stock_writer from current_user;
commit;
