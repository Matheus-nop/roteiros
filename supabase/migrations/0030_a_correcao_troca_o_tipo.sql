-- =====================================================================
-- Migração 0030: a correção administrativa também troca o tipo
-- (idempotente; rode no SQL Editor depois da 0029 — termina numa tabela)
-- =====================================================================
--
-- "Consigo mudar o tipo preenchido pelo funcionário? Ele colocou entrega de
--  locação, mas era entrega após manutenção — sem apagar assinatura."
--
-- A correção da 0028 travava o tipo. Agora ela aceita o tipo certo
-- (`p_tipo`), com as mesmas regras: só o escritório, motivo obrigatório, as
-- duas assinaturas copiadas da original e a original guardada como estava.
-- Trocar o tipo troca a DECLARAÇÃO que o cliente assinou — então a correção
-- guarda o tipo de antes (`tipo_anterior`) e o papel diz, na nota, "tipo
-- corrigido de … para …".
--
-- A função ganha um parâmetro: a de três some antes (duas com padrão seriam
-- "function is not unique" para o PostgREST), e a de quatro nasce no lugar.

alter table documentos_campo_correcoes add column if not exists tipo_anterior text;

drop function if exists public.corrigir_documento_campo(uuid, jsonb, text);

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
  -- O tipo que não veio é o de antes; o que veio passa pelo check da tabela.
  v_tipo := coalesce(nullif(btrim(coalesce(p_tipo, '')), ''), o.tipo);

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

-- A view e o link ganham o tipo de antes — no FIM.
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
  -- ── 0030 ──
  c.tipo_anterior as correcao_tipo_anterior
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
    'correcao_tipo_anterior', c.tipo_anterior)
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

-- Conferência — três linhas, todas em `✓ ok`.
select conferencia, resultado from (
  select 1 as ordem, 'a correção aceita o tipo, e a de três parâmetros saiu' as conferencia,
         case when to_regprocedure('public.corrigir_documento_campo(uuid, jsonb, text, text)') is not null
               and to_regprocedure('public.corrigir_documento_campo(uuid, jsonb, text)') is null
              then '✓ ok' else '!! a função não é a de quatro parâmetros' end as resultado
  union all
  select 2, 'a correção guarda o tipo de antes, e a view o mostra',
         case when exists (select 1 from information_schema.columns where table_schema = 'public'
                            and table_name = 'documentos_campo_correcoes' and column_name = 'tipo_anterior')
               and exists (select 1 from information_schema.columns where table_schema = 'public'
                            and table_name = 'v_documentos_campo' and column_name = 'correcao_tipo_anterior')
              then '✓ ok' else '!! faltou a coluna do tipo de antes' end
  union all
  select 3, 'o anon não corrige',
         case when not has_function_privilege('anon', 'public.corrigir_documento_campo(uuid, jsonb, text, text)', 'EXECUTE')
              then '✓ ok' else '!! o anon alcança a correção' end
) c
order by ordem;
