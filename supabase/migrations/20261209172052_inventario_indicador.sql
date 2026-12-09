begin;

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.inventario_indicador(p_unidade bigint,p_inventario bigint,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  resultado jsonb;
begin
  if not erp_private.estoque_vinculado(p_unidade) then raise exception 'Unidade indisponível' using errcode='PT404'; end if;
  if not exists (select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id
    where u.id=erp_private.ator_autenticado() and p.codigo='GESTOR_UNIDADE') then
    raise exception 'Consulta indisponível para o perfil' using errcode='PT403';
  end if;
  if p_offset is null or p_offset<0 then raise exception 'Página inválida' using errcode='PT422'; end if;
  if not exists (select 1 from erp.inventario i
    where i.unidade_id=p_unidade and i.id=p_inventario and i.aprovado_em is not null) then
    raise exception 'Inventário encerrado indisponível' using errcode='PT404';
  end if;

  with pagina as (
    select l.produto_id,e.unidade_medida_id,sum(i.quantidade_referencia) referencia,
      sum(i.quantidade_contada) contagem,
      round(sum((i.quantidade_contada-i.quantidade_referencia)*i.valor_unitario_referencia),2) valor,
      row_number() over(order by l.produto_id,e.unidade_medida_id) ordem
    from erp.inventario_item i
    join erp.lote l on l.unidade_id=i.unidade_id and l.id=i.lote_id
    join erp.entrada_item e on e.unidade_id=l.unidade_id and e.id=l.entrada_item_id
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario
    group by l.produto_id,e.unidade_medida_id
    order by l.produto_id,e.unidade_medida_id offset p_offset limit 51
  )
  select jsonb_build_object('inventario_id',p_inventario::text,'mais',count(*)>50,
    'produtos',coalesce(jsonb_agg(jsonb_build_object(
      'produto_id',a.produto_id::text,'medida_id',a.unidade_medida_id::text,'produto',p.descricao,'medida',m.sigla,
      'referencia',a.referencia::text,'contagem',a.contagem::text,'diferenca',(a.contagem-a.referencia)::text,
      'valor',a.valor::text,'percentual',round(abs(a.contagem-a.referencia)*100/nullif(a.referencia,0),2)::text
    ) order by a.produto_id,a.unidade_medida_id) filter(where a.ordem<=p_offset::bigint+50),'[]'::jsonb))
  into resultado from pagina a join erp.produto p on p.id=a.produto_id
  join erp.unidade_medida m on m.id=a.unidade_medida_id;
  return resultado;
end;
$$;
alter function erp_private.inventario_indicador(bigint,bigint,integer) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.inventario_indicador(bigint,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function erp_private.inventario_indicador(bigint,bigint,integer) to authenticated;
create function erp.inventario_indicador(p_unidade bigint,p_inventario bigint,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.inventario_indicador(p_unidade,p_inventario,p_offset)
$$;
revoke all on function erp.inventario_indicador(bigint,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function erp.inventario_indicador(bigint,bigint,integer) to authenticated;
revoke erp_stock_writer from current_user;
commit;
