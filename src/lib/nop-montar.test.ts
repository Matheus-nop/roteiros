import { test } from 'node:test'
import { strictEqual as e, ok, deepStrictEqual as de } from 'node:assert'
import { aprenderAreas, afinidade, regioesDoTecnico } from './nop-areas.ts'
import { montarDia, separarParaMontar } from './nop-montar.ts'
import { PARAMETROS_PADRAO as P, parametrosCompletos } from './nop.ts'
import type { Demanda, Tecnico } from './types.ts'

let n = 0
function d(cliente: string, local: string, extra: Partial<Demanda> = {}): Demanda {
  n++
  return {
    id: `d${n}`, numero: n, om: `OS${n}`, cliente_id: null, cliente_nome: cliente, local, tipo: 'MANUTENÇÃO',
    equipamento_id: null, equipamento_nome: 'EQUIP', patrimonio: `P-${n}`, quantidade: 1, unidade: null,
    tecnico_id: null, veiculo: null, data_abertura: '2026-12-20T10:00:00-03:00', data_planejada: null, data_reagendada: null,
    status: 'AGUARDANDO_ROTEIRIZACAO', status_separacao: 'NAO_SEPARADO', separado_por: null, data_separacao: null,
    conferencia: 'NAO_CONFERIDO', conferido_por: null, conferido_em: null, divergencia: null,
    ordem_parada: null, origem: null, herdado_de_pendencia: false, observacao: null, finalizado_em: null,
    created_at: '', updated_at: '', created_by: null, ...extra,
  }
}
const tec = (id: string, nome: string): Tecnico => ({ id, nome, veiculo_padrao: `VEIC-${id}`, ativo: true, cor: null })
const IGOR = tec('igor', 'Igor'), VICTOR = tec('victor', 'Victor'), RAFAEL = tec('rafael', 'Rafael')
const TECS = [IGOR, VICTOR, RAFAEL]
const DIA = '2026-12-29'

// 30 dias: o Igor na Baixada, o Victor na Zona Oeste, o Rafael no Leste — e o cliente CEDAE é do Victor.
const HIST: Demanda[] = []
for (let i = 1; i <= 30; i++) {
  const dt = `2026-11-${String(i).padStart(2, '0')}`
  const c = (t: string, cliente: string, local: string, tipo: Demanda['tipo'] = 'MANUTENÇÃO') =>
    HIST.push(d(cliente, local, { tecnico_id: t, data_planejada: dt, status: 'FINALIZADO', tipo }))
  c('igor', 'AEGEA', 'NOVA IGUAÇU - BAIXADA'); c('igor', 'ÁGUAS DO RIO', 'DUQUE DE CAXIAS - BAIXADA')
  c('victor', 'CEDAE', 'BANGU - ZONA OESTE'); c('victor', 'ÁGUAS DO RIO', 'CAMPO GRANDE - ZONA OESTE', i % 2 ? 'TREINAMENTO' : 'MANUTENÇÃO')
  c('rafael', 'AEGEA', 'SÃO GONÇALO - LESTE'); c('rafael', 'ÁGUAS DO RIO', 'NITERÓI - LESTE')
}
const AREAS = aprenderAreas(HIST)

test('as áreas: contadas por visita, e cada técnico na dele', () => {
  e(AREAS.visitas, 180)
  const ig = regioesDoTecnico(AREAS, 'igor')
  e(ig[0].regiao, 'BAIXADA'); e(ig[0].daRegiao, 1)
  // Trinta itens na mesma obra no mesmo dia são uma visita só.
  const umDia = aprenderAreas(Array.from({ length: 30 }, () => d('X', 'MESQUITA - BAIXADA', { tecnico_id: 'igor', data_planejada: DIA, status: 'FINALIZADO' })))
  e(umDia.visitas, 1)
  const af = afinidade(AREAS, P, 'rafael', [d('AEGEA', 'SÃO GONÇALO - LESTE')])
  ok(af.porque.some(x => x.startsWith('faz 100% das visitas em ')), af.porque.join())
  ok(afinidade(AREAS, P, 'igor', [d('X', 'BANGU', { tipo: 'TREINAMENTO' })]).contra.includes('nunca fez TREINAMENTO no período'))
})

