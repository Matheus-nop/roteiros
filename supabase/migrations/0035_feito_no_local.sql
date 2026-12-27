-- =====================================================================
-- Migração 0035: o feito no local — o que o técnico fez a mais na parada
-- (idempotente; rode no SQL Editor depois da 0034 — termina numa tabela)
-- =====================================================================
--
-- "A carga do roteiro está com 10 itens, mas ele precisou abrir 5 que não
--  estão no roteiro. Que ele possa digitar num chat ou selecionar direto o que
--  fez, ou eu copiar e colar do Sisloc — e já incluir direto no roteiro como
--  concluído, para sempre entender a carga real de cada técnico e, com o
--  tempo, poder fazer avaliação de desempenho."
--
-- Na parada do Meu roteiro, "+ Fiz a mais aqui": o técnico escolhe da lista
-- (outra demanda aberta do mesmo cliente), escreve uma linha por equipamento,
-- ou o escritório cola a consulta de OMs do Sisloc. Cada um vira demanda
-- CONCLUÍDA no roteiro daquele técnico e dia, na mesma parada:
--   * a demanda aberta que já existia é concluída (não nasce outra);
--   * a que não existia nasce já concluída, com origem NO_LOCAL;
--   * a mesma OM com o mesmo patrimônio já concluída é ignorada.
--
-- O técnico não insere demanda nem pega a de outro pela RLS de sempre — e
-- isso não muda. O lançamento entra só pela função `lancar_feito_no_local`
-- (security definer), que confere: o técnico lança no PRÓPRIO roteiro, de
-- hoje ou de ontem, numa parada que existe nele; o escritório (ADMIN, PCM)
-- lança para qualquer técnico e dia.
--
-- E fica registrado (`feitos_no_local`): quem lançou, quando, como, e o
-- texto que ele escreveu. O desempenho só conta o que o PCM conferiu
-- (`feitos_no_local_conferencias`, append-only, a última manda) — a
-- situação não é coluna: sai da view `v_feitos_no_local`.

create table if not exists feitos_no_local (
  id             bigserial primary key,
  demanda_id     uuid not null references demandas (id),
  tecnico_id     uuid not null references tecnicos (id),
  data           date not null,
  via            text not null check (via in ('lista', 'texto', 'sisloc')),
  -- A demanda já existia (aberta) e foi concluída aqui, ou nasceu aqui.
  ja_existia     boolean not null,
  texto_original text,
  lancado_por    uuid not null default auth.uid() references auth.users (id),
  lancado_em     timestamptz not null default now()
);

create index if not exists feitos_no_local_por_dia on feitos_no_local (data, tecnico_id);
create unique index if not exists feitos_no_local_uma_vez on feitos_no_local (demanda_id);

create table if not exists feitos_no_local_conferencias (
  id            bigserial primary key,
  feito_id      bigint not null references feitos_no_local (id),
  aceito        boolean not null,
  motivo        text,
  conferido_por uuid not null default auth.uid() references auth.users (id),
  conferido_em  timestamptz not null default now(),
  -- Recusar pede o motivo: é o que o técnico vai ler.
  check (aceito or length(btrim(coalesce(motivo, ''))) >= 3)
);

create index if not exists feitos_no_local_conferencias_por_feito on feitos_no_local_conferencias (feito_id, id desc);

alter table feitos_no_local enable row level security;
alter table feitos_no_local_conferencias enable row level security;

-- Ler: o escritório lê todos; o técnico, os dele.
drop policy if exists feitos_no_local_select on feitos_no_local;
create policy feitos_no_local_select on feitos_no_local for select to authenticated
  using (
    case when (select papel_atual()) = 'TECNICO' then tecnico_id is not distinct from (select tecnico_atual())
         else (select papel_atual()) is not null end
  );

drop policy if exists feitos_no_local_conferencias_select on feitos_no_local_conferencias;
create policy feitos_no_local_conferencias_select on feitos_no_local_conferencias for select to authenticated
  using (exists (select 1 from feitos_no_local f where f.id = feito_id));

-- Conferir: ADMIN e PCM, em nome de quem confere.
drop policy if exists feitos_no_local_conferencias_insert on feitos_no_local_conferencias;
create policy feitos_no_local_conferencias_insert on feitos_no_local_conferencias for insert to authenticated
  with check (conferido_por = auth.uid() and papel_atual() in ('ADMIN', 'PCM'));

-- Sem policy de insert em feitos_no_local: só a função grava. Sem update nem
-- delete em nenhuma das duas.
revoke all on feitos_no_local, feitos_no_local_conferencias from anon;
grant select on feitos_no_local to authenticated;
grant select, insert on feitos_no_local_conferencias to authenticated;
grant usage on sequence feitos_no_local_conferencias_id_seq to authenticated;

