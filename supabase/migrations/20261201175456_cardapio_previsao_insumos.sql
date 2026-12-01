begin;

create policy cardapio_prato_publicado_leitura on erp.cardapio_prato for select to erp_stock_writer
  using (exists (
    select 1 from erp.cardapio_refeicao r
    join erp.cardapio_dia d on d.unidade_id=r.unidade_id and d.id=r.cardapio_dia_id
    join erp.cardapio_versao v on v.unidade_id=d.unidade_id and v.id=d.cardapio_versao_id
    where r.unidade_id=cardapio_prato.unidade_id and r.id=cardapio_prato.cardapio_refeicao_id
      and v.estado='PUBLICADO' and erp_private.estoque_vinculado(v.unidade_id)
  ));

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;
create function erp_private.cardapio_previsao_insumos(p_unidade bigint,p_versao bigint)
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
  if not exists (select 1 from erp.cardapio_versao where unidade_id=p_unidade and id=p_versao and estado='PUBLICADO') then
    raise exception 'Cardápio publicado indisponível' using errcode='PT404';
  end if;

  with necessidades as (
    select i.produto_id, i.unidade_medida_id,
      i.quantidade_receita * r.estimadas * i.fator_correcao * 1.05::numeric
        / v.rendimento_porcoes::numeric as quantidade
    from erp.cardapio_dia d
    join erp.cardapio_refeicao r on r.unidade_id=d.unidade_id and r.cardapio_dia_id=d.id
    join erp.cardapio_prato cp on cp.unidade_id=r.unidade_id and cp.cardapio_refeicao_id=r.id
    join erp.prato_versao v on v.unidade_id=cp.unidade_id and v.id=cp.prato_versao_id
    join erp.prato_item i on i.unidade_id=v.unidade_id and i.prato_versao_id=v.id
    where d.unidade_id=p_unidade and d.cardapio_versao_id=p_versao
  ), totais as (
    select n.produto_id, p.descricao as produto, m.id as medida_id, m.sigla as medida,
      round(sum(n.quantidade),6)::text as necessidade
    from necessidades n
    join erp.produto p on p.unidade_id=p_unidade and p.id=n.produto_id
    join erp.unidade_medida m on m.unidade_id=p_unidade and m.id=coalesce(n.unidade_medida_id,p.unidade_medida_id)
    group by n.produto_id,p.descricao,m.id,m.sigla
  )
  select jsonb_build_object('versao_id',p_versao::text,'margem_percentual','5',
    'insumos',coalesce(jsonb_agg(jsonb_build_object('produto_id',produto_id::text,'produto',produto,
      'medida_id',medida_id::text,'medida',medida,'necessidade',necessidade) order by produto,produto_id,medida_id),'[]'::jsonb))
    into resultado from totais;
  return resultado;
end;
$$;
alter function erp_private.cardapio_previsao_insumos(bigint,bigint) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.cardapio_previsao_insumos(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_previsao_insumos(bigint,bigint) to authenticated;

create function erp.cardapio_previsao_insumos(p_unidade bigint,p_versao bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.cardapio_previsao_insumos(p_unidade,p_versao)
$$;
revoke all on function erp.cardapio_previsao_insumos(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp.cardapio_previsao_insumos(bigint,bigint) to authenticated;
revoke erp_stock_writer from current_user;

commit;
