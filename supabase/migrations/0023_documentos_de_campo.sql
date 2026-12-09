-- =====================================================================
-- Migração 0023: os documentos de campo — quando o Sisloc está fora do ar
-- (idempotente; rode no SQL Editor — termina numa tabela)
-- =====================================================================
--
-- "Quando o Sisloc estiver fora do ar, os técnicos precisam ter documentos
--  parametrizados de manutenção no local, retirada para manutenção, devolução
--  e entrega de locação, para coletar a assinatura do cliente e não fazer
--  nada sem documentação, nem no papel."
--
-- Quatro documentos, com a cara dos comprovantes do Sisloc, preenchidos a
-- partir do card do roteiro (ou do zero, no computador do comercial) e com
-- DUAS ASSINATURAS: a nossa (técnico ou quem emitiu, na tela) e a do cliente —
-- na tela, com o dedo, ou POR LINK, que o cliente abre no celular dele sem
-- login. Cada documento leva o número próprio (APP-000123) e o aviso de que
-- foi gerado pelo aplicativo, em contingência do Sisloc.
--
-- O documento assinado NÃO SE EDITA NEM SE APAGA — é o que o cliente assinou.
-- Errou: faz outro. E o escritório registra, numa segunda tabela também
-- append-only, que ele foi lançado no Sisloc quando o sistema voltou.
--
-- As assinaturas são PNG em `data:` (texto), uns 10 a 40 KB cada: cabe na
-- linha, e o documento se reimprime sem depender de bucket nenhum.
--
-- Quem lê e grava: o técnico, só os documentos DELE; os outros papéis, todos.
-- Lançar no Sisloc: ADMIN, PCM, COMERCIAL e EXPEDIÇÃO.
--
-- O LINK: cada documento nasce com um `link_token` (uuid aleatório). Quem tem
-- o link vê AQUELE documento e assina UMA vez, pelas duas funções `security
-- definer` do fim — o anon não alcança tabela nenhuma. O link vale 15 dias.

-- ---------------------------------------------------------------------
-- 1. O documento, com a nossa assinatura
-- ---------------------------------------------------------------------

create table if not exists documentos_campo (
  id               uuid primary key default gen_random_uuid(),
  numero           bigint generated always as identity unique,
  tipo             text not null check (tipo in
                     ('DEVOLUCAO', 'MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_LOCACAO')),
  -- O card de onde nasceu. Nulo no documento avulso (sem card no roteiro).
  demanda_id       uuid references demandas (id) on delete set null,
  -- O técnico, quando é ele quem emite. Nulo quando é o escritório.
  tecnico_id       uuid references tecnicos (id),
  -- Cliente, endereço, OM/ficha, equipamentos, relato… — o miolo do papel.
  dados            jsonb not null,
  -- Quem assinou pela casa (o técnico ou quem emitiu no escritório).
  nosso_nome       text not null check (length(btrim(nosso_nome)) > 0),
  nosso_cargo      text,
  nosso_documento  text,
  nossa_assinatura text not null check (nossa_assinatura like 'data:image/png;base64,%'),
  nosso_assinou_em timestamptz not null,
  -- O segredo do link de assinatura do cliente.
  link_token       uuid not null unique default gen_random_uuid(),
  criado_por       uuid not null default auth.uid() references auth.users (id),
  criado_em        timestamptz not null default now()
);

create index if not exists documentos_campo_por_data on documentos_campo (criado_em desc);
create index if not exists documentos_campo_por_demanda on documentos_campo (demanda_id) where demanda_id is not null;

alter table documentos_campo enable row level security;

drop policy if exists documentos_campo_select on documentos_campo;
create policy documentos_campo_select on documentos_campo for select to authenticated
  using (
    case when (select papel_atual()) = 'TECNICO'
         then tecnico_id is not distinct from (select tecnico_atual())
         else (select papel_atual()) is not null
    end
  );

drop policy if exists documentos_campo_insert on documentos_campo;
create policy documentos_campo_insert on documentos_campo for insert to authenticated
  with check (
    criado_por = auth.uid()
    and case when papel_atual() = 'TECNICO'
             then tecnico_id is not distinct from tecnico_atual()
             else papel_atual() is not null
        end
  );

revoke all on documentos_campo from anon;
revoke update, delete, truncate on documentos_campo from authenticated;
grant select, insert on documentos_campo to authenticated;

-- ---------------------------------------------------------------------
-- 2. A assinatura do cliente — uma por documento, na tela ou pelo link
-- ---------------------------------------------------------------------

