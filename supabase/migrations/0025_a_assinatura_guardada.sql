-- =====================================================================
-- Migração 0025: a nossa assinatura fica guardada
-- (idempotente; rode no SQL Editor depois da 0023 — termina numa tabela)
-- =====================================================================
--
-- "Uma vez inclusa a assinatura própria, fica salvo."
--
-- O técnico e o comercial assinam uma vez; os documentos seguintes já saem
-- com a assinatura, o nome, o cargo e o documento dele. Guardada no banco, e
-- não no aparelho: o comercial emite do computador e do celular.
--
-- Cada um só lê e só grava a PRÓPRIA (`usuario_id = auth.uid()`). Append-only:
-- assinar de novo é uma linha nova, a última manda — e a que valeu num
-- documento continua dentro dele (`documentos_campo.nossa_assinatura`), então
-- trocar a guardada não mexe em documento nenhum. "Esquecer" é a linha com
-- `assinatura` nula.

create table if not exists assinaturas_guardadas (
  id          bigint generated always as identity primary key,
  usuario_id  uuid not null default auth.uid() references auth.users (id),
  nome        text,
  cargo       text,
  documento   text,
  -- Nula: esquecer a assinatura guardada.
  assinatura  text check (assinatura is null or assinatura like 'data:image/png;base64,%'),
  criada_em   timestamptz not null default now()
);

create index if not exists assinaturas_guardadas_do_usuario
  on assinaturas_guardadas (usuario_id, id desc);

alter table assinaturas_guardadas enable row level security;

drop policy if exists assinaturas_guardadas_select on assinaturas_guardadas;
create policy assinaturas_guardadas_select on assinaturas_guardadas for select to authenticated
  using (usuario_id = (select auth.uid()) and (select papel_atual()) is not null);

drop policy if exists assinaturas_guardadas_insert on assinaturas_guardadas;
create policy assinaturas_guardadas_insert on assinaturas_guardadas for insert to authenticated
  with check (usuario_id = auth.uid() and papel_atual() is not null);

revoke all on assinaturas_guardadas from anon;
revoke update, delete, truncate on assinaturas_guardadas from authenticated;
grant select, insert on assinaturas_guardadas to authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Conferência — rodar até aqui devolve uma tabela de três linhas, todas em
-- `✓ ok`. `Success. No rows returned` quer dizer que a colagem não chegou ao fim.
-- ---------------------------------------------------------------------
select conferencia, resultado from (
  select 1 as ordem, 'a tabela das assinaturas guardadas, com RLS' as conferencia,
         case when exists (select 1 from pg_tables where schemaname = 'public'
                            and tablename = 'assinaturas_guardadas' and rowsecurity)
              then '✓ ok' else '!! faltou a tabela ou a RLS' end as resultado
  union all
  select 2, 'cada um só lê e só grava a própria',
         case when exists (select 1 from pg_policies where schemaname = 'public'
                            and tablename = 'assinaturas_guardadas' and cmd = 'SELECT'
                            and qual like '%auth.uid()%')
               and exists (select 1 from pg_policies where schemaname = 'public'
                            and tablename = 'assinaturas_guardadas' and cmd = 'INSERT'
                            and with_check like '%auth.uid()%')
              then '✓ ok' else '!! a policy não é a da própria assinatura' end
  union all
  select 3, 'não se edita nem se apaga, e o anon não alcança',
         case when not has_table_privilege('authenticated', 'public.assinaturas_guardadas', 'UPDATE')
               and not has_table_privilege('authenticated', 'public.assinaturas_guardadas', 'DELETE')
               and not has_table_privilege('anon', 'public.assinaturas_guardadas', 'SELECT')
              then '✓ ok' else '!! existe porta que não devia' end
) c
order by ordem;
