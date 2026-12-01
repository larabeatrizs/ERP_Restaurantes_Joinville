begin;

create index cardapio_versao_publicada_lista_idx on erp.cardapio_versao(unidade_id,id desc)
  where estado='PUBLICADO';

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.cardapio_listar_publicados(p_unidade bigint,p_antes bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  resultado jsonb;
begin
  if not erp_private.estoque_vinculado(p_unidade) then
    raise exception 'Unidade indisponível' using errcode='PT404';
  end if;
  if not exists (select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id
    where u.id=(select erp_private.ator_autenticado()) and p.codigo in ('ADMIN','NUTRICIONISTA','ESTOQUISTA')) then
    raise exception 'Ação não permitida' using errcode='PT403';
  end if;
  if p_antes<=0 then raise exception 'Cursor inválido' using errcode='PT422'; end if;

  with pagina as (
    select v.id,v.cardapio_id,c.inicio,c.fim,c.tipo_periodo,row_number() over (order by v.id desc) as ordem
    from erp.cardapio_versao v
    join erp.cardapio c on c.unidade_id=v.unidade_id and c.id=v.cardapio_id
    where v.unidade_id=p_unidade and v.estado='PUBLICADO' and (p_antes is null or v.id<p_antes)
    order by v.id desc limit 26
  )
  select jsonb_build_object(
    'publicados',coalesce(jsonb_agg(jsonb_build_object(
      'cardapio_id',cardapio_id::text,'versao_id',id::text,'inicio',to_char(inicio,'YYYY-MM-DD'),
      'fim',to_char(fim,'YYYY-MM-DD'),'tipo_periodo',tipo_periodo
    ) order by id desc) filter (where ordem<=25),'[]'::jsonb),
    'proximo',case when count(*)>25 then (min(id) filter (where ordem<=25))::text end
  ) into resultado from pagina;
  return resultado;
end;
$$;

alter function erp_private.cardapio_listar_publicados(bigint,bigint) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.cardapio_listar_publicados(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_listar_publicados(bigint,bigint) to authenticated;

create function erp.cardapio_listar_publicados(p_unidade bigint,p_antes bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.cardapio_listar_publicados(p_unidade,p_antes)
$$;
revoke all on function erp.cardapio_listar_publicados(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp.cardapio_listar_publicados(bigint,bigint) to authenticated;
revoke erp_stock_writer from current_user;

commit;
