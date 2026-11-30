begin;

grant erp_stock_writer to current_user with inherit true;

do $patch$
declare
  fonte text := pg_get_functiondef('erp_private.fornecedor_operacao(bigint,text,jsonb)'::regprocedure);
  ponto constant text := $expr$jsonb_typeof(p_dados->'agricultura_familiar')<>'boolean'$expr$;
begin
  if length(fonte) - length(replace(fonte,ponto,'')) <> length(ponto) then
    raise exception 'Ponto de validação de agricultura familiar mudou';
  end if;
  execute replace(fonte,ponto,$expr$jsonb_typeof(p_dados->'agricultura_familiar') not in ('boolean','null')$expr$);
end;
$patch$;

revoke erp_stock_writer from current_user;
commit;
