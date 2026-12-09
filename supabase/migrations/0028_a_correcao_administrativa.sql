-- =====================================================================
-- Migração 0028: a correção administrativa — sem colher assinatura de novo
-- (idempotente; rode no SQL Editor depois da 0027 — termina numa tabela)
-- =====================================================================
--
-- "Um funcionário preencheu o cliente manualmente sem puxar o nome certo e
--  outro esqueceu de colocar o equipamento; queria alterar esses documentos
--  sem excluir as assinaturas, somente para padronizar."
--
-- O ALTERAR da 0026 faz o cliente assinar de novo, porque o texto mudou. Aqui
-- é a outra porta: a CORREÇÃO, que leva as duas assinaturas da versão
-- original para a revisão nova — e diz isso no papel. Nada se apaga:
--
--   * a original fica como estava, "substituída";
--   * a revisão nova tem o mesmo número (rev. N), os dados corrigidos, a
--     nossa assinatura e a do cliente COPIADAS da original, com a data e a
--     hora em que foram colhidas (`via = 'correcao'`);
--   * `documentos_campo_correcoes` guarda quem corrigiu, quando e por quê; a
--     folha imprime "correção administrativa em … por …: <motivo>.
--     Assinaturas colhidas na versão original".
--
-- Só o escritório corrige (ADMIN, PCM, COMERCIAL, EXPEDICAO) — o técnico usa
-- o Alterar, com o cliente assinando de novo. O tipo do documento não muda
-- numa correção, e o motivo é obrigatório. Tudo numa função `security
-- definer` (`corrigir_documento_campo`): é ela que copia a assinatura do
-- cliente, o que nenhuma policy deixa fazer à mão.

-- ---------------------------------------------------------------------
-- 1. A assinatura copiada numa correção
-- ---------------------------------------------------------------------

alter table documentos_campo_assinaturas drop constraint if exists documentos_campo_assinaturas_via_check;
alter table documentos_campo_assinaturas add constraint documentos_campo_assinaturas_via_check
  check (via in ('tela', 'link', 'correcao'));

-- ---------------------------------------------------------------------
-- 2. O registro da correção — append-only, só pela função
-- ---------------------------------------------------------------------

create table if not exists documentos_campo_correcoes (
  documento_id  uuid primary key references documentos_campo (id),
  original_id   uuid not null references documentos_campo (id),
  motivo        text not null check (length(btrim(motivo)) > 0 and length(motivo) <= 300),
  corrigido_por uuid not null references auth.users (id),
  corrigido_nome text,
  corrigido_em  timestamptz not null default now()
);

alter table documentos_campo_correcoes enable row level security;

drop policy if exists documentos_campo_correcoes_select on documentos_campo_correcoes;
create policy documentos_campo_correcoes_select on documentos_campo_correcoes for select to authenticated
  using (alcanca_documento_campo(documento_id));

revoke all on documentos_campo_correcoes from anon;
revoke insert, update, delete, truncate on documentos_campo_correcoes from authenticated;
grant select on documentos_campo_correcoes to authenticated;

-- ---------------------------------------------------------------------
-- 3. Corrigir
-- ---------------------------------------------------------------------

create or replace function public.corrigir_documento_campo(p_original uuid, p_dados jsonb, p_motivo text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  o documentos_campo%rowtype;
  v_novo uuid;
begin
  if coalesce(papel_atual(), '') not in ('ADMIN', 'PCM', 'COMERCIAL', 'EXPEDICAO') then
    raise exception 'Só o escritório corrige documento assinado. O técnico usa o Alterar.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then
    raise exception 'Diga o motivo da correção.';
  end if;
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then
    raise exception 'Faltam os dados do documento.';
  end if;
  select * into o from documentos_campo where id = p_original;
  if o.id is null then raise exception 'Documento não encontrado.'; end if;
  if exists (select 1 from documentos_campo where substitui_id = o.id) then
    raise exception 'Este documento já foi alterado: corrija a revisão que vale.';
  end if;

  insert into documentos_campo (tipo, demanda_id, tecnico_id, dados, nosso_nome, nosso_cargo, nosso_documento,
                                nossa_assinatura, nosso_assinou_em, criado_por, substitui_id)
  values (o.tipo, o.demanda_id, o.tecnico_id, p_dados, o.nosso_nome, o.nosso_cargo, o.nosso_documento,
          o.nossa_assinatura, o.nosso_assinou_em, auth.uid(), o.id)
  returning id into v_novo;

  -- A assinatura do cliente que valia na original vem junto, com a hora dela.
  insert into documentos_campo_assinaturas (documento_id, nome, cargo, documento, assinatura, assinou_em, via, registrado_por)
  select v_novo, a.nome, a.cargo, a.documento, a.assinatura, a.assinou_em, 'correcao', auth.uid()
    from documentos_campo_assinaturas a
   where a.documento_id = o.id
     and not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id)
   order by a.id desc
   limit 1;

  insert into documentos_campo_correcoes (documento_id, original_id, motivo, corrigido_por, corrigido_nome)
  values (v_novo, o.id, btrim(p_motivo), auth.uid(), (select nome from perfis where id = auth.uid()));

  return v_novo;
end;
$$;

revoke all on function public.corrigir_documento_campo(uuid, jsonb, text) from public, anon;
grant execute on function public.corrigir_documento_campo(uuid, jsonb, text) to authenticated;

-- ---------------------------------------------------------------------
-- 4. A view da tela ganha a correção — colunas novas no FIM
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
  -- ── 0028 ──
  c.motivo as correcao_motivo,
  c.corrigido_nome as correcao_por,
  c.corrigido_em as correcao_em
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
) l on true;

grant select on v_documentos_campo to authenticated;

-- O link mostra a nota da correção no papel do cliente também.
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
    'correcao_motivo', c.motivo, 'correcao_por', c.corrigido_nome, 'correcao_em', c.corrigido_em)
  from documentos_campo d
  left join documentos_campo o on o.id = d.origem_id
  left join documentos_campo_correcoes c on c.documento_id = d.id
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

-- ---------------------------------------------------------------------
-- 5. Conferência — quatro linhas, todas em `✓ ok`.
-- ---------------------------------------------------------------------
select conferencia, resultado from (
  select 1 as ordem, 'a assinatura aceita a cópia da correção' as conferencia,
         case when exists (select 1 from pg_constraint
                            where conrelid = 'public.documentos_campo_assinaturas'::regclass
                              and conname = 'documentos_campo_assinaturas_via_check'
                              and pg_get_constraintdef(oid) like '%correcao%')
              then '✓ ok' else '!! a assinatura ainda recusa a correção' end as resultado
  union all
  select 2, 'a correção se registra só pela função',
         case when exists (select 1 from pg_tables where schemaname = 'public'
                            and tablename = 'documentos_campo_correcoes' and rowsecurity)
               and not has_table_privilege('authenticated', 'public.documentos_campo_correcoes', 'INSERT')
               and to_regprocedure('public.corrigir_documento_campo(uuid, jsonb, text)') is not null
              then '✓ ok' else '!! faltou a tabela, a trava ou a função' end
  union all
  select 3, 'a view traz a correção no fim',
         case when exists (select 1 from information_schema.columns where table_schema = 'public'
                            and table_name = 'v_documentos_campo' and column_name = 'correcao_motivo')
              then '✓ ok' else '!! a view não tem a correção' end
  union all
  select 4, 'o anon não corrige',
         case when not has_function_privilege('anon', 'public.corrigir_documento_campo(uuid, jsonb, text)', 'EXECUTE')
              then '✓ ok' else '!! o anon alcança a correção' end
) c
order by ordem;