test('o dia montado: cada parada vai para quem é da região, com o veículo padrão', () => {
  const cand = [
    d('CEDAE', 'BANGU - ZONA OESTE'), d('CEDAE', 'BANGU - ZONA OESTE'),
    d('AEGEA', 'SÃO GONÇALO - LESTE'), d('ÁGUAS DO RIO', 'NITERÓI - LESTE'),
    d('AEGEA', 'NOVA IGUAÇU - BAIXADA'), d('NOVA', 'MESQUITA - BAIXADA'),
  ]
  const m = montarDia({ data: DIA, candidatas: cand, jaNoDia: [], tecnicos: TECS, p: P, areas: AREAS })
  e(m.distribuidos, 6); e(m.sobras.length, 0)
  const de_ = (t: string) => m.dias.find(x => x.tecnicoId === t)!
  de(de_('victor').paradas.map(x => x.itens[0].local), ['BANGU - ZONA OESTE'])
  e(de_('victor').paradas[0].itens.length, 2)
  de(new Set(de_('rafael').paradas.map(x => x.itens[0].local)), new Set(['SÃO GONÇALO - LESTE', 'NITERÓI - LESTE']))
  de(new Set(de_('igor').paradas.map(x => x.itens[0].local)), new Set(['NOVA IGUAÇU - BAIXADA', 'MESQUITA - BAIXADA']))
  e(de_('igor').veiculo, 'VEIC-igor')
  ok(de_('rafael').paradas[0].porque.some(x => x.includes('Leste')))
})

test('sem espaço: a CRÍTICA entra primeiro, e a que sobra diz por quê', () => {
  // Um técnico só, e o dia dele cabe umas poucas paradas longe.
  const cand = [
    ...Array.from({ length: 6 }, (_, i) => d(`CLI${i}`, 'SÃO GONÇALO - LESTE', { tipo: 'TROCA', data_abertura: `2026-12-0${i + 1}T10:00:00-03:00` })),
    d('URGENTE', 'NITERÓI - LESTE', { tipo: 'TROCA', prioridade: 'CRÍTICA', data_abertura: '2026-12-27T10:00:00-03:00' }),
  ]
  const m = montarDia({ data: DIA, candidatas: cand, jaNoDia: [], tecnicos: [RAFAEL], p: P, areas: AREAS })
  const dele = m.dias[0].paradas.map(x => x.itens[0].cliente_nome)
  ok(dele.includes('URGENTE'), dele.join())
  ok(m.sobras.length > 0)
  e(m.sobras[0].motivo, 'Não cabe no dia de ninguém: os técnicos do dia já estão cheios.')
  // As que ficaram de fora são as mais novas: as antigas entraram antes.
  ok(dele.includes('CLI0'))
  ok(m.dias[0].sim.folgaMin >= 0)
})

test('o que já está no dia manda: junta a parada, respeita a ordem, e quem já tem técnico fica com ele', () => {
  const ja = [
    d('CEDAE', 'BANGU - ZONA OESTE', { tecnico_id: 'igor', data_planejada: DIA, ordem_parada: 10, veiculo: 'FIORINO' }),
    d('AEGEA', 'NOVA IGUAÇU - BAIXADA', { tecnico_id: 'igor', data_planejada: DIA, ordem_parada: 20, veiculo: 'FIORINO' }),
  ]
  const cand = [d('CEDAE', 'BANGU - ZONA OESTE'), d('ÁGUAS DO RIO', 'NITERÓI - LESTE', { tecnico_id: 'victor' })]
  const m = montarDia({ data: DIA, candidatas: cand, jaNoDia: ja, tecnicos: TECS, p: P, areas: AREAS })
  const ig = m.dias.find(x => x.tecnicoId === 'igor')!
  e(ig.paradas[0].itens.length, 2); e(ig.paradas[0].nova, false)
  ok(ig.paradas[0].porque.includes('ele já vai a este local no dia'))
  e(ig.veiculo, 'FIORINO')
  e(m.dias.find(x => x.tecnicoId === 'victor')!.paradas[0].itens[0].local, 'NITERÓI - LESTE')
  // O Victor fora do dia: a dele fica de fora, dizendo de quem é.
  const sem = montarDia({ data: DIA, candidatas: cand, jaNoDia: ja, tecnicos: [IGOR, RAFAEL], todosOsTecnicos: TECS, p: P, areas: AREAS })
  e(sem.sobras[0].motivo, 'Já é do Victor, que não trabalha neste dia.')
})

