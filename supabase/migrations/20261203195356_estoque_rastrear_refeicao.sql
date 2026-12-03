begin;
grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.estoque_rastrear_refeicao(p_unidade bigint,p_data date,p_tipo text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  lotes jsonb;
begin
  if not erp_private.estoque_vinculado(p_unidade) then
    raise exception 'Unidade indisponível' using errcode='PT404';
  end if;
  if not erp_private.estoque_capacidade(p_unidade,'ESTOQUE_LER') then
    raise exception 'Consulta não permitida' using errcode='PT403';
  end if;
  if p_data is null or not isfinite(p_data) or p_tipo is null or p_tipo not in ('CAFE_MANHA','ALMOCO','JANTAR') then
    raise exception 'Data ou refeição inválida' using errcode='PT422';
  end if;

  with vinculos as (
    select d.cardapio_id,r.id as refeicao_id,i.lote_id,sum(a.quantidade) as quantidade
    from erp.cardapio_dia d
    join erp.cardapio_refeicao r on r.unidade_id=d.unidade_id and r.cardapio_dia_id=d.id
    join erp.requisicao_refeicao a on a.unidade_id=r.unidade_id and a.cardapio_refeicao_id=r.id
    join erp.requisicao_item i on i.unidade_id=a.unidade_id and i.id=a.requisicao_item_id
    where d.unidade_id=p_unidade and d.data=p_data and r.tipo_refeicao=p_tipo
    group by d.cardapio_id,r.id,i.lote_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'cardapio_id',v.cardapio_id::text,'refeicao_id',v.refeicao_id::text,'lote_id',l.id::text,
    'lote',l.codigo,'produto',p.descricao,'medida',m.sigla,'fornecedor',f.razao_social,
    'nota_fiscal',e.numero_nf,'quantidade',v.quantidade::text)
    order by v.cardapio_id,v.refeicao_id,p.descricao,l.codigo,l.id),'[]'::jsonb)
    into lotes
    from vinculos v
    join erp.lote l on l.unidade_id=p_unidade and l.id=v.lote_id
    join erp.produto p on p.unidade_id=l.unidade_id and p.id=l.produto_id
    join erp.entrada_item i on i.unidade_id=l.unidade_id and i.id=l.entrada_item_id
    join erp.unidade_medida m on m.unidade_id=i.unidade_id and m.id=i.unidade_medida_id
    join erp.entrada e on e.unidade_id=i.unidade_id and e.id=i.entrada_id
    join erp.fornecedor f on f.unidade_id=e.unidade_id and f.id=e.fornecedor_id;
  return jsonb_build_object('data',to_char(p_data,'YYYY-MM-DD'),'tipo_refeicao',p_tipo,'lotes',lotes);
end;
$$;
alter function erp_private.estoque_rastrear_refeicao(bigint,date,text) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.estoque_rastrear_refeicao(bigint,date,text) from public,anon,authenticated,service_role;
grant execute on function erp_private.estoque_rastrear_refeicao(bigint,date,text) to authenticated;
create function erp.estoque_rastrear_refeicao(p_unidade bigint,p_data date,p_tipo text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.estoque_rastrear_refeicao(p_unidade,p_data,p_tipo)
$$;
revoke all on function erp.estoque_rastrear_refeicao(bigint,date,text) from public,anon,authenticated,service_role;
grant execute on function erp.estoque_rastrear_refeicao(bigint,date,text) to authenticated;
revoke erp_stock_writer from current_user;
commit;
