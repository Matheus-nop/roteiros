-- =====================================================================
-- Migração 0032: o contrato de locação em PDF, assinado no aplicativo
-- (idempotente; rode no SQL Editor depois da 0031 — termina numa tabela)
-- =====================================================================
--
-- "Conseguiria colocar o contrato para pegar assinatura nesse documento e
--  aparecer nos locais corretos? Dando a opção de selecionar qual quer: o
--  comprovante ou o contrato."
--
-- O contrato vem do CRM em PDF. O aplicativo guarda o PDF como veio e, ao
-- mostrar, imprimir ou gerar o PDF, põe as assinaturas nos lugares dele (a
-- linha da locadora e a da locatária, o nome e o CPF, as rubricas) e soma uma
-- página com o registro das assinaturas. As assinaturas são as mesmas de
-- todo documento (nossa no documento, a do cliente na tabela de assinaturas):
-- o que é novo é só o PDF.
--
--   1. o tipo CONTRATO no documento e no rascunho;
--   2. documentos_campo_pdfs — o PDF, append-only (não se edita nem se apaga);
--   3. pdf_id no documento e no rascunho, e o contrato não nasce sem PDF;
--   4. a view e o link do cliente trazem o PDF (o link no fim, como coluna nova);
--   5. a correção administrativa não vale para o contrato — corrigir é mexer
--      nos dados do papel, e aqui o papel é o PDF: muda-se com Alterar.

-- ---------------------------------------------------------------------
-- 1. O tipo
-- ---------------------------------------------------------------------
alter table documentos_campo drop constraint if exists documentos_campo_tipo_check;
alter table documentos_campo add constraint documentos_campo_tipo_check
  check (tipo in ('DEVOLUCAO', 'MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_LOCACAO', 'TROCA',
                  'ENTRADA_MANUTENCAO', 'ENTREGA_POS_MANUTENCAO', 'CONTRATO'));

alter table documentos_campo_rascunhos drop constraint if exists documentos_campo_rascunhos_tipo_check;
alter table documentos_campo_rascunhos add constraint documentos_campo_rascunhos_tipo_check
  check (tipo in ('DEVOLUCAO', 'MANUTENCAO_LOCAL', 'RETIRADA_MANUTENCAO', 'ENTREGA_LOCACAO', 'TROCA',
                  'ENTRADA_MANUTENCAO', 'ENTREGA_POS_MANUTENCAO', 'CONTRATO'));

-- ---------------------------------------------------------------------
-- 2. O PDF
-- ---------------------------------------------------------------------
-- Em base64 numa coluna, e não no Storage: o cliente abre o contrato pelo
-- link SEM login, e a função do link entrega o PDF junto do resto — sem
-- bucket público nem URL assinada. São poucos contratos de ~300 KB.
create table if not exists documentos_campo_pdfs (
  id          uuid primary key default gen_random_uuid(),
  nome        text,
  -- "JVBER" é o "%PDF-" em base64: o que não começa assim não é PDF.
  pdf         text not null check (left(pdf, 5) = 'JVBER' and length(pdf) <= 14000000),
  -- O SHA-256 do PDF como veio, para a página do registro.
  sha256      text,
  criado_por  uuid not null default auth.uid() references auth.users (id),
  criado_em   timestamptz not null default now()
);

-- O documento e o rascunho apontam para ele (antes da policy, que olha a coluna).
alter table documentos_campo add column if not exists pdf_id uuid references documentos_campo_pdfs (id);
alter table documentos_campo_rascunhos add column if not exists pdf_id uuid references documentos_campo_pdfs (id);

alter table documentos_campo_pdfs enable row level security;

-- Ler: o escritório lê todos; o técnico, o que ele mesmo subiu e o dos
-- documentos e rascunhos que ele alcança (a RLS deles decide — a subconsulta
-- roda com a policy de quem pergunta).
drop policy if exists documentos_campo_pdfs_select on documentos_campo_pdfs;
create policy documentos_campo_pdfs_select on documentos_campo_pdfs for select to authenticated
  using (
    (select papel_atual()) is not null
    and ((select papel_atual()) <> 'TECNICO'
         or criado_por = (select auth.uid())
         or exists (select 1 from documentos_campo d where d.pdf_id = documentos_campo_pdfs.id)
         or exists (select 1 from documentos_campo_rascunhos r where r.pdf_id = documentos_campo_pdfs.id))
  );

drop policy if exists documentos_campo_pdfs_insert on documentos_campo_pdfs;
create policy documentos_campo_pdfs_insert on documentos_campo_pdfs for insert to authenticated
  with check (criado_por = auth.uid() and papel_atual() is not null);

-- Sem policy de update nem de delete: o PDF assinado não muda.
revoke all on documentos_campo_pdfs from anon;
grant select, insert on documentos_campo_pdfs to authenticated;

