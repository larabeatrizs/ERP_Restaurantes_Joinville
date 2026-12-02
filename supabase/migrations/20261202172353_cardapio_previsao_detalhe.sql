begin;
grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;

create function erp_private.cardapio_previsao_validar(p_unidade bigint,p_versao bigint)
returns void language plpgsql stable security invoker set search_path='' as $$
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
end;
$$;

create function erp_private.cardapio_previsao_linhas(p_unidade bigint,p_versao bigint)
returns table (
  produto_id bigint,produto text,medida_id bigint,medida text,data date,tipo_refeicao text,
  ordem integer,prato_versao_id bigint,prato text,estimadas integer,quantidade numeric
) language sql stable security invoker set search_path='' as $$
  select i.produto_id,p.descricao,m.id,m.sigla,d.data,r.tipo_refeicao,cp.ordem,v.id,pr.descricao,r.estimadas,
    i.quantidade_receita * r.estimadas * i.fator_correcao * 1.05::numeric / v.rendimento_porcoes::numeric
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

revoke all on function erp_private.cardapio_previsao_validar(bigint,bigint),
  erp_private.cardapio_previsao_linhas(bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_previsao_validar(bigint,bigint),
  erp_private.cardapio_previsao_linhas(bigint,bigint) to erp_stock_writer;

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
    select jsonb_build_object('versao_id',p_versao::text,'margem_percentual','5',
      'insumos',coalesce(jsonb_agg(jsonb_build_object('produto_id',produto_id::text,'produto',produto,
        'medida_id',medida_id::text,'medida',medida,'necessidade',necessidade) order by produto,produto_id,medida_id),'[]'::jsonb))
    from totais
  );
end;
$$;

create function erp_private.cardapio_previsao_detalhe(p_unidade bigint,p_versao bigint,p_produto bigint,p_medida bigint)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  linhas jsonb;
begin
  perform erp_private.cardapio_previsao_validar(p_unidade,p_versao);
  select jsonb_agg(jsonb_build_object('data',to_char(l.data,'YYYY-MM-DD'),'tipo_refeicao',l.tipo_refeicao,
    'ordem',l.ordem,'prato_versao_id',l.prato_versao_id::text,'prato',l.prato,'estimadas',l.estimadas,
    'necessidade',round(l.quantidade,6)::text) order by l.data,l.tipo_refeicao,l.ordem)
    into linhas from erp_private.cardapio_previsao_linhas(p_unidade,p_versao) l
    where l.produto_id=p_produto and l.medida_id=p_medida;
  if linhas is null then raise exception 'Insumo indisponível neste cardápio' using errcode='PT404'; end if;
  return jsonb_build_object('versao_id',p_versao::text,'produto_id',p_produto::text,'medida_id',p_medida::text,'linhas',linhas);
end;
$$;
alter function erp_private.cardapio_previsao_detalhe(bigint,bigint,bigint,bigint) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.cardapio_previsao_detalhe(bigint,bigint,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_previsao_detalhe(bigint,bigint,bigint,bigint) to authenticated;
create function erp.cardapio_previsao_detalhe(p_unidade bigint,p_versao bigint,p_produto bigint,p_medida bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select erp_private.cardapio_previsao_detalhe(p_unidade,p_versao,p_produto,p_medida)
$$;
revoke all on function erp.cardapio_previsao_detalhe(bigint,bigint,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function erp.cardapio_previsao_detalhe(bigint,bigint,bigint,bigint) to authenticated;
revoke erp_stock_writer from current_user;
commit;
