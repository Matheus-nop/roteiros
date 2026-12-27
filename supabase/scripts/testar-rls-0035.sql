-- NÃO COLE NO SQL EDITOR. Teste da 0035 num Postgres local, depois da 0035
-- aplicada. Espera-se só "OK".
--   o feito no local: o técnico conclui a aberta do cliente na parada dele,
--   cria a que não existia e ignora a repetida; não lança no roteiro de outro,
--   nem em parada que não é dele, nem de dias atrás, nem pega a demanda que
--   está no roteiro de outro técnico; não grava direto nem confere. O PCM
--   lança para qualquer técnico e confere (recusar pede motivo). O comercial
--   não lança, e sem login nada.
\set QUIET on
\pset format unaligned
\pset tuples_only on
create or replace function testar(rotulo text, sql text, esperado text) returns void language plpgsql as $$
declare deu text; n int;
begin
  begin
    execute sql;
    get diagnostics n = row_count;
    deu := case when n > 0 then 'permitido' else 'sem efeito' end;
  exception
    when insufficient_privilege then deu := 'bloqueado';
    when check_violation then deu := 'recusado';
    when others then deu := 'erro: ' || sqlerrm;
  end;
  raise notice '%  % (esperado %) → %', case when deu = esperado then 'OK    ' else 'FALHOU' end, rpad(rotulo, 56), rpad(esperado, 10), deu;
end $$;

insert into auth.users (id, email) values
  ('bbbb0035-0000-0000-0000-00000000000b', 'pcm0035@teste'),
  ('cccc0035-0000-0000-0000-00000000000c', 'tecnico0035@teste'),
  ('dddd0035-0000-0000-0000-00000000000d', 'outrotec0035@teste'),
  ('eeee0035-0000-0000-0000-00000000000e', 'comercial0035@teste')
on conflict (id) do nothing;
insert into tecnicos (id, nome, veiculo_padrao) values
  ('cccc0035-0000-0000-0000-0000000000c1', 'TECNICO 0035', 'STRADA 0035'),
  ('dddd0035-0000-0000-0000-0000000000d1', 'OUTRO TECNICO 0035', null)
on conflict (id) do nothing;
insert into perfis (id, nome, papel, tecnico_id) values
  ('bbbb0035-0000-0000-0000-00000000000b', 'PCM',       'PCM',       null),
  ('cccc0035-0000-0000-0000-00000000000c', 'Técnico',   'TECNICO',   'cccc0035-0000-0000-0000-0000000000c1'),
  ('dddd0035-0000-0000-0000-00000000000d', 'Outro',     'TECNICO',   'dddd0035-0000-0000-0000-0000000000d1'),
  ('eeee0035-0000-0000-0000-00000000000e', 'Comercial', 'COMERCIAL', null)
on conflict (id) do update set papel = excluded.papel, tecnico_id = excluded.tecnico_id;

-- O dia do técnico (gravado por fora da RLS): a parada dele, uma aberta do
-- mesmo cliente na Fila, outra aberta, uma já concluída, uma no roteiro do
-- outro técnico e uma de outro cliente.
select (now() at time zone 'America/Sao_Paulo')::date as hoje \gset
insert into demandas (id, cliente_nome, local, tipo, equipamento_nome, om, patrimonio, tecnico_id, veiculo, data_planejada, status, ordem_parada) values
  ('a0350000-0000-0000-0000-000000000001', 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'MANUTENÇÃO', 'GERADOR', 'OM-1', 'P-1', 'cccc0035-0000-0000-0000-0000000000c1', 'STRADA 0035', :'hoje', 'EM_DESLOCAMENTO', 30),
  ('a0350000-0000-0000-0000-000000000002', 'CLIENTE 0035', 'OUTRO LUGAR',        'MANUTENÇÃO', 'CORTADORA', 'OM-A', 'P-A', null, null, null, 'FILA', null),
  ('a0350000-0000-0000-0000-000000000003', 'CLIENTE 0035', 'OUTRO LUGAR',        'MANUTENÇÃO', 'MARTELO', 'OM-B', 'P-B', null, null, null, 'FILA', null),
  ('a0350000-0000-0000-0000-000000000004', 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'MANUTENÇÃO', 'PLACA', 'OM-F', 'P-F', null, null, null, 'FINALIZADO', null),
  ('a0350000-0000-0000-0000-000000000005', 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'ENTREGA', 'BOMBA', 'OM-O', 'P-O', 'dddd0035-0000-0000-0000-0000000000d1', null, :'hoje', 'EM_DESLOCAMENTO', 10),
  ('a0350000-0000-0000-0000-000000000006', 'OUTRO 0035',   'MÉIER',              'MANUTENÇÃO', 'VIBRADOR', 'OM-X', 'P-X', null, null, null, 'FILA', null);

