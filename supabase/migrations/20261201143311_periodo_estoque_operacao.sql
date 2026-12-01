begin;

grant erp_stock_writer to current_user with inherit true;
grant create on schema erp_private to erp_stock_writer;

create function erp_private.estoque_periodo_operacao(p_unidade bigint,p_dados jsonb)
returns jsonb language plpgsql volatile security definer set search_path='' set lock_timeout='5s' as $$
declare
  v_mes date;
  estado text;
  revisao bigint;
  fechar boolean;
  reabrir boolean;
begin
  if not erp_private.estoque_vinculado(p_unidade) then
    raise exception 'Unidade indisponível' using errcode='PT404';
  end if;
  if p_dados ? 'estado' then
    perform erp_private.estoque_objeto(p_dados,array['mes','estado','revisao','motivo']);
  else
    perform erp_private.estoque_objeto(p_dados,array['mes']);
  end if;
  v_mes := erp_private.estoque_data(p_dados->'mes');
  if extract(day from v_mes) <> 1 then
    raise exception 'Competência inválida' using errcode='PT422';
  end if;

  select a.fechar, a.reabrir and p.codigo='GESTOR_CENTRAL' into fechar,reabrir
    from erp_private.usuario_acesso_periodo a
    join erp.usuario u on u.id=a.usuario_id
    join erp.perfil p on p.id=u.perfil_id
    where a.unidade_id=p_unidade and a.usuario_id=erp_private.ator_autenticado();
  fechar := coalesce(fechar,false);
  reabrir := coalesce(reabrir,false);
  if not (fechar or reabrir or erp_private.estoque_capacidade(p_unidade,'ESTOQUE_LER')) then
    raise exception 'Ação não permitida' using errcode='PT403';
  end if;

  if p_dados ? 'estado' then
    estado := erp_private.estoque_texto(p_dados->'estado',1,10);
    if p_dados->'revisao' <> 'null'::jsonb then
      revisao := erp_private.estoque_id(p_dados->'revisao');
    end if;
    revisao := erp_private.estoque_periodo_transicionar(
      p_unidade,v_mes,estado,revisao,erp_private.estoque_texto(p_dados->'motivo',3,500)
    );
  else
    select e.id,e.estado into revisao,estado from erp_private.estoque_periodo_evento e
      where e.unidade_id=p_unidade and e.mes=v_mes order by e.id desc limit 1;
  end if;

  return jsonb_build_object('mes',v_mes,'estado',coalesce(estado,'ABERTO'),'revisao',revisao::text,
    'fechar',fechar,'reabrir',reabrir);
end;
$$;

alter function erp_private.estoque_periodo_operacao(bigint,jsonb) owner to erp_stock_writer;
revoke create on schema erp_private from erp_stock_writer;
revoke all on function erp_private.estoque_periodo_operacao(bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp_private.estoque_periodo_operacao(bigint,jsonb) to authenticated;

create function erp.estoque_periodo_operacao(p_unidade bigint,p_dados jsonb)
returns jsonb language sql volatile security invoker set search_path='' as $$
  select erp_private.estoque_periodo_operacao(p_unidade,p_dados)
$$;
revoke all on function erp.estoque_periodo_operacao(bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function erp.estoque_periodo_operacao(bigint,jsonb) to authenticated;

revoke erp_stock_writer from current_user;
commit;
