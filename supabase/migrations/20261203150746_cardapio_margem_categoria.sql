begin;
grant erp_stock_writer to current_user with inherit true;
grant create on schema erp_private to erp_stock_writer;

alter table erp.categoria add column margem_previsao_percentual numeric(5,2)
  check (margem_previsao_percentual between 0 and 100);
grant update(margem_previsao_percentual) on erp.categoria to erp_stock_writer;

create or replace function erp_private.cardapio_previsao_linhas(p_unidade bigint,p_versao bigint)
returns table (
  produto_id bigint,produto text,medida_id bigint,medida text,data date,tipo_refeicao text,
  ordem integer,prato_versao_id bigint,prato text,estimadas integer,quantidade numeric
) language sql stable security invoker set search_path='' as $$
  select i.produto_id,p.descricao,m.id,m.sigla,d.data,r.tipo_refeicao,cp.ordem,v.id,pr.descricao,r.estimadas,
    i.quantidade_receita * r.estimadas * i.fator_correcao
      * (1 + coalesce(case when c.tipo_item='ALIMENTO' then c.margem_previsao_percentual end,
        (select erp_private.cardapio_margem_unidade(p_unidade))) / 100) / v.rendimento_porcoes::numeric
  from erp.cardapio_dia d
  join erp.cardapio_refeicao r on r.unidade_id=d.unidade_id and r.cardapio_dia_id=d.id
  join erp.cardapio_prato cp on cp.unidade_id=r.unidade_id and cp.cardapio_refeicao_id=r.id
  join erp.prato_versao v on v.unidade_id=cp.unidade_id and v.id=cp.prato_versao_id
  join erp.prato pr on pr.unidade_id=v.unidade_id and pr.id=v.prato_id
  join erp.prato_item i on i.unidade_id=v.unidade_id and i.prato_versao_id=v.id
  join erp.produto p on p.unidade_id=i.unidade_id and p.id=i.produto_id
  join erp.categoria c on c.unidade_id=p.unidade_id and c.id=p.categoria_id
  join erp.unidade_medida m on m.unidade_id=p.unidade_id and m.id=coalesce(i.unidade_medida_id,p.unidade_medida_id)
  where d.unidade_id=p_unidade and d.cardapio_versao_id=p_versao
$$;

create function erp_private.cardapio_margem_categoria(p_unidade bigint,p_categoria bigint,p_dados jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  categoria erp.categoria;
  anterior jsonb;
  margem numeric(5,2);
  motivo text;
  valor jsonb;
begin
  if p_dados is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  end if;
  if not erp_private.estoque_vinculado(p_unidade) then
    raise exception 'Unidade indisponível' using errcode='PT404';
  end if;
  ator := erp_private.ator_autenticado();
  if not exists (select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id
    where u.id=ator and p.codigo in ('ADMIN','NUTRICIONISTA')) then
    raise exception 'Ação não permitida' using errcode='PT403';
  end if;
  if p_dados is null then
    select c.* into categoria from erp.categoria c where c.unidade_id=p_unidade and c.id=p_categoria and c.tipo_item='ALIMENTO';
  else
    select c.* into categoria from erp.categoria c where c.unidade_id=p_unidade and c.id=p_categoria and c.tipo_item='ALIMENTO' for no key update;
  end if;
  if categoria.id is null then raise exception 'Categoria de alimento indisponível' using errcode='PT404'; end if;
  if p_dados is not null then
    perform erp_private.estoque_objeto(p_dados,array['revisao','margem_percentual','motivo']);
    if erp_private.estoque_id(p_dados->'revisao')<>categoria.revisao then
      raise exception 'Revisão alterada' using errcode='PT412';
    end if;
    motivo := erp_private.estoque_texto(p_dados->'motivo',3,500);
    valor := p_dados->'margem_percentual';
    if valor is distinct from 'null'::jsonb then
      if jsonb_typeof(valor)<>'string' or (valor #>> '{}') !~ '^(100([.]0{1,2})?|(0|[1-9][0-9]?)([.][0-9]{1,2})?)$' then
        raise exception 'Margem inválida' using errcode='PT422';
      end if;
      margem := (valor #>> '{}')::numeric;
    end if;
    if margem is distinct from categoria.margem_previsao_percentual then
      anterior := jsonb_build_object('revisao',categoria.revisao::text,'margem_percentual',categoria.margem_previsao_percentual::text);
      update erp.categoria c set margem_previsao_percentual=margem,revisao=c.revisao+1
        where c.unidade_id=p_unidade and c.id=p_categoria returning c.* into categoria;
      insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,antes,depois)
        values(p_unidade,ator,'cardapio_margem_categoria','categoria',p_categoria,anterior,
          jsonb_build_object('revisao',categoria.revisao::text,'margem_percentual',margem::text,'motivo',motivo));
    end if;
  end if;
  return jsonb_build_object('categoria_id',p_categoria::text,'revisao',categoria.revisao::text,
    'margem_percentual',trim_scale(categoria.margem_previsao_percentual)::text,
    'margem_padrao',trim_scale(erp_private.cardapio_margem_unidade(p_unidade))::text);
end;
$$;
alter function erp_private.cardapio_margem_categoria(bigint,bigint,jsonb) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.cardapio_margem_categoria(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_margem_categoria(bigint,bigint,jsonb) to authenticated;
create function erp.cardapio_margem_categoria(p_unidade bigint,p_categoria bigint,p_dados jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.cardapio_margem_categoria(p_unidade,p_categoria,p_dados)
$$;
revoke all on function erp.cardapio_margem_categoria(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp.cardapio_margem_categoria(bigint,bigint,jsonb) to authenticated;
revoke erp_stock_writer from current_user;
commit;
