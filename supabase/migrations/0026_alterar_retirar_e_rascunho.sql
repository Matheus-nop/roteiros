-- =====================================================================
-- Migração 0026: alterar o documento, retirar a assinatura e o rascunho
-- (idempotente; rode no SQL Editor depois da 0023 — termina numa tabela)
-- =====================================================================
--
-- "Me dá a opção de alterar o documento depois de fechado, excluir assinatura
--  e coletar de novo, ou começar no PC, pré-salvar e terminar no celular."
--
-- Três coisas, e a regra da 0023 continua: o que foi ASSINADO não se apaga.
--
-- 1. ALTERAR é fazer a REVISÃO: um documento novo que `substitui_id` o de
--    antes, com o mesmo número e "rev. 1" (`origem_id` aponta para o primeiro
--    da linhagem, posto por gatilho). O de antes fica, marcado "substituído",
--    e não aceita mais assinatura. Um documento só se substitui uma vez — a
--    revisão viva é sempre uma só. O texto mudou: o cliente assina de novo.
--
-- 2. RETIRAR A ASSINATURA do cliente é uma linha em
--    `documentos_campo_assinatura_retiradas`, com o motivo. A assinatura
--    continua guardada (é o que foi assinado); deixa de valer, e o documento
--    volta a "esperando o cliente" — na tela ou pelo mesmo link.
--
-- 3. O RASCUNHO (`documentos_campo_rascunhos`) é o documento ainda sem
--    assinatura: começa no PC, termina no celular. Esse SIM se edita e se
--    apaga — não é documento, é o formulário pela metade. Quem vê: quem
--    criou, o técnico a quem foi passado e o escritório.

-- ---------------------------------------------------------------------
-- 1. A revisão
-- ---------------------------------------------------------------------

alter table documentos_campo add column if not exists substitui_id uuid references documentos_campo (id);
alter table documentos_campo add column if not exists origem_id uuid references documentos_campo (id);

-- Um documento só se substitui uma vez.
create unique index if not exists documentos_campo_substitui_uma_vez
  on documentos_campo (substitui_id) where substitui_id is not null;

-- A origem é a do substituído (ou ele mesmo): não se confia no que a tela manda.
create or replace function public.documento_campo_origem()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.substitui_id is null then
    new.origem_id := null;
  else
    select coalesce(d.origem_id, d.id) into new.origem_id from documentos_campo d where d.id = new.substitui_id;
  end if;
  return new;
end;
$$;

drop trigger if exists documento_campo_origem on documentos_campo;
create trigger documento_campo_origem before insert on documentos_campo
  for each row execute function public.documento_campo_origem();

