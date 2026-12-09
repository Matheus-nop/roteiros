-- =====================================================================
-- Migração 0033: excluir o documento aberto por engano
-- (idempotente; rode no SQL Editor depois da 0032 — termina numa tabela)
-- =====================================================================
--
-- "Preciso ter a opção de excluir um documento, assim como no chamado, em
--  caso de abertura incorreta."
--
-- O chamado é rascunho e se apaga de verdade. O documento não: ele tem
-- número e pode ter assinatura de cliente — apagar seria sumir com o que o
-- cliente assinou. Então excluir é um REGISTRO (documentos_campo_exclusoes,
-- append-only): quem, quando e por quê. O documento sai das listas, o link
-- deixa de assinar, e o número fica com o buraco explicado. O último
-- registro manda: excluir de novo com `excluido = false` desfaz.
--
-- Quem exclui: o escritório, qualquer um; o técnico, o dele que o cliente
-- ainda não assinou — o que já tem assinatura do cliente é assunto do
-- escritório.

create table if not exists documentos_campo_exclusoes (
  id            bigserial primary key,
  documento_id  uuid not null references documentos_campo (id),
  -- false é o "desfazer": o documento volta.
  excluido      boolean not null default true,
  motivo        text not null check (length(btrim(motivo)) between 3 and 300),
  excluido_por  uuid not null default auth.uid() references auth.users (id),
  excluido_nome text,
  excluido_em   timestamptz not null default now()
);

create index if not exists documentos_campo_exclusoes_por_documento on documentos_campo_exclusoes (documento_id, id desc);

-- Está excluído agora? (o último registro). Security definer: a assinatura
-- pelo link é anônima, e a policy da assinatura na tela não pode depender da
-- RLS desta tabela.
create or replace function public.documento_campo_excluido(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select e.excluido from documentos_campo_exclusoes e
                    where e.documento_id = p_id order by e.id desc limit 1), false)
$$;

revoke all on function public.documento_campo_excluido(uuid) from public, anon;
grant execute on function public.documento_campo_excluido(uuid) to authenticated;

-- O cliente assinou e a assinatura vale?
create or replace function public.documento_campo_assinado(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from documentos_campo_assinaturas a
                  where a.documento_id = p_id
                    and not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id))
$$;

revoke all on function public.documento_campo_assinado(uuid) from public, anon;
grant execute on function public.documento_campo_assinado(uuid) to authenticated;

alter table documentos_campo_exclusoes enable row level security;

drop policy if exists documentos_campo_exclusoes_select on documentos_campo_exclusoes;
create policy documentos_campo_exclusoes_select on documentos_campo_exclusoes for select to authenticated
  using ((select papel_atual()) is not null and alcanca_documento_campo(documento_id));

drop policy if exists documentos_campo_exclusoes_insert on documentos_campo_exclusoes;
create policy documentos_campo_exclusoes_insert on documentos_campo_exclusoes for insert to authenticated
  with check (
    excluido_por = auth.uid()
    and alcanca_documento_campo(documento_id)
    and (papel_atual() in ('ADMIN', 'PCM', 'COMERCIAL', 'EXPEDICAO')
         or (papel_atual() = 'TECNICO' and not documento_campo_assinado(documento_id)))
  );

-- Sem update nem delete: a exclusão também é registro.
revoke all on documentos_campo_exclusoes from anon;
grant select, insert on documentos_campo_exclusoes to authenticated;
grant usage on sequence documentos_campo_exclusoes_id_seq to authenticated;

-- ---------------------------------------------------------------------
-- O excluído não aceita assinatura: nem na tela, nem pelo link
-- ---------------------------------------------------------------------
create or replace function public.documento_campo_aceita_assinatura(p_id uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  return not exists (select 1 from documentos_campo s where s.substitui_id = p_id)
     and not exists (select 1 from documentos_campo_assinaturas a
                      where a.documento_id = p_id
                        and not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id))
     -- ── 0033 ──
     and not documento_campo_excluido(p_id);
end;
$$;

revoke all on function public.documento_campo_aceita_assinatura(uuid) from public, anon;
grant execute on function public.documento_campo_aceita_assinatura(uuid) to authenticated;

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
  -- ── 0033 ──
  if documento_campo_excluido(v_id) then
    raise exception 'Este documento foi excluído pela Nova Opção e não vale mais.';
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

