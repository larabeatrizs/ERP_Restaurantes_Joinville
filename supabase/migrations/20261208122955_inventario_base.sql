begin;

create table erp.inventario (
  id bigint generated always as identity primary key,
  unidade_id bigint not null references erp.unidade(id),
  data_corte date not null,
  escopo text not null,
  categoria_id bigint references erp.categoria(id),
  camara_id bigint,
  contagem_cega boolean not null,
  aberto_por uuid not null references erp.usuario(id),
  aberto_em timestamptz not null default now(),
  referencia_em timestamptz not null,
  revisao bigint not null default 1 check (revisao > 0),
  unique (unidade_id,id),
  foreign key (unidade_id,camara_id) references erp.camara(unidade_id,id),
  check (
    (escopo='GERAL' and categoria_id is null and camara_id is null)
    or (escopo='CATEGORIA' and categoria_id is not null and camara_id is null)
    or (escopo='CAMARA' and categoria_id is null and camara_id is not null)
  )
);
create index inventario_camara_idx on erp.inventario(unidade_id,camara_id);
create index inventario_categoria_idx on erp.inventario(categoria_id);
create index inventario_autor_idx on erp.inventario(aberto_por);

create table erp.inventario_item (
  unidade_id bigint not null,
  inventario_id bigint not null,
  lote_id bigint not null,
  camara_id bigint not null,
  quantidade_referencia numeric(18,6) not null check (quantidade_referencia >= 0),
  valor_unitario_referencia numeric(18,6) not null check (valor_unitario_referencia >= 0),
  quantidade_contada numeric(18,6) check (quantidade_contada >= 0),
  contado_por uuid references erp.usuario(id),
  contado_em timestamptz,
  primary key (unidade_id,inventario_id,lote_id,camara_id),
  foreign key (unidade_id,inventario_id) references erp.inventario(unidade_id,id),
  foreign key (unidade_id,lote_id) references erp.lote(unidade_id,id),
  foreign key (unidade_id,camara_id) references erp.camara(unidade_id,id),
  check (
    (quantidade_contada is null and contado_por is null and contado_em is null)
    or (quantidade_contada is not null and contado_por is not null and contado_em is not null)
  )
);
create index inventario_item_lote_idx on erp.inventario_item(unidade_id,lote_id);
create index inventario_item_camara_idx on erp.inventario_item(unidade_id,camara_id);
create index inventario_item_autor_idx on erp.inventario_item(contado_por);

alter table erp.inventario enable row level security;
alter table erp.inventario_item enable row level security;
revoke all on erp.inventario,erp.inventario_item from public,anon,authenticated,service_role;
revoke all on sequence erp.inventario_id_seq from public,anon,authenticated,service_role;

commit;
