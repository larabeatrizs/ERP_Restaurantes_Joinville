begin;

grant erp_stock_writer to current_user with inherit true;
grant create on schema erp_private to erp_stock_writer;
grant update(estado,justificativa,publicado_em) on erp.cardapio_versao to erp_stock_writer;

create unique index cardapio_versao_publicada_idx on erp.cardapio_versao(unidade_id,cardapio_id)
  where estado='PUBLICADO';

create policy cardapio_versao_publicar on erp.cardapio_versao for update to erp_stock_writer
  using (estado='RASCUNHO' and erp_private.estoque_vinculado(unidade_id))
  with check (estado='PUBLICADO' and erp_private.estoque_vinculado(unidade_id));

create function erp_private.cardapio_publicar(p_unidade bigint,p_versao bigint,p_dados jsonb)
returns jsonb language plpgsql security definer set search_path='' set lock_timeout='5s' as $$
declare
  ator uuid;
  atual erp.cardapio_versao;
  motivo text;
  esperada bigint;
  nova bigint;
  publicado timestamptz;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'A publicação exige READ COMMITTED' using errcode='25000';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('erp.admin_edicao',0));
  if not erp_private.estoque_vinculado(p_unidade) then
    raise exception 'Unidade indisponível' using errcode='PT404';
  end if;
  ator := erp_private.ator_autenticado();
  if not exists (select 1 from erp.usuario u join erp.perfil p on p.id=u.perfil_id
    where u.id=ator and p.codigo in ('ADMIN','NUTRICIONISTA')) then
    raise exception 'Ação não permitida' using errcode='PT403';
  end if;
  perform erp_private.estoque_objeto(p_dados,array['revisao','motivo']);
  esperada := erp_private.estoque_id(p_dados->'revisao');
  motivo := erp_private.estoque_texto(p_dados->'motivo',3,500);
  perform pg_advisory_xact_lock_shared(hashtextextended('erp.calendario:'||p_unidade::text,0));
  perform pg_advisory_xact_lock(hashtextextended('erp.cardapio.publicar:'||p_unidade::text||':'||p_versao::text,0));

  select v.* into atual from erp.cardapio_versao v where v.unidade_id=p_unidade and v.id=p_versao;
  if not found then raise exception 'Cardápio indisponível' using errcode='PT404'; end if;
  if atual.estado='PUBLICADO' and atual.revisao-1=esperada and atual.justificativa=motivo then
    return jsonb_build_object('versao_id',atual.id::text,'revisao',atual.revisao::text);
  end if;
  if atual.estado<>'RASCUNHO' then raise exception 'Cardápio indisponível para publicação' using errcode='PT409'; end if;
  -- A revisão é revalidada após a espera por edições concorrentes.
  select v.* into atual from erp.cardapio_versao v
    where v.unidade_id=p_unidade and v.id=p_versao and v.estado='RASCUNHO' for update;
  if not found or atual.revisao<>esperada then raise exception 'Rascunho desatualizado' using errcode='PT412'; end if;

  if exists (
    select 1 from erp.cardapio c join erp.cardapio_dia d on d.unidade_id=c.unidade_id and d.cardapio_id=c.id
    join erp.cardapio_refeicao r on r.unidade_id=d.unidade_id and r.cardapio_dia_id=d.id
    where c.unidade_id=p_unidade and c.id=atual.cardapio_id and d.cardapio_versao_id=p_versao
      and not exists (select 1 from erp_private.cardapio_grade(p_unidade,d.data,d.data) g where g.tipo_refeicao=r.tipo_refeicao)
  ) then raise exception 'Revise as refeições indisponíveis no calendário' using errcode='PT422'; end if;

  publicado := clock_timestamp();
  update erp.cardapio_versao v set estado='PUBLICADO',publicado_em=publicado,justificativa=motivo,revisao=v.revisao+1
    where v.unidade_id=p_unidade and v.id=p_versao returning v.revisao into nova;
  insert into erp.auditoria_estoque(unidade_id,ator_id,acao,entidade,entidade_id,antes,depois)
    values(p_unidade,ator,'cardapio_publicar','cardapio',atual.cardapio_id,
      jsonb_build_object('versao_id',p_versao::text,'estado','RASCUNHO','revisao',esperada::text),
      jsonb_build_object('versao_id',p_versao::text,'estado','PUBLICADO','revisao',nova::text,'motivo',motivo,'publicado_em',publicado));
  return jsonb_build_object('versao_id',p_versao::text,'revisao',nova::text);
exception when unique_violation then
  raise exception 'Já existe uma versão publicada deste cardápio' using errcode='PT409';
end;
$$;

alter function erp_private.cardapio_publicar(bigint,bigint,jsonb) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.cardapio_publicar(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_private.cardapio_publicar(bigint,bigint,jsonb) to authenticated;
create function erp.cardapio_publicar(p_unidade bigint,p_versao bigint,p_dados jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.cardapio_publicar(p_unidade,p_versao,p_dados)
$$;
revoke all on function erp.cardapio_publicar(bigint,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp.cardapio_publicar(bigint,bigint,jsonb) to authenticated;
revoke erp_stock_writer from current_user;

commit;
