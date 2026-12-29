-- =====================================================================
-- Controle de Alteração Salarial — schema do Supabase (projeto NOVO)
-- Execute no painel do Supabase: SQL Editor > New query > Run.
-- Banco que já existe: use o migracao.sql, NÃO este arquivo.
-- Depois de rodar: crie o usuário administrador@gcv.com em
-- Authentication > Users (ele vira o master) e publique a Edge
-- Function "usuarios" (veja o MIGRACAO.md).
-- =====================================================================

create table fazendas (
  id    bigint generated always as identity primary key,
  nome  text not null unique,
  ativo boolean not null default true
);

-- Tipos de valor = as "colunas" em reais. 'Salário final' é calculado
-- na tela (registro + demais colunas); ele existe aqui só para a ordem.
create table tipos (
  nome  text primary key,
  ordem integer not null default 0,
  ativo boolean not null default true
);

create table funcionarios (
  id         bigint generated always as identity primary key,
  fazenda_id bigint not null references fazendas(id),
  matricula  text,
  nome       text not null default '',
  funcao     text,
  admissao   date,
  ativo      boolean not null default true,
  unique (fazenda_id, matricula)
);
create index on funcionarios (fazenda_id);

create table valores (
  funcionario_id bigint  not null references funcionarios(id),
  ano            integer not null check (ano between 2000 and 2100),
  tipo           text    not null references tipos(nome) on update cascade,
  valor          numeric(12,2) not null,
  ativo          boolean not null default true,
  atualizado_em  timestamptz not null default now(),
  primary key (funcionario_id, ano, tipo)
);

create function set_atualizado_em() returns trigger language plpgsql as $$
begin new.atualizado_em = now(); return new; end $$;

create trigger valores_atualizado before update on valores
  for each row execute function set_atualizado_em();

alter table fazendas     enable row level security;
alter table tipos        enable row level security;
alter table funcionarios enable row level security;
alter table valores      enable row level security;

insert into fazendas (nome) values
  ('AÇUDE'),('ESTÂNCIA VITÓRIA'),('FUMAL'),('PANORAMA'),('PINHAL'),('SANTA CLARA'),('SANTA MARTA'),
  ('SANTA RITA'),('SANTA VITÓRIA'),('SÃO JOSÉ'),('SANTA LUZIA'),('SANTA LUZIA II'),('UNIÃO');

insert into tipos (nome, ordem) values
  ('Salário registro',1),('Salário final',2),('Insalubridade',3),('Periculosidade',4),('Prêmio',5),
  ('Domingos / dobras',6),('Horas intinere',7),('DSR intinere',8),('Noturno',9),('Ajuda',10),('Bonificação',11);

-- Perfis, políticas de segurança e proibição de DELETE:
-- ---------------------------------------------------------------------
-- 2. Perfis de usuário
-- ---------------------------------------------------------------------
create table if not exists perfis (
  id         uuid primary key references auth.users(id) on delete restrict,
  email      text not null unique,
  nome       text not null default '',
  papel      text not null default 'usuario' check (papel in ('master', 'usuario')),
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);

-- Cria perfil para quem já existe no Authentication.
-- administrador@gcv.com vira master; os demais, usuário comum.
-- Rodar de novo NÃO reativa quem foi inativado.
insert into perfis (id, email, nome, papel)
select u.id, lower(u.email), coalesce(u.raw_user_meta_data ->> 'nome', ''),
       case when lower(u.email) = 'administrador@gcv.com' then 'master' else 'usuario' end
from auth.users u
where u.email is not null
on conflict (id) do update
  set email = excluded.email,
      papel = case when excluded.email = 'administrador@gcv.com' then 'master' else perfis.papel end;

-- Usuário novo criado no Authentication (pela aba Usuários ou pelo painel)
-- ganha perfil sozinho.
create or replace function public.criar_perfil_novo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, email, nome, papel)
  values (new.id, lower(new.email), coalesce(new.raw_user_meta_data ->> 'nome', ''),
          case when lower(new.email) = 'administrador@gcv.com' then 'master' else 'usuario' end)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario
  after insert on auth.users
  for each row execute function public.criar_perfil_novo_usuario();

-- ---------------------------------------------------------------------
-- 3. Funções de apoio para as políticas (RLS)
-- ---------------------------------------------------------------------
create or replace function public.meu_perfil_ativo()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid() and ativo);
$$;