-- O técnico, na parada dele.
set role authenticated;
set request.jwt.claim.sub = 'cccc0035-0000-0000-0000-00000000000c';
set request.jwt.claims = '{"sub":"cccc0035-0000-0000-0000-00000000000c"}';
select testar('o técnico conclui a aberta do cliente que achou na parada',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'lista', null, array['a0350000-0000-0000-0000-000000000002']::uuid[], '[]')$$, :'hoje'), 'permitido');
select testar('o técnico lança o que não existia (nasce concluída)',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'texto', 'OM-N gerador P-N', '{}', '[{"om":"OM-N","patrimonio":"P-N","equipamento":"gerador","tipo":"MANUTENÇÃO"}]')$$, :'hoje'), 'permitido');
select testar('a mesma OM e patrimônio já concluída é ignorada',
  format($$select 1 where (lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'texto', null, '{}', '[{"om":"OM-F","patrimonio":"P-F"}]')->>'ignoradas')::int = 1$$, :'hoje'), 'permitido');
select testar('o novo que já estava aberto é concluído, não duplicado',
  format($$select 1 where (lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'texto', null, '{}', '[{"om":"OM-B","patrimonio":"p-b"}]')->>'concluidas')::int = 1$$, :'hoje'), 'permitido');
select testar('o técnico não lança no roteiro de outro técnico',
  format($$select lancar_feito_no_local('dddd0035-0000-0000-0000-0000000000d1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'lista', null, '{}', '[{"om":"OM-Z"}]')$$, :'hoje'), 'bloqueado');
select testar('nem em parada que não está no roteiro dele',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'OUTRO 0035', 'MÉIER', 'lista', null, '{}', '[{"om":"OM-Z"}]')$$, :'hoje'),
  'erro: Esta parada não está no seu roteiro de ' || to_char(:'hoje'::date, 'DD/MM') || '.');
select testar('nem de dias atrás',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'lista', null, '{}', '[{"om":"OM-Z"}]')$$, (:'hoje'::date - 5)), 'bloqueado');
select testar('nem pega a demanda de outro cliente',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'lista', null, array['a0350000-0000-0000-0000-000000000006']::uuid[], '[]')$$, :'hoje'),
  'erro: A demanda ' || (select numero from demandas where id = 'a0350000-0000-0000-0000-000000000006') || ' é de outro cliente.');
reset role;
-- (a mensagem acima foi montada como dono; o número não é segredo)
set role authenticated;
select testar('nem a que está no roteiro de outro técnico hoje',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'lista', null, array['a0350000-0000-0000-0000-000000000005']::uuid[], '[]')$$, :'hoje'),
  'erro: A demanda ' || (select numero from demandas where id = 'a0350000-0000-0000-0000-000000000005') || ' está no roteiro de outro técnico hoje.');
select testar('o técnico não grava o registro direto',
  $$insert into feitos_no_local (demanda_id, tecnico_id, data, via, ja_existia) values ('a0350000-0000-0000-0000-000000000001', 'cccc0035-0000-0000-0000-0000000000c1', current_date, 'lista', true)$$, 'bloqueado');
select testar('o técnico não confere',
  $$insert into feitos_no_local_conferencias (feito_id, aceito) select id, true from feitos_no_local limit 1$$, 'bloqueado');
select testar('o técnico lê os dele',
  $$select 1 from v_feitos_no_local where cliente_nome = 'CLIENTE 0035'$$, 'permitido');
reset role;

select testar('(conferência) a aberta foi concluída no roteiro dele, na parada',
  format($$select 1 from demandas where id = 'a0350000-0000-0000-0000-000000000002' and status = 'FINALIZADO' and tecnico_id = 'cccc0035-0000-0000-0000-0000000000c1' and data_planejada = %L and ordem_parada = 30 and veiculo = 'STRADA 0035' and finalizado_em is not null$$, :'hoje'), 'permitido');
