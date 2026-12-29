-- Correção: a Edge Function "usuarios" roda como service_role e precisa
-- de permissão nas tabelas (projetos novos do Supabase não concedem
-- isso automaticamente). Rode no SQL Editor do Supabase.
grant select, insert, update on public.perfis to service_role;
grant select, insert, update on public.fazendas, public.tipos,
  public.funcionarios, public.valores to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Conferência: deve listar as permissões do service_role em perfis
select grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'perfis' and grantee = 'service_role'
order by privilege_type;
