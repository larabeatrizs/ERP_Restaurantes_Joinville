begin;

grant select,insert,delete on erp.cardapio_prato to erp_stock_writer;
grant update(selada) on erp.prato_versao to erp_stock_writer;
create policy prato_versao_selagem on erp.prato_versao for update to erp_stock_writer
  using (not selada) with check (selada);

create policy cardapio_prato_rascunho on erp.cardapio_prato to erp_stock_writer
  using (exists (
    select 1 from erp.cardapio_refeicao r
    join erp.cardapio_dia d on d.unidade_id=r.unidade_id and d.id=r.cardapio_dia_id
    join erp.cardapio_versao v on v.unidade_id=d.unidade_id and v.id=d.cardapio_versao_id
    where r.unidade_id=cardapio_prato.unidade_id and r.id=cardapio_prato.cardapio_refeicao_id
      and v.estado='RASCUNHO' and erp_private.estoque_vinculado(v.unidade_id)
  ));

grant erp_stock_writer to current_user;
grant create on schema erp_private to erp_stock_writer;

create function erp_private.cardapio_pratos(p_unidade bigint,p_versao bigint,p_dados jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  atual erp.cardapio_versao;
  refeicao bigint;
  dia date;
  tipo text;
  acao text;
  ficha bigint;
  posicao integer;
  antes jsonb;
  depois jsonb;
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  if not erp_private.estoque_vinculado(p_unidade) then raise exception 'Unidade indisponível' using errcode='PT404'; end if;
  ator := erp_private.ator_autenticado();
  if not exists (select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id
    where u.id=ator and p.codigo='NUTRICIONISTA') then
    raise exception 'Ação não permitida' using errcode='PT403';
  end if;

  perform erp_private.estoque_objeto(p_dados,array['data','tipo_refeicao'],array['acao','revisao','prato_versao_id','ordem']);
  dia := erp_private.estoque_data(p_dados->'data');
  tipo := erp_private.estoque_texto(p_dados->'tipo_refeicao',1,20);
  acao := p_dados->>'acao';
  if p_dados ? 'acao' then
    if current_setting('transaction_isolation')<>'read committed' then
      raise exception 'A gravação exige READ COMMITTED' using errcode='25000';
    end if;
    if acao='adicionar' then
      perform erp_private.estoque_objeto(p_dados,array['data','tipo_refeicao','acao','revisao','prato_versao_id']);
      ficha := erp_private.estoque_id(p_dados->'prato_versao_id');
    elsif acao='remover' then
      perform erp_private.estoque_objeto(p_dados,array['data','tipo_refeicao','acao','revisao','ordem']);
      if jsonb_typeof(p_dados->'ordem') is distinct from 'number' or p_dados->>'ordem' !~ '^[1-9][0-9]{0,9}$'
        or (p_dados->>'ordem')::numeric>2147483647 then
        raise exception 'Ordem inválida' using errcode='PT422';
      end if;
      posicao := (p_dados->>'ordem')::integer;
    else
      raise exception 'Ação inválida' using errcode='PT422';
    end if;
    perform pg_advisory_xact_lock_shared(hashtextextended('erp.calendario:'||p_unidade::text,0));
    select v.* into atual from erp.cardapio_versao v
      where v.unidade_id=p_unidade and v.id=p_versao and v.estado='RASCUNHO' for update;
  else
    perform erp_private.estoque_objeto(p_dados,array['data','tipo_refeicao']);
    -- Mantém a revisão e os vínculos no mesmo snapshot durante a leitura.
    select v.* into atual from erp.cardapio_versao v
      where v.unidade_id=p_unidade and v.id=p_versao and v.estado='RASCUNHO' for share;
  end if;
  if atual.id is null then raise exception 'Rascunho indisponível' using errcode='PT404'; end if;
  if acao is not null and atual.revisao<>erp_private.estoque_id(p_dados->'revisao') then
    raise exception 'Rascunho desatualizado' using errcode='PT412';
  end if;

  select r.id into refeicao from erp.cardapio_dia d join erp.cardapio_refeicao r
    on r.unidade_id=d.unidade_id and r.cardapio_dia_id=d.id
    where d.unidade_id=p_unidade and d.cardapio_versao_id=p_versao and d.data=dia and r.tipo_refeicao=tipo;
  if refeicao is null then raise exception 'Refeição indisponível' using errcode='PT404'; end if;
  antes := erp_private.cardapio_pratos_lista(p_unidade,refeicao);
  if acao is null then
    return jsonb_build_object('revisao',atual.revisao::text,'pratos',antes);
  end if;

  if acao='adicionar' then
    if not exists (select 1 from erp_private.cardapio_grade(p_unidade,dia,dia) g where g.tipo_refeicao=tipo) then
      raise exception 'Refeição indisponível no calendário' using errcode='PT422';
    end if;
    select coalesce(max(cp.ordem),0)+1 into posicao from erp.cardapio_prato cp
      where cp.unidade_id=p_unidade and cp.cardapio_refeicao_id=refeicao;
    begin
      insert into erp.cardapio_prato(unidade_id,cardapio_refeicao_id,prato_versao_id,ordem)
        values(p_unidade,refeicao,ficha,posicao);
    exception when check_violation or foreign_key_violation then
      raise exception 'Use uma versão de prato ativo com insumos' using errcode='PT422';
    end;
  else
    delete from erp.cardapio_prato cp
      where cp.unidade_id=p_unidade and cp.cardapio_refeicao_id=refeicao and cp.ordem=posicao;
    if not found then raise exception 'Vínculo indisponível' using errcode='PT404'; end if;
  end if;

  update erp.cardapio_versao v set revisao=v.revisao+1 where v.unidade_id=p_unidade and v.id=p_versao
    returning v.revisao into atual.revisao;
  depois := erp_private.cardapio_pratos_lista(p_unidade,refeicao);
  insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,antes,depois)
    values(p_unidade,ator,'cardapio_'||acao||'_prato','cardapio',atual.cardapio_id,
      jsonb_build_object('refeicao_id',refeicao::text,'pratos',antes),
      jsonb_build_object('refeicao_id',refeicao::text,'pratos',depois));
  return jsonb_build_object('revisao',atual.revisao::text,'pratos',depois);
end;
$$;

create function erp_private.cardapio_pratos_lista(p_unidade bigint,p_refeicao bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('ordem',cp.ordem,'prato_versao_id',v.id::text,
    'prato_id',p.id::text,'numero',v.numero,'descricao',p.descricao) order by cp.ordem),'[]'::jsonb)
  from erp.cardapio_prato cp
  join erp.prato_versao v on v.id=cp.prato_versao_id
  join erp.prato p on p.id=v.prato_id
  where cp.unidade_id=p_unidade and cp.cardapio_refeicao_id=p_refeicao
$$;

alter function erp_private.cardapio_pratos(bigint,bigint,jsonb) owner to erp_stock_writer;
alter function erp_private.cardapio_pratos_lista(bigint,bigint) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.cardapio_pratos_lista(bigint,bigint) from public,anon,authenticated,service_role;
revoke all on function erp_private.cardapio_pratos(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_pratos(bigint,bigint,jsonb) to authenticated;
create function erp.cardapio_pratos(p_unidade bigint,p_versao bigint,p_dados jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.cardapio_pratos(p_unidade,p_versao,p_dados)
$$;
revoke all on function erp.cardapio_pratos(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp.cardapio_pratos(bigint,bigint,jsonb) to authenticated;
revoke erp_stock_writer from current_user;

commit;