-- Política que lê a própria tabela entra em recursão ("infinite recursion
-- detected in policy"). Por isso as duas perguntas são funções `security
-- definer`, que respondem pela regra do técnico sem passar pela RLS:
--   alcanca_documento_campo   o técnico alcança só os dele; o escritório, todos;
--   documento_campo_aceita_assinatura   não foi substituído nem tem uma valendo.
create or replace function public.alcanca_documento_campo(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from documentos_campo d
     where d.id = p_id
       and case when papel_atual() = 'TECNICO' then d.tecnico_id is not distinct from tecnico_atual()
                else papel_atual() is not null end)
$$;

create or replace function public.documento_campo_aceita_assinatura(p_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  return not exists (select 1 from documentos_campo s where s.substitui_id = p_id)
     and not exists (select 1 from documentos_campo_assinaturas a
                      where a.documento_id = p_id
                        and not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id));
end;
$$;

revoke all on function public.documento_campo_aceita_assinatura(uuid) from public, anon;
grant execute on function public.documento_campo_aceita_assinatura(uuid) to authenticated;
revoke all on function public.alcanca_documento_campo(uuid) from public, anon;
grant execute on function public.alcanca_documento_campo(uuid) to authenticated;

-- Substituir só o que se alcança.
drop policy if exists documentos_campo_insert on documentos_campo;
create policy documentos_campo_insert on documentos_campo for insert to authenticated
  with check (
    criado_por = auth.uid()
    and case when papel_atual() = 'TECNICO'
             then tecnico_id is not distinct from tecnico_atual()
             else papel_atual() is not null
        end
    and (substitui_id is null or alcanca_documento_campo(substitui_id))
  );

-- ---------------------------------------------------------------------
-- 2. A assinatura do cliente: várias por documento, uma valendo
-- ---------------------------------------------------------------------
-- A 0023 tinha o documento como chave (uma assinatura por documento, para
-- sempre). Agora a chave é o `id`, e "a que vale" é a última não retirada.

alter table documentos_campo_assinaturas add column if not exists id bigint generated always as identity;

do $$ begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.documentos_campo_assinaturas'::regclass
                    and contype = 'p' and pg_get_constraintdef(oid) = 'PRIMARY KEY (id)') then
    alter table documentos_campo_assinaturas drop constraint if exists documentos_campo_assinaturas_pkey;
    alter table documentos_campo_assinaturas add constraint documentos_campo_assinaturas_pkey primary key (id);
  end if;
end $$;

create index if not exists documentos_campo_assinaturas_do_documento
  on documentos_campo_assinaturas (documento_id, id desc);

create table if not exists documentos_campo_assinatura_retiradas (
  id            bigint generated always as identity primary key,
  assinatura_id bigint not null unique references documentos_campo_assinaturas (id),
  motivo        text not null check (length(btrim(motivo)) > 0 and length(motivo) <= 300),
  retirada_por  uuid not null default auth.uid() references auth.users (id),
  retirada_em   timestamptz not null default now()
);

alter table documentos_campo_assinatura_retiradas enable row level security;

-- A assinatura que vale agora, de cada documento.
create or replace view v_documentos_campo_assinatura_valida
with (security_invoker = true) as
select distinct on (a.documento_id) a.*
from documentos_campo_assinaturas a
where not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id)
order by a.documento_id, a.id desc;

-- Na tela: só se o documento não tem assinatura valendo nem foi substituído.
drop policy if exists documentos_campo_assinaturas_insert on documentos_campo_assinaturas;
create policy documentos_campo_assinaturas_insert on documentos_campo_assinaturas for insert to authenticated
  with check (
    via = 'tela'
    and registrado_por = auth.uid()
    and papel_atual() is not null
    and alcanca_documento_campo(documento_id)
    and documento_campo_aceita_assinatura(documento_id)
  );

-- Retirar: quem alcança o documento, em nome dele, uma vez por assinatura.
drop policy if exists documentos_campo_assinatura_retiradas_select on documentos_campo_assinatura_retiradas;
create policy documentos_campo_assinatura_retiradas_select on documentos_campo_assinatura_retiradas for select to authenticated
  using (exists (select 1 from documentos_campo_assinaturas a where a.id = assinatura_id));

drop policy if exists documentos_campo_assinatura_retiradas_insert on documentos_campo_assinatura_retiradas;
create policy documentos_campo_assinatura_retiradas_insert on documentos_campo_assinatura_retiradas for insert to authenticated
  with check (
    retirada_por = auth.uid()
    and papel_atual() is not null
    and exists (select 1 from documentos_campo_assinaturas a where a.id = assinatura_id)
  );

revoke all on documentos_campo_assinatura_retiradas from anon;
revoke update, delete, truncate on documentos_campo_assinatura_retiradas from authenticated;
grant select, insert on documentos_campo_assinatura_retiradas to authenticated;
revoke all on v_documentos_campo_assinatura_valida from anon;
grant select on v_documentos_campo_assinatura_valida to authenticated;

-- ---------------------------------------------------------------------
-- 3. A view da tela: a assinatura que vale, e a revisão — colunas novas no FIM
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
  case when l.lancado then l.observacao end as lancado_observacao,
  -- ── 0026 ──
  d.substitui_id,
  d.origem_id,
  coalesce(o.numero, d.numero) as numero_base,
  case when d.origem_id is null then 0
       else (select count(*) from documentos_campo x where x.origem_id = d.origem_id and x.numero <= d.numero)::int
  end as revisao,
  s.id as substituido_por_id,
  (select count(*) from documentos_campo_assinaturas a2
    join documentos_campo_assinatura_retiradas r2 on r2.assinatura_id = a2.id
   where a2.documento_id = d.id)::int as assinaturas_retiradas
from documentos_campo d
left join v_documentos_campo_assinatura_valida a on a.documento_id = d.id
left join documentos_campo o on o.id = d.origem_id
left join documentos_campo s on s.substitui_id = d.id
left join lateral (
  select x.lancado, x.lancado_em, x.observacao
    from documentos_campo_lancamentos x
   where x.documento_id = d.id
   order by x.id desc
   limit 1
) l on true;

grant select on v_documentos_campo to authenticated;

-- ---------------------------------------------------------------------
-- 4. O link: a assinatura que vale, a revisão, e não assina o substituído
-- ---------------------------------------------------------------------

create or replace function public.documento_pelo_link(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'numero', coalesce(o.numero, d.numero), 'revisao',
      case when d.origem_id is null then 0
           else (select count(*) from documentos_campo x where x.origem_id = d.origem_id and x.numero <= d.numero) end,
    'tipo', d.tipo, 'dados', d.dados,
    'nosso_nome', d.nosso_nome, 'nosso_cargo', d.nosso_cargo, 'nosso_documento', d.nosso_documento,
    'nossa_assinatura', d.nossa_assinatura, 'nosso_assinou_em', d.nosso_assinou_em,
    'criado_em', d.criado_em,
    'vence_em', d.criado_em + interval '15 days',
    'substituido', exists (select 1 from documentos_campo s where s.substitui_id = d.id),
    'cliente_nome', a.nome, 'cliente_cargo', a.cargo, 'cliente_documento', a.documento,
    'cliente_assinatura', a.assinatura, 'cliente_assinou_em', a.assinou_em)
  from documentos_campo d
  left join documentos_campo o on o.id = d.origem_id
  left join lateral (
    select a.* from documentos_campo_assinaturas a
     where a.documento_id = d.id
       and not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id)
     order by a.id desc limit 1
  ) a on true
  where d.link_token = p_token
$$;

create or replace function public.assinar_documento_pelo_link(
  p_token uuid, p_nome text, p_cargo text, p_documento text, p_assinatura text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_criado timestamptz;
begin
  select id, criado_em into v_id, v_criado from documentos_campo where link_token = p_token;
  if v_id is null then raise exception 'Link inválido.'; end if;
  if exists (select 1 from documentos_campo where substitui_id = v_id) then
    raise exception 'Este documento foi alterado. Peça o link da versão nova.';
  end if;
  if v_criado < now() - interval '15 days' then raise exception 'Este link venceu. Peça um novo documento.'; end if;
  if exists (select 1 from documentos_campo_assinaturas a where a.documento_id = v_id
               and not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id)) then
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

-- ---------------------------------------------------------------------
-- 5. O rascunho — este se edita e se apaga
-- ---------------------------------------------------------------------

create table if not exists documentos_campo_rascunhos (
  id            uuid primary key default gen_random_uuid(),
  tipo          text not null check (tipo in
                  ('DEVOLUCAO', 'MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_LOCACAO')),
  demanda_id    uuid references demandas (id) on delete set null,
  -- O técnico que vai terminar (no celular). Nulo: fica com quem criou e o escritório.
  tecnico_id    uuid references tecnicos (id),
  -- Rascunho de uma alteração: o documento que a revisão vai substituir.
  substitui_id  uuid references documentos_campo (id),
  dados         jsonb not null,
  criado_por    uuid not null default auth.uid() references auth.users (id),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

alter table documentos_campo_rascunhos enable row level security;

drop policy if exists documentos_campo_rascunhos_todos on documentos_campo_rascunhos;
create policy documentos_campo_rascunhos_todos on documentos_campo_rascunhos for all to authenticated
  using (
    case when (select papel_atual()) = 'TECNICO'
         then criado_por = (select auth.uid()) or tecnico_id is not distinct from (select tecnico_atual())
         else (select papel_atual()) is not null
    end
  )
  with check (
    case when papel_atual() = 'TECNICO'
         then (criado_por = auth.uid() or tecnico_id is not distinct from tecnico_atual())
              and (tecnico_id is null or tecnico_id = tecnico_atual())
         else papel_atual() is not null
    end
  );

revoke all on documentos_campo_rascunhos from anon;
grant select, insert, update, delete on documentos_campo_rascunhos to authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- 6. Conferência — rodar até aqui devolve uma tabela de cinco linhas, todas
--    em `✓ ok`. `Success. No rows returned` quer dizer que a colagem não
--    chegou ao fim.
-- ---------------------------------------------------------------------
select conferencia, resultado from (
  select 1 as ordem, 'a revisão: substitui uma vez só, com a origem por gatilho' as conferencia,
         case when to_regclass('public.documentos_campo_substitui_uma_vez') is not null
               and exists (select 1 from pg_trigger where tgname = 'documento_campo_origem')
              then '✓ ok' else '!! faltou o índice ou o gatilho da revisão' end as resultado
  union all
  select 2, 'a assinatura tem id próprio e se retira com motivo',
         case when exists (select 1 from pg_constraint
                            where conrelid = 'public.documentos_campo_assinaturas'::regclass
                              and contype = 'p' and pg_get_constraintdef(oid) = 'PRIMARY KEY (id)')
               and exists (select 1 from pg_tables where schemaname = 'public'
                            and tablename = 'documentos_campo_assinatura_retiradas' and rowsecurity)
              then '✓ ok' else '!! a assinatura não mudou de chave ou falta a retirada' end
  union all
  select 3, 'assinatura e retirada continuam sem update nem delete',
         case when not has_table_privilege('authenticated', 'public.documentos_campo_assinaturas', 'DELETE')
               and not has_table_privilege('authenticated', 'public.documentos_campo_assinatura_retiradas', 'DELETE')
               and not has_table_privilege('authenticated', 'public.documentos_campo_assinatura_retiradas', 'UPDATE')
               and not has_table_privilege('authenticated', 'public.documentos_campo', 'DELETE')
              then '✓ ok' else '!! existe porta de apagar o assinado' end
  union all
  select 4, 'a view traz a revisão no fim e roda como quem chama',
         case when exists (select 1 from information_schema.columns where table_schema = 'public'
                            and table_name = 'v_documentos_campo' and column_name = 'assinaturas_retiradas')
               and (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
                     where n.nspname = 'public'
                       and c.relname in ('v_documentos_campo', 'v_documentos_campo_assinatura_valida')
                       and c.reloptions::text like '%security_invoker=true%') = 2
              then '✓ ok' else '!! a view não está como devia' end
  union all
  select 5, 'o rascunho, com RLS',
         case when exists (select 1 from pg_tables where schemaname = 'public'
                            and tablename = 'documentos_campo_rascunhos' and rowsecurity)
              then '✓ ok' else '!! faltou o rascunho' end
) c
order by ordem;
