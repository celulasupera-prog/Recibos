begin;

-- Uma base compartilhada entre as contas autorizadas do Emissor Jaguar.
create table if not exists public.adiantamentos_lote_acessos (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists public.adiantamentos_lote (
  id integer primary key check (id = 1),
  versao integer not null default 0 check (versao >= 0),
  atualizado_em timestamptz not null default now(),
  dados jsonb not null default '{"companies":[],"periods":{},"issued":{}}'::jsonb,
  constraint adiantamentos_lote_dados_validos check (
    jsonb_typeof(dados) = 'object'
    and (jsonb_typeof(dados -> 'companies') = 'array') is true
    and (jsonb_typeof(dados -> 'periods') = 'object') is true
    and (jsonb_typeof(dados -> 'issued') = 'object') is true
  )
);

insert into public.adiantamentos_lote (id) values (1)
on conflict (id) do nothing;

alter table public.adiantamentos_lote_acessos enable row level security;
alter table public.adiantamentos_lote enable row level security;

revoke all on table public.adiantamentos_lote_acessos from public, anon, authenticated;
revoke all on table public.adiantamentos_lote from public, anon, authenticated;
grant select (user_id) on public.adiantamentos_lote_acessos to authenticated;
grant select (id, dados, versao) on public.adiantamentos_lote to authenticated;
grant update (dados) on public.adiantamentos_lote to authenticated;

drop policy if exists adiantamentos_proprio_acesso on public.adiantamentos_lote_acessos;
create policy adiantamentos_proprio_acesso
  on public.adiantamentos_lote_acessos for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists adiantamentos_leitura_equipe on public.adiantamentos_lote;
create policy adiantamentos_leitura_equipe
  on public.adiantamentos_lote for select to authenticated
  using (exists (
    select 1 from public.adiantamentos_lote_acessos
    where user_id = (select auth.uid())
  ));

drop policy if exists adiantamentos_edicao_equipe on public.adiantamentos_lote;
create policy adiantamentos_edicao_equipe
  on public.adiantamentos_lote for update to authenticated
  using (exists (
    select 1 from public.adiantamentos_lote_acessos
    where user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.adiantamentos_lote_acessos
    where user_id = (select auth.uid())
  ));

create or replace function public.adiantamentos_lote_revisar()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.versao := old.versao + 1;
  new.atualizado_em := pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists adiantamentos_lote_revisar on public.adiantamentos_lote;
create trigger adiantamentos_lote_revisar
before update of dados on public.adiantamentos_lote
for each row execute function public.adiantamentos_lote_revisar();

revoke execute on function public.adiantamentos_lote_revisar() from public, anon, authenticated;
notify pgrst, 'reload schema';

commit;