create table if not exists documentos_campo_assinaturas (
  documento_id   uuid primary key references documentos_campo (id),
  nome           text not null check (length(btrim(nome)) > 0),
  cargo          text,
  documento      text,
  assinatura     text not null check (assinatura like 'data:image/png;base64,%'),
  assinou_em     timestamptz not null default now(),
  via            text not null check (via in ('tela', 'link')),
  -- Quem estava com o aparelho, na tela. Nulo pelo link (o cliente não tem login).
  registrado_por uuid references auth.users (id)
);

alter table documentos_campo_assinaturas enable row level security;

-- Lê a assinatura de quem lê o documento: a subconsulta passa pela RLS dele.
drop policy if exists documentos_campo_assinaturas_select on documentos_campo_assinaturas;
create policy documentos_campo_assinaturas_select on documentos_campo_assinaturas for select to authenticated
  using (exists (select 1 from documentos_campo d where d.id = documento_id));

-- Na tela: em nome de quem está logado, e só em documento que ele alcança.
drop policy if exists documentos_campo_assinaturas_insert on documentos_campo_assinaturas;
create policy documentos_campo_assinaturas_insert on documentos_campo_assinaturas for insert to authenticated
  with check (
    via = 'tela'
    and registrado_por = auth.uid()
    and papel_atual() is not null
    and exists (select 1 from documentos_campo d where d.id = documento_id)
  );

revoke all on documentos_campo_assinaturas from anon;
revoke update, delete, truncate on documentos_campo_assinaturas from authenticated;
grant select, insert on documentos_campo_assinaturas to authenticated;

-- ---------------------------------------------------------------------
-- 3. Lançado no Sisloc — append-only, a última linha manda
-- ---------------------------------------------------------------------

create table if not exists documentos_campo_lancamentos (
  id            bigint generated always as identity primary key,
  documento_id  uuid not null references documentos_campo (id),
  -- false desfaz ("não foi lançado, marquei errado").
  lancado       boolean not null default true,
  observacao    text check (observacao is null or length(observacao) <= 500),
  lancado_por   uuid not null default auth.uid() references auth.users (id),
  lancado_em    timestamptz not null default now()
);

create index if not exists documentos_campo_lancamentos_por_doc
  on documentos_campo_lancamentos (documento_id, id desc);

alter table documentos_campo_lancamentos enable row level security;

drop policy if exists documentos_campo_lancamentos_select on documentos_campo_lancamentos;
create policy documentos_campo_lancamentos_select on documentos_campo_lancamentos for select to authenticated
  using ((select papel_atual()) is not null);

drop policy if exists documentos_campo_lancamentos_insert on documentos_campo_lancamentos;
create policy documentos_campo_lancamentos_insert on documentos_campo_lancamentos for insert to authenticated
  with check (
    lancado_por = auth.uid()
    and papel_atual() in ('ADMIN', 'PCM', 'COMERCIAL', 'EXPEDICAO')
  );

revoke all on documentos_campo_lancamentos from anon;
revoke update, delete, truncate on documentos_campo_lancamentos from authenticated;
grant select, insert on documentos_campo_lancamentos to authenticated;

-- ---------------------------------------------------------------------
-- 4. O que a tela lê: o documento, a assinatura do cliente e o lançamento
-- ---------------------------------------------------------------------

create or replace view v_documentos_campo
with (security_invoker = true) as
select
  d.id, d.numero, d.tipo, d.demanda_id, d.tecnico_id, d.dados,
  d.nosso_nome, d.nosso_cargo, d.nosso_documento, d.nossa_assinatura, d.nosso_assinou_em,
  d.link_token, d.criado_por, d.criado_em,
  a.nome as cliente_nome, a.cargo as cliente_cargo, a.documento as cliente_documento,
  a.assinatura as cliente_assinatura, a.assinou_em as cliente_assinou_em, a.via as cliente_via,
  coalesce(l.lancado, false) as lancado_no_sisloc,
  case when l.lancado then l.lancado_em end as lancado_em,
  case when l.lancado then l.observacao end as lancado_observacao
from documentos_campo d
left join documentos_campo_assinaturas a on a.documento_id = d.id
left join lateral (
  select x.lancado, x.lancado_em, x.observacao
    from documentos_campo_lancamentos x
   where x.documento_id = d.id
   order by x.id desc
   limit 1
) l on true;

revoke all on v_documentos_campo from anon;
grant select on v_documentos_campo to authenticated;

-- ---------------------------------------------------------------------
-- 5. O link: ver e assinar, sem login, só aquele documento e uma vez
-- ---------------------------------------------------------------------

create or replace function public.documento_pelo_link(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'numero', d.numero, 'tipo', d.tipo, 'dados', d.dados,
    'nosso_nome', d.nosso_nome, 'nosso_cargo', d.nosso_cargo, 'nosso_documento', d.nosso_documento,
    'nossa_assinatura', d.nossa_assinatura, 'nosso_assinou_em', d.nosso_assinou_em,
    'criado_em', d.criado_em,
    'vence_em', d.criado_em + interval '15 days',
    'cliente_nome', a.nome, 'cliente_cargo', a.cargo, 'cliente_documento', a.documento,
    'cliente_assinatura', a.assinatura, 'cliente_assinou_em', a.assinou_em)
  from documentos_campo d
  left join documentos_campo_assinaturas a on a.documento_id = d.id
  where d.link_token = p_token
