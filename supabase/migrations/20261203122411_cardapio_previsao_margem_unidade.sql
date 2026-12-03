begin;
grant erp_stock_writer to current_user with inherit true;
grant create on schema erp_private to erp_stock_writer;

create function erp_private.cardapio_margem_unidade(p_unidade bigint)
returns numeric language sql stable security invoker set search_path='' as $$
  select coalesce((select p.margem_percentual from erp.parametro_unidade p where p.unidade_id=p_unidade),5)
$$;
revoke all on function erp_private.cardapio_margem_unidade(bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_margem_unidade(bigint) to erp_stock_writer;

create or replace function erp_private.cardapio_previsao_linhas(p_unidade bigint,p_versao bigint)
returns table (
  produto_id bigint,produto text,medida_id bigint,medida text,data date,tipo_refeicao text,
  ordem integer,prato_versao_id bigint,prato text,estimadas integer,quantidade numeric
) language sql stable security invoker set search_path='' as $$
  select i.produto_id,p.descricao,m.id,m.sigla,d.data,r.tipo_refeicao,cp.ordem,v.id,pr.descricao,r.estimadas,
    i.quantidade_receita * r.estimadas * i.fator_correcao
      * (1 + (select erp_private.cardapio_margem_unidade(p_unidade)) / 100) / v.rendimento_porcoes::numeric
  from erp.cardapio_dia d
  join erp.cardapio_refeicao r on r.unidade_id=d.unidade_id and r.cardapio_dia_id=d.id
  join erp.cardapio_prato cp on cp.unidade_id=r.unidade_id and cp.cardapio_refeicao_id=r.id
  join erp.prato_versao v on v.unidade_id=cp.unidade_id and v.id=cp.prato_versao_id
  join erp.prato pr on pr.unidade_id=v.unidade_id and pr.id=v.prato_id
  join erp.prato_item i on i.unidade_id=v.unidade_id and i.prato_versao_id=v.id
  join erp.produto p on p.unidade_id=i.unidade_id and p.id=i.produto_id
  join erp.unidade_medida m on m.unidade_id=p.unidade_id and m.id=coalesce(i.unidade_medida_id,p.unidade_medida_id)
  where d.unidade_id=p_unidade and d.cardapio_versao_id=p_versao
$$;

create or replace function erp_private.cardapio_previsao_insumos(p_unidade bigint,p_versao bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform erp_private.cardapio_previsao_validar(p_unidade,p_versao);
  return (
    with totais as (
      select l.produto_id,l.produto,l.medida_id,l.medida,round(sum(l.quantidade),6)::text as necessidade
      from erp_private.cardapio_previsao_linhas(p_unidade,p_versao) l
      group by l.produto_id,l.produto,l.medida_id,l.medida
    )
    select jsonb_build_object('versao_id',p_versao::text,'margem_percentual',trim_scale(erp_private.cardapio_margem_unidade(p_unidade))::text,
      'insumos',coalesce(jsonb_agg(jsonb_build_object('produto_id',produto_id::text,'produto',produto,
        'medida_id',medida_id::text,'medida',medida,'necessidade',necessidade) order by produto,produto_id,medida_id),'[]'::jsonb))
    from totais
  );
end;
$$;

revoke create on schema erp_private from erp_stock_writer;
revoke erp_stock_writer from current_user;
commit;