create or replace view v_feitos_no_local
with (security_invoker = true) as
select
  f.id, f.demanda_id, f.tecnico_id, f.data, f.via, f.ja_existia, f.texto_original,
  f.lancado_por, p.nome as lancado_por_nome, f.lancado_em,
  d.om, d.cliente_nome, d.local, d.tipo, d.equipamento_nome, d.patrimonio, d.quantidade, d.status, d.finalizado_em,
  case when c.id is null then 'a_conferir' when c.aceito then 'aceito' else 'recusado' end as situacao,
  c.motivo as conferencia_motivo, pc.nome as conferido_por_nome, c.conferido_em
from feitos_no_local f
join demandas d on d.id = f.demanda_id
left join perfis p on p.id = f.lancado_por
left join lateral (
  select x.* from feitos_no_local_conferencias x where x.feito_id = f.id order by x.id desc limit 1
) c on true
left join perfis pc on pc.id = c.conferido_por;

grant select on v_feitos_no_local to authenticated;

-- ---------------------------------------------------------------------
-- O lançamento
-- ---------------------------------------------------------------------
-- p_existentes: ids de demandas abertas que ele concluiu ali.
-- p_novos: [{om, patrimonio, equipamento, tipo, quantidade}], o que não existia.
-- Devolve {concluidas, criadas, ignoradas}.
create or replace function public.lancar_feito_no_local(
  p_tecnico uuid, p_data date, p_cliente text, p_local text, p_via text, p_texto text,
  p_existentes uuid[], p_novos jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_papel text := papel_atual();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_ancora demandas%rowtype;
  v_veiculo text;
  v_ordem int;
  v_id uuid;
  v_d demandas%rowtype;
  v_n jsonb;
  v_tipo text;
  v_concluidas int := 0;
  v_criadas int := 0;
  v_ignoradas int := 0;
begin
  if v_papel is null or v_papel not in ('TECNICO', 'ADMIN', 'PCM') then
    raise exception 'Só o técnico (no roteiro dele) e o PCM lançam o feito no local.' using errcode = '42501';
  end if;
  if v_papel = 'TECNICO' then
    if p_tecnico is distinct from tecnico_atual() then
      raise exception 'O técnico lança só no próprio roteiro.' using errcode = '42501';
    end if;
    if p_data not between v_hoje - 1 and v_hoje then
      raise exception 'O técnico lança o feito no local de hoje ou de ontem; o resto, o PCM.' using errcode = '42501';
    end if;
  end if;
  if p_via not in ('lista', 'texto', 'sisloc') then raise exception 'Via desconhecida: %.', p_via; end if;
  if nullif(btrim(coalesce(p_cliente, '')), '') is null then raise exception 'Falta o cliente da parada.'; end if;

  -- A parada no roteiro do técnico naquele dia: o técnico só lança nela.
  select * into v_ancora from demandas
   where tecnico_id = p_tecnico and data_planejada = p_data
     and upper(btrim(coalesce(cliente_nome, ''))) = upper(btrim(p_cliente))
     and upper(btrim(coalesce(local, ''))) = upper(btrim(coalesce(p_local, '')))
   order by ordem_parada nulls last, numero
   limit 1;
  if v_ancora.id is null and v_papel = 'TECNICO' then
    raise exception 'Esta parada não está no seu roteiro de %.', to_char(p_data, 'DD/MM');
  end if;

  v_veiculo := coalesce(
    (select veiculo from demandas where tecnico_id = p_tecnico and data_planejada = p_data and veiculo is not null limit 1),
    (select veiculo_padrao from tecnicos where id = p_tecnico));
  v_ordem := coalesce(v_ancora.ordem_parada,
    (select coalesce(max(ordem_parada), 0) + 10 from demandas where tecnico_id = p_tecnico and data_planejada = p_data));

  -- 1. As abertas que ele concluiu ali.
  foreach v_id in array coalesce(p_existentes, '{}') loop
    select * into v_d from demandas where id = v_id for update;
    if v_d.id is null then raise exception 'Demanda não encontrada.'; end if;
    if v_d.status in ('FINALIZADO', 'CANCELADO') then v_ignoradas := v_ignoradas + 1; continue; end if;
    if upper(btrim(coalesce(v_d.cliente_nome, ''))) <> upper(btrim(p_cliente)) then
      raise exception 'A demanda % é de outro cliente.', v_d.numero;
    end if;
    if v_d.tecnico_id is not null and v_d.tecnico_id <> p_tecnico
       and v_d.data_planejada = p_data and v_d.status in ('ROTEIRIZADO', 'AGUARDANDO_SAIDA', 'EM_DESLOCAMENTO') then
      raise exception 'A demanda % está no roteiro de outro técnico hoje.', v_d.numero;
    end if;
    update demandas
       set tecnico_id = p_tecnico, veiculo = coalesce(v_veiculo, veiculo), data_planejada = p_data,
           ordem_parada = v_ordem, status = 'FINALIZADO', finalizado_em = now()
     where id = v_d.id;
    insert into feitos_no_local (demanda_id, tecnico_id, data, via, ja_existia, texto_original)
    values (v_d.id, p_tecnico, p_data, p_via, true, nullif(btrim(coalesce(p_texto, '')), ''))
    on conflict (demanda_id) do nothing;
    v_concluidas := v_concluidas + 1;
  end loop;

  -- 2. O que não existia: nasce concluída — a não ser que já exista.
  for v_n in select * from jsonb_array_elements(coalesce(p_novos, '[]')) loop
    v_tipo := coalesce(nullif(btrim(v_n->>'tipo'), ''), 'MANUTENÇÃO');
    -- A mesma OM com o mesmo patrimônio (ou equipamento) para este cliente.
    select * into v_d from demandas
     where upper(btrim(coalesce(cliente_nome, ''))) = upper(btrim(p_cliente))
       and nullif(btrim(v_n->>'om'), '') is not null and btrim(coalesce(om, '')) = btrim(v_n->>'om')
       and (case when nullif(btrim(v_n->>'patrimonio'), '') is not null
                 then upper(btrim(coalesce(patrimonio, ''))) = upper(btrim(v_n->>'patrimonio'))
                 else upper(btrim(coalesce(equipamento_nome, ''))) = upper(btrim(coalesce(v_n->>'equipamento', ''))) end)
     order by (status = 'FINALIZADO') desc, numero desc
     limit 1;
    if v_d.id is not null and v_d.status = 'FINALIZADO' then
      v_ignoradas := v_ignoradas + 1;
      continue;
    end if;
    if v_d.id is not null and v_d.status <> 'CANCELADO' then
      update demandas
         set tecnico_id = p_tecnico, veiculo = coalesce(v_veiculo, veiculo), data_planejada = p_data,
             ordem_parada = v_ordem, status = 'FINALIZADO', finalizado_em = now()
       where id = v_d.id;
      insert into feitos_no_local (demanda_id, tecnico_id, data, via, ja_existia, texto_original)
      values (v_d.id, p_tecnico, p_data, p_via, true, nullif(btrim(coalesce(p_texto, '')), ''))
      on conflict (demanda_id) do nothing;
      v_concluidas := v_concluidas + 1;
      continue;
    end if;
    insert into demandas (om, cliente_id, cliente_nome, local, tipo, equipamento_nome, patrimonio, quantidade,
                          tecnico_id, veiculo, data_abertura, data_planejada, ordem_parada, status, finalizado_em,
                          origem, created_by)
    values (nullif(btrim(v_n->>'om'), ''), v_ancora.cliente_id, coalesce(v_ancora.cliente_nome, upper(btrim(p_cliente))),
            coalesce(v_ancora.local, nullif(upper(btrim(coalesce(p_local, ''))), '')), v_tipo,
            nullif(upper(btrim(coalesce(v_n->>'equipamento', ''))), ''), nullif(upper(btrim(coalesce(v_n->>'patrimonio', ''))), ''),
            greatest(1, coalesce((v_n->>'quantidade')::numeric, 1)),
            p_tecnico, v_veiculo, p_data, p_data, v_ordem, 'FINALIZADO', now(),
            'NO_LOCAL', auth.uid())
    returning id into v_id;
    insert into feitos_no_local (demanda_id, tecnico_id, data, via, ja_existia, texto_original)
    values (v_id, p_tecnico, p_data, p_via, false, nullif(btrim(coalesce(p_texto, '')), ''));
    v_criadas := v_criadas + 1;
  end loop;

  return jsonb_build_object('concluidas', v_concluidas, 'criadas', v_criadas, 'ignoradas', v_ignoradas);
end;
$$;

revoke all on function public.lancar_feito_no_local(uuid, date, text, text, text, text, uuid[], jsonb) from public, anon;
grant execute on function public.lancar_feito_no_local(uuid, date, text, text, text, text, uuid[], jsonb) to authenticated;

notify pgrst, 'reload schema';

-- Conferência — quatro linhas, todas em `✓ ok`.
select conferencia, resultado from (
  select 1 as ordem, 'o feito no local e a conferência têm tabela, com RLS' as conferencia,
         case when (select count(*) from pg_class where relname in ('feitos_no_local', 'feitos_no_local_conferencias') and relrowsecurity) = 2
              then '✓ ok' else '!! falta tabela ou RLS' end as resultado
  union all
  select 2, 'o feito no local só entra pela função (sem policy de insert)',
         case when not exists (select 1 from pg_policies where tablename = 'feitos_no_local' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL'))
              then '✓ ok' else '!! sobrou policy de escrever' end
  union all
  select 3, 'a conferência é registro (sem update nem delete)',
         case when not exists (select 1 from pg_policies where tablename = 'feitos_no_local_conferencias' and cmd in ('UPDATE', 'DELETE', 'ALL'))
              then '✓ ok' else '!! sobrou policy de mudar' end
  union all
  select 4, 'a função do lançamento existe',
         case when to_regprocedure('public.lancar_feito_no_local(uuid, date, text, text, text, text, uuid[], jsonb)') is not null
              then '✓ ok' else '!! falta a função' end
) c
order by ordem;
