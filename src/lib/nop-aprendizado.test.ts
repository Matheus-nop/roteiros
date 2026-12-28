import { test } from 'node:test'
import { strictEqual as e, ok } from 'node:assert'
import { aprender, diasReais } from './nop-aprendizado.ts'
import { deslocamento, paraHora, paraMinutos, PARAMETROS_PADRAO as P, type ParametrosNop } from './nop.ts'
import { regiaoDe } from './regioes.ts'
import type { Demanda, Tecnico, Tipo } from './types.ts'

// A realidade que o NOP não conhece: serviço mais demorado, estrada mais lenta,
// sai da base às 07:40.
const REAL: ParametrosNop = {
  ...P, inicio: '07:40', mesmaRegiaoMin: 30, velocidadeCidade: 20, velocidadeEstrada: 40, almocoMin: 60,
  porTipo: { ...P.porTipo, 'MANUTENÇÃO': 25, TROCA: 40 },
}

let n = 0
const hora = (data: string, min: number) => `${data}T${paraHora(min)}:00-03:00`
/** Um ruído fixo e pequeno (−2..+2), para não ser uma conta exata. */
const ruido = (k: number) => ((k * 7) % 5) - 2

/** Um dia como ele aconteceria com os tempos REAIS. Em lote: tudo concluído às 17:00. */
function dia(tecnico: string, data: string, paradas: { cliente: string; local: string; tipos: Tipo[] }[], emLote = false): Demanda[] {
  let t = paraMinutos(REAL.inicio)
  let onde: ReturnType<typeof regiaoDe> | 'BASE' = 'BASE'
  let almocou = false
  const out: Demanda[] = []
  paradas.forEach((ps, i) => {
    if (!almocou && t >= 12 * 60 && i > 0) { t += REAL.almocoMin; almocou = true }
    const r = regiaoDe(ps.local)
    t += deslocamento(onde, r, REAL) + REAL.porParadaMin
    onde = r
    for (const tipo of ps.tipos) {
      n++
      t += REAL.porTipo[tipo] + ruido(n)
      out.push({
        id: `d${n}`, numero: n, om: `OS${n}`, cliente_id: null, cliente_nome: ps.cliente, local: ps.local, tipo,
        equipamento_id: null, equipamento_nome: 'EQ', patrimonio: `P-${n}`, quantidade: 1, unidade: null,
        tecnico_id: tecnico, veiculo: 'V', data_abertura: null, data_planejada: data, data_reagendada: null,
        status: 'FINALIZADO', status_separacao: 'SEPARADO', separado_por: null, data_separacao: null,
        conferencia: 'NAO_CONFERIDO', conferido_por: null, conferido_em: null, divergencia: null,
        ordem_parada: (i + 1) * 10, origem: null, herdado_de_pendencia: false, observacao: null,
        finalizado_em: hora(data, emLote ? 17 * 60 : t), created_at: '', updated_at: '', created_by: null,
      })
    }
  })
  return out
}

const ROTA = [
  { cliente: 'A', local: 'PENHA - ZONA NORTE', tipos: ['MANUTENÇÃO', 'MANUTENÇÃO', 'MANUTENÇÃO'] as Tipo[] },
  { cliente: 'B', local: 'MADUREIRA - ZONA NORTE', tipos: ['MANUTENÇÃO', 'TROCA'] as Tipo[] },
  { cliente: 'C', local: 'DUQUE DE CAXIAS - BAIXADA', tipos: ['MANUTENÇÃO', 'MANUTENÇÃO'] as Tipo[] },
  { cliente: 'D', local: 'NOVA IGUAÇU - BAIXADA', tipos: ['TROCA', 'MANUTENÇÃO'] as Tipo[] },
  { cliente: 'E', local: 'BANGU - ZONA OESTE', tipos: ['MANUTENÇÃO', 'MANUTENÇÃO'] as Tipo[] },
]
const datas = Array.from({ length: 15 }, (_, i) => `2026-11-${String(i + 2).padStart(2, '0')}`)
const HISTORICO = [
  ...datas.flatMap(dt => dia('igor', dt, ROTA)),
  ...datas.flatMap(dt => dia('victor', dt, [...ROTA].reverse())),
  // O Rafael conclui tudo no fim do dia: não ensina nada.
  ...datas.slice(0, 6).flatMap(dt => dia('rafael', dt, ROTA, true)),
]
const TECNICOS: Tecnico[] = ['igor', 'victor', 'rafael'].map(id => ({ id, nome: id[0].toUpperCase() + id.slice(1), veiculo_padrao: null, ativo: true, cor: null }))
const PERIODO = { desde: '2026-11-02', ate: '2026-11-16' }

test('os dias reais: na ordem da conclusão; o concluído de uma vez não serve', () => {
  const ds = diasReais(HISTORICO)
  e(ds.length, 36)
  const igor = ds.find(d => d.tecnicoId === 'igor')!
  e(igor.serve, true); e(igor.paradas.length, 5); e(igor.paradas[0].itens.length, 3)
  const rafael = ds.filter(d => d.tecnicoId === 'rafael')
  ok(rafael.every(d => !d.serve && d.motivo === 'concluído de uma vez'))
})