-- ---------------------------------------------------------------------
-- 3. O contrato não nasce sem PDF
-- ---------------------------------------------------------------------

alter table documentos_campo drop constraint if exists documentos_campo_contrato_tem_pdf;
alter table documentos_campo add constraint documentos_campo_contrato_tem_pdf
  check (tipo <> 'CONTRATO' or pdf_id is not null);

-- ---------------------------------------------------------------------
-- 4. A view e o link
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
  -- ── 0032 ──
  d.pdf_id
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
    -- ── 0032: o contrato que o cliente vai assinar, como veio do CRM ──
    'pdf_id', d.pdf_id,
    'pdf', p.pdf,
    'pdf_sha256', p.sha256,
    'cliente_via', a.via)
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

-- ---------------------------------------------------------------------
-- 5. A correção administrativa não vale para o contrato
-- ---------------------------------------------------------------------
create or replace function public.corrigir_documento_campo(p_original uuid, p_dados jsonb, p_motivo text, p_tipo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  o documentos_campo%rowtype;
  v_tipo text;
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
  v_tipo := coalesce(nullif(btrim(coalesce(p_tipo, '')), ''), o.tipo);
  -- ── 0032 ── O contrato é o PDF: corrigir os dados não muda o que foi assinado.
  if o.tipo = 'CONTRATO' or v_tipo = 'CONTRATO' then
    raise exception 'O contrato não se corrige sem assinatura: o que foi assinado é o PDF. Use o Alterar, com o PDF certo.';
  end if;

  insert into documentos_campo (tipo, demanda_id, tecnico_id, dados, nosso_nome, nosso_cargo, nosso_documento,
                                nossa_assinatura, nosso_assinou_em, criado_por, substitui_id)
  values (v_tipo, o.demanda_id, o.tecnico_id, p_dados, o.nosso_nome, o.nosso_cargo, o.nosso_documento,
          o.nossa_assinatura, o.nosso_assinou_em, auth.uid(), o.id)
  returning id into v_novo;

  insert into documentos_campo_assinaturas (documento_id, nome, cargo, documento, assinatura, assinou_em, via, registrado_por)
  select v_novo, a.nome, a.cargo, a.documento, a.assinatura, a.assinou_em, 'correcao', auth.uid()
    from documentos_campo_assinaturas a
   where a.documento_id = o.id
     and not exists (select 1 from documentos_campo_assinatura_retiradas r where r.assinatura_id = a.id)
   order by a.id desc
   limit 1;

  insert into documentos_campo_correcoes (documento_id, original_id, motivo, corrigido_por, corrigido_nome, tipo_anterior)
  values (v_novo, o.id, btrim(p_motivo), auth.uid(), (select nome from perfis where id = auth.uid()),
          case when v_tipo <> o.tipo then o.tipo end);

  return v_novo;
end;
$$;

revoke all on function public.corrigir_documento_campo(uuid, jsonb, text, text) from public, anon;
grant execute on function public.corrigir_documento_campo(uuid, jsonb, text, text) to authenticated;

notify pgrst, 'reload schema';

-- Conferência — quatro linhas, todas em `✓ ok`.
select conferencia, resultado from (
  select 1 as ordem, 'o documento e o rascunho aceitam o tipo CONTRATO' as conferencia,
         case when (select count(*) from pg_constraint
                     where conname in ('documentos_campo_tipo_check', 'documentos_campo_rascunhos_tipo_check')
                       and pg_get_constraintdef(oid) like '%CONTRATO%') = 2
              then '✓ ok' else '!! um dos dois ainda recusa o contrato' end as resultado
  union all
  select 2, 'o PDF tem tabela própria, com RLS e sem update nem delete',
         case when exists (select 1 from pg_class where relname = 'documentos_campo_pdfs' and relrowsecurity)
               and not exists (select 1 from pg_policies where tablename = 'documentos_campo_pdfs' and cmd in ('UPDATE', 'DELETE', 'ALL'))
              then '✓ ok' else '!! falta a tabela, a RLS, ou sobrou policy de mudar' end
  union all
  select 3, 'o documento e o rascunho apontam para o PDF',
         case when (select count(*) from information_schema.columns where table_schema = 'public'
                     and table_name in ('documentos_campo', 'documentos_campo_rascunhos', 'v_documentos_campo')
                     and column_name = 'pdf_id') = 3
              then '✓ ok' else '!! falta pdf_id em algum lugar' end
  union all
  select 4, 'o link do cliente entrega o PDF',
         case when pg_get_functiondef('public.documento_pelo_link(uuid)'::regprocedure) like '%documentos_campo_pdfs%'
              then '✓ ok' else '!! o link ainda não traz o PDF' end
) c
order by ordem;