$$;

create or replace function public.assinar_documento_pelo_link(
  p_token uuid, p_nome text, p_cargo text, p_documento text, p_assinatura text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_criado timestamptz;
begin
  select id, criado_em into v_id, v_criado from documentos_campo where link_token = p_token;
  if v_id is null then raise exception 'Link inválido.'; end if;
  if v_criado < now() - interval '15 days' then raise exception 'Este link venceu. Peça um novo documento.'; end if;
  if exists (select 1 from documentos_campo_assinaturas where documento_id = v_id) then
    raise exception 'Este documento já foi assinado.';
  end if;
  if length(coalesce(p_assinatura, '')) > 400000 then raise exception 'Assinatura grande demais.'; end if;
  insert into documentos_campo_assinaturas (documento_id, nome, cargo, documento, assinatura, via)
  values (v_id, btrim(p_nome), nullif(btrim(p_cargo), ''), nullif(btrim(p_documento), ''), p_assinatura, 'link');
end;
$$;

revoke all on function public.documento_pelo_link(uuid) from public;
revoke all on function public.assinar_documento_pelo_link(uuid, text, text, text, text) from public;
grant execute on function public.documento_pelo_link(uuid) to anon, authenticated;
grant execute on function public.assinar_documento_pelo_link(uuid, text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- 6. Conferência — rodar até aqui devolve uma tabela de seis linhas, todas
--    em `✓ ok`. `Success. No rows returned` quer dizer que a colagem não
--    chegou ao fim.
-- ---------------------------------------------------------------------
select conferencia, resultado from (
  select 1 as ordem, 'as três tabelas, com RLS' as conferencia,
         case when (select count(*) from pg_tables where schemaname = 'public'
                     and tablename in ('documentos_campo', 'documentos_campo_assinaturas', 'documentos_campo_lancamentos')
                     and rowsecurity) = 3
              then '✓ ok' else '!! faltou uma tabela ou a RLS' end as resultado
  union all
  select 2, 'documento assinado não se edita nem se apaga',
         case when not exists (select 1 from unnest(array['documentos_campo', 'documentos_campo_assinaturas',
                                                          'documentos_campo_lancamentos']) t
                                where has_table_privilege('authenticated', 'public.' || t, 'UPDATE')
                                   or has_table_privilege('authenticated', 'public.' || t, 'DELETE'))
               and not exists (select 1 from pg_policies where schemaname = 'public'
                                and tablename like 'documentos_campo%'
                                and cmd in ('UPDATE', 'DELETE', 'ALL'))
              then '✓ ok' else '!! existe porta de escrita' end
  union all
  select 3, 'o técnico só alcança os documentos dele',
         case when exists (select 1 from pg_policies where schemaname = 'public'
                            and tablename = 'documentos_campo' and cmd = 'INSERT'
                            and with_check like '%tecnico_atual()%' and with_check like '%auth.uid()%')
               and exists (select 1 from pg_policies where schemaname = 'public'
                            and tablename = 'documentos_campo' and cmd = 'SELECT'
                            and qual like '%tecnico_atual()%')
              then '✓ ok' else '!! a policy do técnico não está lá' end
  union all
  select 4, 'só o escritório marca lançado no Sisloc',
         case when exists (select 1 from pg_policies where schemaname = 'public'
                            and tablename = 'documentos_campo_lancamentos' and cmd = 'INSERT'
                            and with_check like '%ADMIN%' and with_check not like '%TECNICO%')
              then '✓ ok' else '!! a policy do lançamento não é a do escritório' end
  union all
  select 5, 'a view roda como quem chama',
         case when exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                            where n.nspname = 'public' and c.relname = 'v_documentos_campo'
                              and c.reloptions::text like '%security_invoker=true%')
              then '✓ ok' else '!! a view roda como dono' end
  union all
  select 6, 'o link: o anon assina pela função e não lê tabela',
         case when has_function_privilege('anon', 'public.assinar_documento_pelo_link(uuid, text, text, text, text)', 'EXECUTE')
               and has_function_privilege('anon', 'public.documento_pelo_link(uuid)', 'EXECUTE')
               and not has_table_privilege('anon', 'public.documentos_campo', 'SELECT')
               and not has_table_privilege('anon', 'public.documentos_campo_assinaturas', 'INSERT')
              then '✓ ok' else '!! o link não está como devia' end
) c
order by ordem;