test('aprende os tempos de verdade a partir do padrão', () => {
  const a = aprender(HISTORICO, P, TECNICOS, PERIODO)
  e(a.diasLidos, 36); e(a.diasQueServem, 30)
  e(a.aprendidos.porTipo['MANUTENÇÃO'], 25)
  e(a.aprendidos.porTipo.TROCA, 40)
  e(a.aprendidos.mesmaRegiaoMin, 30)
  e(a.aprendidos.inicio, '07:40')
  e(a.aprendidos.almocoMin, 60) // o padrão já acertava: não vira proposta
  ok(!a.propostas.some(p => p.chave === 'almocoMin'))
  ok(Math.abs(a.aprendidos.velocidadeCidade - 20) <= 3, `cidade ${a.aprendidos.velocidadeCidade}`)
  // O que não tem amostra fica como está.
  e(a.aprendidos.porTipo.ENTREGA, P.porTipo.ENTREGA)
  // A prova: o NOP de hoje erra muito e é otimista; o aprendido quase acerta.
  ok(a.erroAtual! >= 90, `erro atual ${a.erroAtual}`); ok(a.viesAtual! > 0)
  ok(a.erroAprendido! <= 15, `erro aprendido ${a.erroAprendido}`)
  const rafael = a.porTecnico.find(t => t.tecnicoId === 'rafael')!
  e(rafael.dias, 6); e(rafael.naHora, 0)
  e(a.porTecnico[0].tecnicoId, 'rafael') // quem menos conclui na hora vem primeiro
})

test('aprendido de novo sobre o aprendido: nada mais a propor', () => {
  const a = aprender(HISTORICO, P, TECNICOS, PERIODO)
  const b = aprender(HISTORICO, a.aprendidos, TECNICOS, PERIODO)
  e(b.propostas.length, 0, JSON.stringify(b.propostas))
})

test('pouco histórico: não propõe nada e não inventa erro', () => {
  const a = aprender(datas.slice(0, 3).flatMap(dt => dia('igor', dt, ROTA)), P, TECNICOS, PERIODO)
  e(a.diasQueServem, 3); e(a.propostas.filter(p => p.chave !== 'porTipo.MANUTENÇÃO').length, 0)
  const vazio = aprender([], P, TECNICOS, PERIODO)
  e(vazio.propostas.length, 0); e(vazio.erroAtual, null)
})

test('só as propostas escolhidas: a prova mede a escolha', async () => {
  const { comAsPropostas, provar } = await import('./nop-aprendizado.ts')
  const a = aprender(HISTORICO, P, TECNICOS, PERIODO)
  const so = comAsPropostas(P, a, new Set(['porTipo.MANUTENÇÃO']))
  e(so.porTipo['MANUTENÇÃO'], 25); e(so.porTipo.TROCA, P.porTipo.TROCA); e(so.inicio, P.inicio)
  const tudo = comAsPropostas(P, a, new Set(a.propostas.map(x => x.chave)))
  e(provar(HISTORICO, tudo).erro, a.erroAprendido)
  const parcial = provar(HISTORICO, so).erro!
  ok(parcial < a.erroAtual! && parcial > a.erroAprendido!, `parcial ${parcial}`)
})

test('com o "Iniciar rota": a saída é a medida, e cada técnico ganha a dele', async () => {
  const { chaveDoInicio } = await import('./nop-inicio.ts')
  // O Victor sai às 08:10 de verdade; o Igor às 07:40. Os dois concluem como a REALIDADE manda,
  // mas o Victor 30 min depois — então o histórico dele é refeito saindo 08:10.
  const hist = [
    ...datas.flatMap(dt => dia('igor', dt, ROTA)),
    ...datas.flatMap(dt => dia('victor', dt, [...ROTA].reverse()).map(d => ({ ...d, finalizado_em: new Date(new Date(d.finalizado_em!).getTime() + 30 * 60_000).toISOString() }))),
  ]
  const inicios = new Map<string, number>()
  for (const dt of datas) { inicios.set(chaveDoInicio('igor', dt), paraMinutos('07:40')); inicios.set(chaveDoInicio('victor', dt), paraMinutos('08:10')) }
  const a = aprender(hist, P, TECNICOS, PERIODO, inicios)
  const victor = a.propostas.find(x => x.chave === 'saida.victor')!
  e(victor.aprendido, '08:10'); e(victor.como, 'a hora do "Iniciar rota"')
  e(a.aprendidos.saidaPorTecnico.victor, '08:10')
  // A geral é a mediana das saídas (07:40 e 08:10 empatados → 07:55); o Igor não foge dela o bastante.
  ok(a.erroAprendido! <= 15, `erro ${a.erroAprendido}`)
  const so = (await import('./nop-aprendizado.ts')).comAsPropostas(P, a, new Set(['saida.victor']))
  e(so.saidaPorTecnico.victor, '08:10'); e(so.inicio, P.inicio)
})