revoke all on function public.assinar_documento_pelo_link(uuid, text, text, text, text) from public;
grant execute on function public.assinar_documento_pelo_link(uuid, text, text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------
-- A view e o link dizem se está excluído — as colunas no FIM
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
  d.substitui_id,
  d.origem_id,
  coalesce(o.numero, d.numero) as numero_base,
  case when d.origem_id is null then 0
       else (select count(*) from documentos_campo x where x.origem_id = d.origem_id and x.numero <= d.numero)::int
  end as revisao,
  s.id as substituido_por_id,
  (select count(*) from documentos_campo_assinaturas a2
    join documentos_campo_assinatura_retiradas r2 on r2.assinatura_id = a2.id
   where a2.documento_id = d.id)::int as assinaturas_retiradas,
  c.motivo as correcao_motivo,
  c.corrigido_nome as correcao_por,
  c.corrigido_em as correcao_em,
  c.tipo_anterior as correcao_tipo_anterior,
  d.pdf_id,
  -- ── 0033 ──
  case when e.excluido then e.excluido_em end as excluido_em,
  case when e.excluido then e.motivo end as excluido_motivo,
  case when e.excluido then e.excluido_nome end as excluido_por
from documentos_campo d
left join v_documentos_campo_assinatura_valida a on a.documento_id = d.id
left join documentos_campo o on o.id = d.origem_id
left join documentos_campo s on s.substitui_id = d.id
left join documentos_campo_correcoes c on c.documento_id = d.id
left join lateral (
  select x.lancado, x.lancado_em, x.observacao
    from documentos_campo_lancamentos x
   where x.documento_id = d.id
   order by x.id desc
   limit 1
) l on true
left join lateral (
  select x.excluido, x.excluido_em, x.motivo, x.excluido_nome
    from documentos_campo_exclusoes x
   where x.documento_id = d.id
   order by x.id desc
   limit 1
) e on true;

grant select on v_documentos_campo to authenticated;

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
    'cliente_assinatura', a.assinatura, 'cliente_assinou_em', a.assinou_em,
    'correcao_motivo', c.motivo, 'correcao_por', c.corrigido_nome, 'correcao_em', c.corrigido_em,
    'correcao_tipo_anterior', c.tipo_anterior,
    'pdf_id', d.pdf_id,
    'pdf', p.pdf,
    'pdf_sha256', p.sha256,
    'cliente_via', a.via,
    -- ── 0033 ──
    'excluido', documento_campo_excluido(d.id))
  from documentos_campo d
  left join documentos_campo o on o.id = d.origem_id
  left join documentos_campo_correcoes c on c.documento_id = d.id
  left join documentos_campo_pdfs p on p.id = d.pdf_id
  left join lateral (
    select a.* from documentos_campo_assinaturas a
     where a.documento_id = d.id
       and not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id)
     order by a.id desc limit 1
  ) a on true
  where d.link_token = p_token
$$;

revoke all on function public.documento_pelo_link(uuid) from public;
grant execute on function public.documento_pelo_link(uuid) to anon, authenticated;

notify pgrst, 'reload schema';

-- Conferência — quatro linhas, todas em `✓ ok`.
select conferencia, resultado from (
  select 1 as ordem, 'a exclusão é registro: RLS ligada e sem update nem delete' as conferencia,
         case when exists (select 1 from pg_class where relname = 'documentos_campo_exclusoes' and relrowsecurity)
               and not exists (select 1 from pg_policies where tablename = 'documentos_campo_exclusoes' and cmd in ('UPDATE', 'DELETE', 'ALL'))
              then '✓ ok' else '!! falta a tabela, a RLS, ou sobrou policy de mudar' end as resultado
  union all
  select 2, 'a lista sabe o que está excluído',
         case when (select count(*) from information_schema.columns where table_schema = 'public'
                     and table_name = 'v_documentos_campo' and column_name in ('excluido_em', 'excluido_motivo', 'excluido_por')) = 3
              then '✓ ok' else '!! a view não tem as colunas da exclusão' end
  union all
  select 3, 'o excluído não se assina na tela',
         case when pg_get_functiondef('public.documento_campo_aceita_assinatura(uuid)'::regprocedure) like '%documento_campo_excluido%'
              then '✓ ok' else '!! a assinatura na tela não olha a exclusão' end
  union all
  select 4, 'o excluído não se assina pelo link',
         case when pg_get_functiondef('public.assinar_documento_pelo_link(uuid,text,text,text,text)'::regprocedure) like '%documento_campo_excluido%'
              then '✓ ok' else '!! o link ainda assina o excluído' end
) c
order by ordem;
