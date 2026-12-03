begin;
grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.estoque_rastrear_lote(p_unidade bigint,p_lote bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  origem jsonb;
  refeicoes jsonb;
begin
  if not erp_private.estoque_vinculado(p_unidade) then
    raise exception 'Unidade indisponível' using errcode='PT404';
  end if;
  if not erp_private.estoque_capacidade(p_unidade,'ESTOQUE_LER') then
    raise exception 'Consulta não permitida' using errcode='PT403';
  end if;
  select jsonb_build_object('lote_id',l.id::text,'lote',l.codigo,'produto',p.descricao,
    'medida',m.sigla,'fornecedor',f.razao_social,'nota_fiscal',e.numero_nf)
    into origem
    from erp.lote l
    join erp.produto p on p.unidade_id=l.unidade_id and p.id=l.produto_id
    join erp.entrada_item i on i.unidade_id=l.unidade_id and i.id=l.entrada_item_id
    join erp.unidade_medida m on m.unidade_id=i.unidade_id and m.id=i.unidade_medida_id
    join erp.entrada e on e.unidade_id=i.unidade_id and e.id=i.entrada_id
    join erp.fornecedor f on f.unidade_id=e.unidade_id and f.id=e.fornecedor_id
    where l.unidade_id=p_unidade and l.id=p_lote;
  if origem is null then raise exception 'Lote indisponível' using errcode='PT404'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('refeicao_id',r.id::text,'cardapio_id',d.cardapio_id::text,
    'data',to_char(d.data,'YYYY-MM-DD'),'tipo_refeicao',r.tipo_refeicao,'quantidade',a.quantidade::text)
    order by d.data,r.tipo_refeicao,r.id),'[]'::jsonb)
    into refeicoes
  from (
    select a.cardapio_refeicao_id,sum(a.quantidade) as quantidade
    from erp.requisicao_item i join erp.requisicao_refeicao a on a.unidade_id=i.unidade_id and a.requisicao_item_id=i.id
    where i.unidade_id=p_unidade and i.lote_id=p_lote group by a.cardapio_refeicao_id
  ) a
  join erp.cardapio_refeicao r on r.unidade_id=p_unidade and r.id=a.cardapio_refeicao_id
  join erp.cardapio_dia d on d.unidade_id=r.unidade_id and d.id=r.cardapio_dia_id;
  return origem || jsonb_build_object('refeicoes',refeicoes);
end;
$$;
alter function erp_private.estoque_rastrear_lote(bigint,bigint) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.estoque_rastrear_lote(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.estoque_rastrear_lote(bigint,bigint) to authenticated;
create function erp.estoque_rastrear_lote(p_unidade bigint,p_lote bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.estoque_rastrear_lote(p_unidade,p_lote)
$$;
revoke all on function erp.estoque_rastrear_lote(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp.estoque_rastrear_lote(bigint,bigint) to authenticated;
revoke erp_stock_writer from current_user;
commit;
