begin;

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.inventario_consultar(p_unidade bigint,p_inventario bigint,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  perfil text;
  atual erp.inventario;
  resposta jsonb;
begin
  if not erp_private.estoque_vinculado(p_unidade) then raise exception 'Unidade indisponível' using errcode='PT404'; end if;
  select p.codigo into perfil from erp.usuario u join erp.perfil p on p.id=u.perfil_id
    where u.id=erp_private.ator_autenticado();
  if perfil is null or perfil not in ('ESTOQUISTA','GESTOR_UNIDADE') then
    raise exception 'Consulta indisponível para o perfil' using errcode='PT403';
  end if;
  if p_offset is null or p_offset<0 then raise exception 'Página inválida' using errcode='PT422'; end if;

  if p_inventario is null then
    with pagina as (
      select i.id,i.data_corte,i.escopo,i.contagem_cega,row_number() over(order by i.id desc) ordem
      from erp.inventario i where i.unidade_id=p_unidade order by i.id desc offset p_offset limit 26
    )
    select jsonb_build_object('inventarios',coalesce(jsonb_agg(jsonb_build_object(
      'inventario_id',id::text,'data_corte',data_corte,'escopo',escopo,'contagem_cega',contagem_cega
    ) order by id desc) filter(where ordem<=p_offset::bigint+25),'[]'::jsonb),'mais',count(*)>25)
    into resposta from pagina;
    return resposta;
  end if;

  select i.* into atual from erp.inventario i where i.unidade_id=p_unidade and i.id=p_inventario;
  if not found then raise exception 'Inventário indisponível' using errcode='PT404'; end if;
  with pagina as (
    select i.lote_id,i.camara_id,i.quantidade_contada,i.quantidade_referencia,l.codigo,p.descricao,c.nome,m.sigla,
      row_number() over(order by i.lote_id,i.camara_id) ordem
    from erp.inventario_item i
    join erp.lote l on l.unidade_id=i.unidade_id and l.id=i.lote_id
    join erp.entrada_item e on e.unidade_id=l.unidade_id and e.id=l.entrada_item_id
    join erp.unidade_medida m on m.id=e.unidade_medida_id
    join erp.produto p on p.id=l.produto_id
    join erp.camara c on c.unidade_id=i.unidade_id and c.id=i.camara_id
    where i.unidade_id=p_unidade and i.inventario_id=p_inventario
    order by i.lote_id,i.camara_id offset p_offset limit 51
  )
  select jsonb_build_object('inventario_id',atual.id::text,'revisao',atual.revisao::text,'data_corte',atual.data_corte,
    'escopo',atual.escopo,'contagem_cega',atual.contagem_cega,'pode_contar',perfil='ESTOQUISTA',
    'itens',coalesce(jsonb_agg(jsonb_build_object('lote_id',lote_id::text,'camara_id',camara_id::text,
      'lote',codigo,'produto',descricao,'camara',nome,'medida',sigla,'contagem',quantidade_contada::text,
      'referencia',case when not atual.contagem_cega then quantidade_referencia::text end
    ) order by lote_id,camara_id) filter(where ordem<=p_offset::bigint+50),'[]'::jsonb),'mais',count(*)>50)
  into resposta from pagina;
  return resposta;
end;
$$;
alter function erp_private.inventario_consultar(bigint,bigint,integer) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.inventario_consultar(bigint,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function erp_private.inventario_consultar(bigint,bigint,integer) to authenticated;

create function erp.inventario_consultar(p_unidade bigint,p_inventario bigint,p_offset integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.inventario_consultar(p_unidade,p_inventario,p_offset)
$$;
revoke all on function erp.inventario_consultar(bigint,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function erp.inventario_consultar(bigint,bigint,integer) to authenticated;
revoke erp_stock_writer from current_user;
commit;