test('a troca do PCM e a área fixa vencem o histórico', () => {
  const ps = [d('AEGEA', 'SÃO GONÇALO - LESTE'), d('CEDAE', 'BANGU - ZONA OESTE')]
  const k = (x: Demanda) => `${x.cliente_nome}|${x.local}`
  const chaves = montarDia({ data: DIA, candidatas: ps, jaNoDia: [], tecnicos: TECS, p: P, areas: AREAS })
  const chaveLeste = chaves.dias.flatMap(x => x.paradas).find(x => x.itens[0].local === 'SÃO GONÇALO - LESTE')!.chave
  void k
  const m = montarDia({ data: DIA, candidatas: ps, jaNoDia: [], tecnicos: TECS, p: P, areas: AREAS, forcar: new Map([[chaveLeste, 'igor']]) })
  e(m.dias.find(x => x.tecnicoId === 'igor')!.paradas[0].itens[0].local, 'SÃO GONÇALO - LESTE')
  ok(m.dias.find(x => x.tecnicoId === 'igor')!.paradas[0].forcada)
  const fora = montarDia({ data: DIA, candidatas: ps, jaNoDia: [], tecnicos: TECS, p: P, areas: AREAS, forcar: new Map([[chaveLeste, null]]) })
  e(fora.sobras[0].tirada, true); e(fora.distribuidos, 1)
  // Fixar o Leste para o Victor: passa a ser dele, mesmo o histórico dizendo Rafael.
  const pf = parametrosCompletos({ areasFixas: { victor: ['LESTE', 'ZONA_OESTE'], lixo: ['NADA'] } as never })
  de(Object.keys(pf.areasFixas), ['victor'])
  const fix = montarDia({ data: DIA, candidatas: ps, jaNoDia: [], tecnicos: TECS, p: pf, areas: AREAS })
  e(fix.dias.find(x => x.tecnicoId === 'victor')!.paradas.length, 2)
})

test('a parada que sozinha não cabe num dia, e o que entra na montagem', () => {
  const grande = Array.from({ length: 40 }, () => d('OBRA', 'SÃO GONÇALO - LESTE', { tipo: 'TROCA' }))
  const m = montarDia({ data: DIA, candidatas: grande, jaNoDia: [], tecnicos: TECS, p: P, areas: AREAS })
  ok(m.sobras[0].motivo.startsWith('Sozinha não cabe num dia: 40 itens'), m.sobras[0].motivo)
  const { candidatas, jaNoDia } = separarParaMontar([
    d('A', 'X'), // sem técnico, sem data
    d('B', 'X', { data_planejada: '2026-12-30' }), // marcada para depois
    d('C', 'X', { data_planejada: DIA }), // no dia, sem técnico
    d('D', 'X', { data_planejada: DIA, tecnico_id: 'igor', status: 'ROTEIRIZADO' }),
    d('E', 'X', { status: 'FILA' }),
    d('F', 'X', { data_planejada: DIA, tecnico_id: 'igor', status: 'FINALIZADO' }),
    // Tirado do roteiro pelo caminho de antes: roteirizado, mas sem técnico nem data.
    d('G', 'X', { status: 'ROTEIRIZADO', ordem_parada: 30 }),
    d('H', 'X', { status: 'ROTEIRIZADO', tecnico_id: 'igor' }),
  ], DIA)
  de(candidatas.map(x => x.cliente_nome), ['A', 'C', 'G', 'H'])
  de(jaNoDia.map(x => x.cliente_nome), ['D'])
})