create or replace function public.sou_master()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis
                 where id = auth.uid() and ativo and papel = 'master'
                   and email = 'administrador@gcv.com');
$$;

-- ---------------------------------------------------------------------
-- 4. Políticas: troca o "todo autenticado faz tudo" por regras novas
-- ---------------------------------------------------------------------
alter table perfis enable row level security;

drop policy if exists "autenticados" on fazendas;
drop policy if exists "autenticados" on tipos;
drop policy if exists "autenticados" on funcionarios;
drop policy if exists "autenticados" on valores;
drop policy if exists "ler dados"    on fazendas;
drop policy if exists "gravar dados" on fazendas;
drop policy if exists "editar dados" on fazendas;
drop policy if exists "ler dados"    on tipos;
drop policy if exists "gravar dados" on tipos;
drop policy if exists "editar dados" on tipos;
drop policy if exists "ler dados"    on funcionarios;
drop policy if exists "gravar dados" on funcionarios;
drop policy if exists "editar dados" on funcionarios;
drop policy if exists "ler dados"    on valores;
drop policy if exists "gravar dados" on valores;
drop policy if exists "editar dados" on valores;
drop policy if exists "ver perfis"   on perfis;

-- Dados salariais: só quem tem perfil ativo lê e grava. Sem DELETE.
create policy "ler dados"    on fazendas     for select to authenticated using (public.meu_perfil_ativo());
create policy "gravar dados" on fazendas     for insert to authenticated with check (public.meu_perfil_ativo());
create policy "editar dados" on fazendas     for update to authenticated using (public.meu_perfil_ativo()) with check (public.meu_perfil_ativo());
create policy "ler dados"    on tipos        for select to authenticated using (public.meu_perfil_ativo());
create policy "gravar dados" on tipos        for insert to authenticated with check (public.meu_perfil_ativo());
create policy "editar dados" on tipos        for update to authenticated using (public.meu_perfil_ativo()) with check (public.meu_perfil_ativo());
create policy "ler dados"    on funcionarios for select to authenticated using (public.meu_perfil_ativo());
create policy "gravar dados" on funcionarios for insert to authenticated with check (public.meu_perfil_ativo());
create policy "editar dados" on funcionarios for update to authenticated using (public.meu_perfil_ativo()) with check (public.meu_perfil_ativo());
create policy "ler dados"    on valores      for select to authenticated using (public.meu_perfil_ativo());
create policy "gravar dados" on valores      for insert to authenticated with check (public.meu_perfil_ativo());
create policy "editar dados" on valores      for update to authenticated using (public.meu_perfil_ativo()) with check (public.meu_perfil_ativo());

-- Perfis: cada um vê o próprio; o master vê todos.
-- Criar/inativar usuário é só pela Edge Function "usuarios" (service_role),
-- por isso não há policy de insert/update/delete aqui para o app.
create policy "ver perfis" on perfis for select to authenticated
  using (id = auth.uid() or public.sou_master());

revoke delete on fazendas, tipos, funcionarios, valores, perfis from authenticated;
grant select, insert, update on fazendas, tipos, funcionarios, valores to authenticated;
grant select on perfis to authenticated;
grant usage, select on all sequences in schema public to authenticated;
-- A Edge Function "usuarios" roda como service_role:
grant select, insert, update on fazendas, tipos, funcionarios, valores, perfis to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------
-- 5. Trava extra: DELETE proibido nessas tabelas, venha de onde vier
--    (o SQL Editor roda como dono do banco; se um dia precisar mesmo
--     apagar algo na mão, desabilite o trigger conscientemente)
-- ---------------------------------------------------------------------
create or replace function public.proibir_delete()
returns trigger language plpgsql as $$
begin
  raise exception 'Exclusão proibida: inative o registro (ativo = false) em vez de excluir.';
end $$;

drop trigger if exists sem_delete on fazendas;
drop trigger if exists sem_delete on tipos;
drop trigger if exists sem_delete on funcionarios;
drop trigger if exists sem_delete on valores;
drop trigger if exists sem_delete on perfis;
create trigger sem_delete before delete on fazendas     for each row execute function public.proibir_delete();
create trigger sem_delete before delete on tipos        for each row execute function public.proibir_delete();
create trigger sem_delete before delete on funcionarios for each row execute function public.proibir_delete();
create trigger sem_delete before delete on valores      for each row execute function public.proibir_delete();
create trigger sem_delete before delete on perfis       for each row execute function public.proibir_delete();

