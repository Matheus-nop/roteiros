-- =====================================================================
-- Migração 0024: o documento de campo puxa o cliente do CRM
-- (idempotente; rode no SQL Editor depois da 0023 — termina numa tabela)
-- =====================================================================
--
-- "Tem que puxar as informações dos clientes do CRM."
--
-- O CRM mora no mesmo banco, no schema `crm` (repositório `crm`): razão
-- social e CNPJ em `crm.empresas`, quem fala pela empresa em `crm.contatos`, e
-- o endereço que o comercial pôs na última proposta em `crm.cotacoes`
-- (`cliente_endereco`, da `0022` do CRM). O técnico não tem perfil no CRM — a
-- RLS de lá o barraria —, então o Roteiros lê por UMA função `security
-- definer`, com o portão do Roteiros (`papel_atual()`), que devolve só o que
-- vai no papel: razão, CNPJ, endereço, telefone e o contato principal. Nada de
-- conversa, cotação, valor ou carteira.
--
-- Dois jeitos de achar:
--   p_cliente  o cliente do card (`public.clientes.id`), que o CRM liga em
--              `crm.empresas.cliente_roteiro_id`;
--   p_busca    o que se digita (nome, razão, nome no Roteiros, CNPJ ou o
--              código do Sisloc) — pelo menos 3 letras, e no máximo 12
--              empresas por vez: é para achar uma, não para listar o CRM.
--
-- `plpgsql` e o endereço lido por `to_jsonb(c) ->> 'cliente_endereco'`: a
-- função nasce e roda mesmo que a `0022` do CRM ainda não tenha sido aplicada
-- (aí o endereço sai do bairro e da cidade da empresa).

create or replace function public.clientes_do_crm(p_busca text default null, p_cliente uuid default null)
returns table (
  empresa_id      bigint,
  nome            text,
  razao_social    text,
  documento       text,
  endereco        text,
  telefone        text,
  contato         text,
  contato_telefone text,
  codigo_sisloc   integer,
  sisloc_situacao text
)
language plpgsql stable security definer set search_path = public, crm as $$
declare
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_digitos text := regexp_replace(coalesce(p_busca, ''), '\D', '', 'g');
begin
  if papel_atual() is null then
    raise exception 'Sem acesso.' using errcode = '42501';
  end if;
  if p_cliente is null and (v_busca is null or length(v_busca) < 3) then
    return;
  end if;

  return query
  select
    e.id,
    e.nome,
    e.razao_social,
    e.documento,
    coalesce(
      (select to_jsonb(c) ->> 'cliente_endereco'
         from crm.cotacoes c
        where c.empresa_id = e.id and nullif(btrim(to_jsonb(c) ->> 'cliente_endereco'), '') is not null
        order by c.criada_em desc limit 1),
      nullif(concat_ws(' - ', nullif(btrim(e.bairro), ''), nullif(btrim(e.cidade), '')), '')),
    (select ct.telefone from crm.contatos ct
      where ct.empresa_id = e.id and ct.ativo and ct.telefone is not null
      order by ct.principal desc, ct.id limit 1),
    (select ct.nome from crm.contatos ct
      where ct.empresa_id = e.id and ct.ativo
      order by ct.principal desc, ct.id limit 1),
    (select ct.telefone from crm.contatos ct
      where ct.empresa_id = e.id and ct.ativo
      order by ct.principal desc, ct.id limit 1),
    e.codigo_sisloc,
    e.sisloc_situacao
  from crm.empresas e
  where (p_cliente is not null and e.cliente_roteiro_id = p_cliente)
     or (v_busca is not null and length(v_busca) >= 3 and (
            e.nome ilike '%' || v_busca || '%'
         or e.razao_social ilike '%' || v_busca || '%'
         or e.nome_no_roteiros ilike '%' || v_busca || '%'
         or (length(v_digitos) >= 5 and e.documento like v_digitos || '%')
         or (v_digitos <> '' and v_digitos = v_busca and e.codigo_sisloc::text = v_digitos)))
  order by (p_cliente is not null and e.cliente_roteiro_id = p_cliente) desc,
           (upper(e.nome) = upper(coalesce(v_busca, ''))) desc,
           e.nome
  limit 12;
end;
$$;

revoke all on function public.clientes_do_crm(text, uuid) from public, anon;
grant execute on function public.clientes_do_crm(text, uuid) to authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------
-- Conferência — rodar até aqui devolve uma tabela de três linhas, todas em
-- `✓ ok`. `Success. No rows returned` quer dizer que a colagem não chegou ao fim.
-- ---------------------------------------------------------------------
select conferencia, resultado from (
  select 1 as ordem, 'a função que lê o cliente do CRM existe' as conferencia,
         case when to_regprocedure('public.clientes_do_crm(text, uuid)') is not null
              then '✓ ok' else '!! faltou a função' end as resultado
  union all
  select 2, 'quem entra no Roteiros chama; o anon não',
         case when has_function_privilege('authenticated', 'public.clientes_do_crm(text, uuid)', 'EXECUTE')
               and not has_function_privilege('anon', 'public.clientes_do_crm(text, uuid)', 'EXECUTE')
              then '✓ ok' else '!! o privilégio da função não é o certo' end
  union all
  select 3, 'o CRM está no banco (crm.empresas e crm.contatos)',
         case when to_regclass('crm.empresas') is not null and to_regclass('crm.contatos') is not null
              then '✓ ok' else '!! não achei o schema do CRM' end
) c
order by ordem;