select testar('(conferência) a nova nasceu concluída, origem NO_LOCAL, na parada',
  $$select 1 from demandas where om = 'OM-N' and status = 'FINALIZADO' and origem = 'NO_LOCAL' and local = 'PENHA - ZONA NORTE' and ordem_parada = 30 and patrimonio = 'P-N' and equipamento_nome = 'GERADOR'$$, 'permitido');
select testar('(conferência) a repetida não nasceu de novo',
  $$select 1 from demandas where om = 'OM-F' having count(*) = 1$$, 'permitido');
select testar('(conferência) a do outro técnico ficou com ele',
  $$select 1 from demandas where id = 'a0350000-0000-0000-0000-000000000005' and tecnico_id = 'dddd0035-0000-0000-0000-0000000000d1' and status = 'EM_DESLOCAMENTO'$$, 'permitido');
select testar('(conferência) três lançamentos registrados',
  $$select 1 from feitos_no_local f join demandas d on d.id = f.demanda_id where d.cliente_nome = 'CLIENTE 0035' having count(*) = 3$$, 'permitido');

-- O outro técnico não vê os lançamentos do primeiro.
set role authenticated;
set request.jwt.claim.sub = 'dddd0035-0000-0000-0000-00000000000d';
set request.jwt.claims = '{"sub":"dddd0035-0000-0000-0000-00000000000d"}';
select testar('o outro técnico não lê os lançamentos dele',
  $$select 1 from v_feitos_no_local$$, 'sem efeito');
reset role;

-- O comercial não lança.
set role authenticated;
set request.jwt.claim.sub = 'eeee0035-0000-0000-0000-00000000000e';
set request.jwt.claims = '{"sub":"eeee0035-0000-0000-0000-00000000000e"}';
select testar('o comercial não lança',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'sisloc', null, '{}', '[{"om":"OM-Z"}]')$$, :'hoje'), 'bloqueado');
reset role;

-- O PCM lança para o técnico (colado do Sisloc, até em outro dia) e confere.
set role authenticated;
set request.jwt.claim.sub = 'bbbb0035-0000-0000-0000-00000000000b';
set request.jwt.claims = '{"sub":"bbbb0035-0000-0000-0000-00000000000b"}';
select testar('o PCM lança para o técnico, de outro dia',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'sisloc', null, '{}', '[{"om":"OM-S","patrimonio":"P-S","tipo":"TROCA"}]')$$, (:'hoje'::date - 5)), 'permitido');
select testar('recusar sem motivo não entra',
  $$insert into feitos_no_local_conferencias (feito_id, aceito) select f.id, false from feitos_no_local f join demandas d on d.id = f.demanda_id where d.om = 'OM-N'$$, 'recusado');
select testar('o PCM aceita',
  $$insert into feitos_no_local_conferencias (feito_id, aceito) select f.id, true from feitos_no_local f join demandas d on d.id = f.demanda_id where d.om = 'OM-N'$$, 'permitido');
select testar('a lista diz aceito',
  $$select 1 from v_feitos_no_local where om = 'OM-N' and situacao = 'aceito' and conferido_em is not null$$, 'permitido');
select testar('a conferência não se edita',
  $$update feitos_no_local_conferencias set aceito = false where conferido_por = 'bbbb0035-0000-0000-0000-00000000000b'$$, 'bloqueado');
select testar('o lançamento não se apaga',
  $$delete from feitos_no_local where tecnico_id = 'cccc0035-0000-0000-0000-0000000000c1'$$, 'bloqueado');
reset role;

set role anon;
select testar('sem login, não lança',
  format($$select lancar_feito_no_local('cccc0035-0000-0000-0000-0000000000c1', %L, 'CLIENTE 0035', 'PENHA - ZONA NORTE', 'lista', null, '{}', '[]')$$, :'hoje'), 'bloqueado');
reset role;

-- limpeza
delete from feitos_no_local_conferencias where feito_id in (select f.id from feitos_no_local f where f.tecnico_id = 'cccc0035-0000-0000-0000-0000000000c1');
delete from feitos_no_local where tecnico_id = 'cccc0035-0000-0000-0000-0000000000c1';
delete from historico where demanda_id in (select id from demandas where cliente_nome in ('CLIENTE 0035', 'OUTRO 0035'));
delete from demandas where cliente_nome in ('CLIENTE 0035', 'OUTRO 0035');
drop function testar(text, text, text);
