// As áreas de cada técnico: onde ele costuma ir, de que cliente ele cuida e que
// serviço ele faz. Não é cadastro: sai do histórico (as demandas concluídas),
// contado por VISITA — técnico, dia e parada —, e não por item: trinta
// manutenções na mesma obra são uma ida até lá, não trinta.
//
// Em cima do histórico vale o que o PCM fixou (`areasFixas` nos parâmetros):
// a região fixada para um técnico é dele, e quem tem áreas fixas só sai delas
// quando não há outro jeito.
import { chaveDaParada, type ParametrosNop } from './nop.ts'
import { regiaoDe, REGIAO_LABEL, type Regiao } from './regioes.ts'
import type { Demanda, Tipo } from './types.ts'

const nomeDoCliente = (d: Demanda) =>
  (d.cliente_nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim()

export interface AreaDoTecnico {
  tecnicoId: string
  visitas: number
  porRegiao: Map<Regiao, number>
  porCliente: Map<string, number>
  porTipo: Map<Tipo, number>
}

export interface Areas {
  porTecnico: Map<string, AreaDoTecnico>
  porRegiao: Map<Regiao, number>
  porCliente: Map<string, number>
  porTipo: Map<Tipo, number>
  visitas: number
}

const somar = <K>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1)

/** Conta as visitas do histórico: uma por técnico, dia e parada. */
export function aprenderAreas(concluidas: Demanda[]): Areas {
  const areas: Areas = { porTecnico: new Map(), porRegiao: new Map(), porCliente: new Map(), porTipo: new Map(), visitas: 0 }
  const visitas = new Map<string, Demanda[]>()
  for (const d of concluidas) {
    if (!d.tecnico_id) continue
    const dia = d.data_planejada ?? d.finalizado_em?.slice(0, 10) ?? ''
    const k = `${d.tecnico_id}|${dia}|${chaveDaParada(d)}`
    visitas.set(k, [...(visitas.get(k) ?? []), d])
  }
  for (const itens of visitas.values()) {
    const d0 = itens[0]
    const tid = d0.tecnico_id!
    const a = areas.porTecnico.get(tid) ?? { tecnicoId: tid, visitas: 0, porRegiao: new Map(), porCliente: new Map(), porTipo: new Map() }
    a.visitas++
    areas.visitas++
    const r = regiaoDe(d0.local)
    somar(a.porRegiao, r); somar(areas.porRegiao, r)
    const c = nomeDoCliente(d0)
    if (c) { somar(a.porCliente, c); somar(areas.porCliente, c) }
    for (const t of new Set(itens.map(x => x.tipo))) { somar(a.porTipo, t); somar(areas.porTipo, t) }
    areas.porTecnico.set(tid, a)
  }
  return areas
}

/** As regiões de um técnico, da que ele mais visita para a que menos, com a fatia dele em cada uma. */
export function regioesDoTecnico(areas: Areas, tecnicoId: string): { regiao: Regiao; visitas: number; dele: number; daRegiao: number }[] {
  const a = areas.porTecnico.get(tecnicoId)
  if (!a) return []
  return [...a.porRegiao.entries()]
    .map(([regiao, v]) => ({ regiao, visitas: v, dele: v / a.visitas, daRegiao: v / (areas.porRegiao.get(regiao) ?? v) }))
    .sort((x, y) => y.visitas - x.visitas)
}

const pct = (x: number) => `${Math.round(x * 100)}%`

/** Abaixo disto o histórico não diz nada: uma visita não faz área. */
const MINIMO_NA_REGIAO = 3
const MINIMO_DO_CLIENTE = 2
const MINIMO_DO_TECNICO = 20
const MINIMO_DO_TIPO = 8

export interface Afinidade {
  /** Minutos de "desconto": quanto mais, mais a parada é dele. Negativo: melhor não. */
  pontos: number
  porque: string[]
  /** O que pesa contra, para a tela avisar. */
  contra: string[]
}

/**
 * O quanto uma parada é de um técnico, em minutos — a mesma moeda do tempo a
 * mais no dia, para as duas coisas se somarem numa conta só.
 */
export function afinidade(areas: Areas, p: ParametrosNop, tecnicoId: string, parada: Demanda[]): Afinidade {
  const out: Afinidade = { pontos: 0, porque: [], contra: [] }
  const d0 = parada[0]
  const r = regiaoDe(d0.local)
  const fixas = p.areasFixas[tecnicoId] ?? []
  const donos = Object.entries(p.areasFixas).filter(([, rs]) => rs.includes(r)).map(([t]) => t)
  if (r !== 'OUTRAS' && fixas.includes(r)) {
    out.pontos += 200
    out.porque.push(`${REGIAO_LABEL[r]} é área fixa dele`)
  } else if (fixas.length) {
    out.pontos -= 250
    out.contra.push(`fora das áreas fixas dele (${fixas.map(x => REGIAO_LABEL[x]).join(', ')})`)
  } else if (donos.length) {
    out.pontos -= 100
    out.contra.push(`${REGIAO_LABEL[r]} é área fixa de outro técnico`)
  }
  const a = areas.porTecnico.get(tecnicoId)
  const naRegiao = areas.porRegiao.get(r) ?? 0
  if (a && r !== 'OUTRAS' && naRegiao >= MINIMO_NA_REGIAO) {
    const dele = (a.porRegiao.get(r) ?? 0) / naRegiao
    out.pontos += Math.round(150 * dele)
    if (dele >= 0.25) out.porque.push(`faz ${pct(dele)} das visitas em ${REGIAO_LABEL[r]}`)
  }
  const c = nomeDoCliente(d0)
  const doCliente = c ? areas.porCliente.get(c) ?? 0 : 0
  if (a && doCliente >= MINIMO_DO_CLIENTE) {
    const dele = (a.porCliente.get(c) ?? 0) / doCliente
    out.pontos += Math.round(60 * dele)
    if (dele >= 0.25) out.porque.push(`atende este cliente em ${pct(dele)} das vezes`)
  }
  if (a && a.visitas >= MINIMO_DO_TECNICO) {
    for (const t of new Set(parada.map(x => x.tipo))) {
      if ((areas.porTipo.get(t) ?? 0) >= MINIMO_DO_TIPO && !a.porTipo.get(t)) {
        out.pontos -= 120
        out.contra.push(`nunca fez ${t} no período`)
      }
    }
  }
  return out
}
