// NOP, fase 3: aprender os tempos com o histórico. O que o banco já guarda — a
// hora de cada "Concluí", a parada, o tipo e o técnico — diz quanto o serviço
// leva de verdade, quanto se anda entre paradas, a que horas se sai da base e
// quanto dura o almoço. O NOP tira isso dos dias passados, propõe os tempos
// novos e prova a proposta: refaz a previsão de cada dia passado com os tempos
// de hoje e com os aprendidos, e diz quanto erra em cada caso. Quem decide usar
// é o PCM — nada muda sozinho.
//
// Dia em que o técnico concluiu tudo de uma vez (no fim do dia, ou parada
// inteira num toque só) não ensina nada sobre o tempo: fica de fora, e é
// contado por técnico — é também o que o PCM precisa cobrar.
import { regiaoDe } from './regioes.ts'
import type { Demanda, Tecnico, Tipo } from './types.ts'
import {
  atendimento, chaveDaParada, deslocamento, paradasDe, paraHora, paraMinutos, paraOTecnico, simular,
  type ParametrosNop, type Ponto,
} from './nop.ts'
import { noRelogio } from './nop-andamento.ts'
import { chaveDoInicio, type Inicios } from './nop-inicio.ts'

/** Amostras mínimas para propor um número novo. */
export const MINIMO_DE_AMOSTRAS = 8
/** Diferença que vale propor (abaixo disto o número fica). */
const DIFERENCA_QUE_VALE = 3

export interface ItemConcluido {
  demanda: Demanda
  /** Minutos do dia da conclusão. */
  min: number
}

/** Um dia de um técnico, como aconteceu. */
export interface DiaReal {
  tecnicoId: string
  data: string
  /** As paradas na ordem em que foram concluídas, cada uma com as conclusões dela. */
  paradas: { chave: string; regiao: Ponto; itens: ItemConcluido[]; fim: number }[]
  /** A previsão, sobre a ordem do roteiro. */
  itensDoPlano: Demanda[]
  /** A hora em que tocou "Iniciar rota", quando tocou. */
  saiuAs: number | null
  /** Concluído na hora, parada a parada: dá para aprender com ele. */
  serve: boolean
  motivo?: string
}

export interface Proposta {
  /** Rótulo para a tela: "MANUTENÇÃO (por equipamento)". */
  campo: string
  chave: keyof ParametrosNop | `porTipo.${Tipo}` | 'velocidades' | `saida.${string}`
  atual: number | string
  aprendido: number | string
  amostras: number
  /** Explicação curta do que foi medido. */
  como: string
}

export interface PorTecnico {
  tecnicoId: string
  nome: string
  dias: number
  /** Dias concluídos na hora (os que ensinam). */
  naHora: number
}

export interface Aprendizado {
  desde: string
  ate: string
  diasLidos: number
  diasQueServem: number
  porTecnico: PorTecnico[]
  propostas: Proposta[]
  /** Os parâmetros de hoje com as propostas aplicadas. */
  aprendidos: ParametrosNop
  /** Erro médio (min) da previsão de fim do dia, nos dias que servem. */
  erroAtual: number | null
  erroAprendido: number | null
  /** Positivo: o NOP de hoje prevê o fim do dia antes do que acontece (otimista). */
  viesAtual: number | null
  viesAprendido: number | null
}

const mediana = (xs: number[]) => {
  if (!xs.length) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const aCada5 = (x: number) => Math.max(5, Math.round(x / 5) * 5)
const limitar = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))

const ordemDoRoteiro = (a: Demanda, b: Demanda) =>
  (a.ordem_parada ?? Number.MAX_SAFE_INTEGER) - (b.ordem_parada ?? Number.MAX_SAFE_INTEGER) || a.numero - b.numero

/** É o acessório da mesma OS de uma máquina da parada (conta quase nada). */
function ehAcessorio(d: Demanda, itens: Demanda[]): boolean {
  if (d.patrimonio || !d.om) return false
  return itens.some(x => x.patrimonio && (x.om ?? '').trim() === d.om!.trim())
}

/** Monta os dias reais a partir das demandas concluídas. */
export function diasReais(concluidas: Demanda[], inicios?: Inicios): DiaReal[] {
  const porDia = new Map<string, Demanda[]>()
  for (const d of concluidas) {
    if (d.status !== 'FINALIZADO' || !d.tecnico_id || !d.data_planejada || !d.finalizado_em) continue
    const k = `${d.tecnico_id}|${d.data_planejada}`
    porDia.set(k, [...(porDia.get(k) ?? []), d])
  }
  const out: DiaReal[] = []
  for (const [k, its] of porDia) {
    const [tecnicoId, data] = k.split('|')
    const noDia: ItemConcluido[] = []
    for (const d of its) {
      const r = noRelogio(d.finalizado_em!)
      if (r.data === data) noDia.push({ demanda: d, min: r.min })
    }
    noDia.sort((a, b) => a.min - b.min)
    // As paradas na ordem real: a de cada uma termina na última conclusão dela.
    const porParada = new Map<string, ItemConcluido[]>()
    for (const c of noDia) {
      const ch = chaveDaParada(c.demanda)
      porParada.set(ch, [...(porParada.get(ch) ?? []), c])
    }
    const paradas = [...porParada.entries()]
      .map(([chave, cs]) => ({ chave, regiao: regiaoDe(cs[0].demanda.local) as Ponto, itens: cs, fim: cs[cs.length - 1].min }))
      .sort((a, b) => a.fim - b.fim)
    const itensDoPlano = its.filter(d => d.origem !== 'NO_LOCAL').sort(ordemDoRoteiro)

    let serve = true
    let motivo: string | undefined
    if (noDia.length < its.length) { serve = false; motivo = 'concluído em outro dia' }
    else if (paradas.length < 2) { serve = false; motivo = 'uma parada só' }
    else {
      // Na hora: entre uma parada e a seguinte passa tempo de verdade.
      const transicoes = paradas.slice(1).map((x, i) => x.fim - paradas[i].fim)
      const reais = transicoes.filter(g => g >= 5).length
      if (reais / transicoes.length < 0.6) { serve = false; motivo = 'concluído de uma vez' }
    }
    out.push({ tecnicoId, data, paradas, itensDoPlano, serve, motivo, saiuAs: inicios?.get(chaveDoInicio(tecnicoId, data)) ?? null })
  }
  return out.sort((a, b) => a.data.localeCompare(b.data) || a.tecnicoId.localeCompare(b.tecnicoId))
}

/** O fim do dia previsto pelo NOP (a última parada) contra o real. */
function erroDoDia(dia: DiaReal, p: ParametrosNop): number {
  // Parte da saída real quando ela existe: o erro mede o serviço e a estrada, não o atraso de sair.
  const sim = simular(paradasDe(dia.itensDoPlano), paraOTecnico(p, dia.tecnicoId, dia.saiuAs))
  const previsto = sim.paradas.length ? sim.paradas[sim.paradas.length - 1].saida : paraMinutos(p.inicio)
  const real = dia.paradas[dia.paradas.length - 1].fim
  return real - previsto
}

function medirErro(dias: DiaReal[], p: ParametrosNop): { erro: number | null; vies: number | null } {
  if (!dias.length) return { erro: null, vies: null }
  const es = dias.map(d => erroDoDia(d, p))
  return {
    erro: Math.round(es.reduce((a, b) => a + Math.abs(b), 0) / es.length),
    vies: Math.round(es.reduce((a, b) => a + b, 0) / es.length),
  }
}

/** O almoço passa por este intervalo? (entre 11:00 e 14:30) */
const cruzaOAlmoco = (de: number, ate: number) => de < 14 * 60 + 30 && ate > 11 * 60

export function aprender(
  concluidas: Demanda[],
  p: ParametrosNop,
  tecnicos: Tecnico[],
  periodo: { desde: string; ate: string },
  inicios?: Inicios,
): Aprendizado {
  const dias = diasReais(concluidas, inicios)
  const bons = dias.filter(d => d.serve)

  // 1. O serviço por tipo: o intervalo entre duas conclusões na mesma parada.
  const porTipo = new Map<Tipo, number[]>()
  for (const dia of bons) {
    for (const ps of dia.paradas) {
      const todos = ps.itens.map(c => c.demanda)
      for (let i = 1; i < ps.itens.length; i++) {
        const g = ps.itens[i].min - ps.itens[i - 1].min
        const d = ps.itens[i].demanda
        if (g < 2 || g > 180 || ehAcessorio(d, todos)) continue
        porTipo.set(d.tipo, [...(porTipo.get(d.tipo) ?? []), g])
      }
    }
  }
  const servico = (t: Tipo) => {
    const xs = porTipo.get(t) ?? []
    return xs.length >= MINIMO_DE_AMOSTRAS ? mediana(xs) : p.porTipo[t]
  }
  // O atendimento de uma parada com o serviço aprendido.
  const pServico: ParametrosNop = { ...p, porTipo: { ...p.porTipo } }
  for (const t of Object.keys(p.porTipo) as Tipo[]) pServico.porTipo[t] = servico(t)

  // 2. Entre paradas: do fim de uma ao fim da seguinte, menos o serviço da seguinte, é estrada.
  //    O intervalo do meio-dia bem maior que o previsto é almoço: fica para depois,
  //    medido já com a estrada aprendida.
  const mesmaRegiao: number[] = []
  const fatorDeEstrada: number[] = []
  const candidatosAoAlmoco: { a: Ponto; b: Ponto; g: number; servicoB: number }[] = []
  for (const dia of bons) {
    for (let i = 1; i < dia.paradas.length; i++) {
      const a = dia.paradas[i - 1]
      const b = dia.paradas[i]
      const g = b.fim - a.fim
      if (g < 5 || g > 300) continue
      const servicoB = atendimento(b.itens.map(c => c.demanda), pServico)
      const modelo = deslocamento(a.regiao, b.regiao, p)
      if (cruzaOAlmoco(a.fim, b.fim) && g - (modelo + servicoB) >= 35) {
        candidatosAoAlmoco.push({ a: a.regiao, b: b.regiao, g, servicoB })
        continue
      }
      const estradaReal = g - servicoB
      if (estradaReal <= 0) continue
      if (a.regiao === b.regiao && a.regiao !== 'OUTRAS') mesmaRegiao.push(estradaReal)
      else if (a.regiao !== 'OUTRAS' && b.regiao !== 'OUTRAS') fatorDeEstrada.push(estradaReal / Math.max(1, modelo))
    }
  }

  // ── as propostas: o serviço e a estrada primeiro
  const propostas: Proposta[] = []
  const aprendidos: ParametrosNop = { ...p, porTipo: { ...p.porTipo } }
  for (const t of Object.keys(p.porTipo) as Tipo[]) {
    const xs = porTipo.get(t) ?? []
    if (xs.length < MINIMO_DE_AMOSTRAS) continue
    const novo = aCada5(limitar(mediana(xs), 5, 180))
    if (Math.abs(novo - p.porTipo[t]) < DIFERENCA_QUE_VALE) continue
    aprendidos.porTipo[t] = novo
    propostas.push({ campo: `${t} (por equipamento)`, chave: `porTipo.${t}`, atual: p.porTipo[t], aprendido: novo, amostras: xs.length,
      como: 'o intervalo entre duas conclusões na mesma parada' })
  }
  if (mesmaRegiao.length >= MINIMO_DE_AMOSTRAS) {
    const novo = aCada5(limitar(mediana(mesmaRegiao), 5, 90))
    if (Math.abs(novo - p.mesmaRegiaoMin) >= DIFERENCA_QUE_VALE) {
      aprendidos.mesmaRegiaoMin = novo
      propostas.push({ campo: 'Entre paradas da mesma região', chave: 'mesmaRegiaoMin', atual: p.mesmaRegiaoMin, aprendido: novo, amostras: mesmaRegiao.length,
        como: 'do fim de uma parada ao fim da seguinte, menos o serviço' })
    }
  }
  if (fatorDeEstrada.length >= MINIMO_DE_AMOSTRAS) {
    const f = limitar(mediana(fatorDeEstrada), 0.5, 2)
    if (Math.abs(f - 1) >= 0.1) {
      aprendidos.velocidadeCidade = Math.round(p.velocidadeCidade / f)
      aprendidos.velocidadeEstrada = Math.round(p.velocidadeEstrada / f)
      propostas.push({ campo: 'Velocidade (cidade / estrada)', chave: 'velocidades',
        atual: `${p.velocidadeCidade} / ${p.velocidadeEstrada} km/h`, aprendido: `${aprendidos.velocidadeCidade} / ${aprendidos.velocidadeEstrada} km/h`,
        amostras: fatorDeEstrada.length,
        como: `a estrada entre regiões leva ${f > 1 ? `${Math.round((f - 1) * 100)}% mais` : `${Math.round((1 - f) * 100)}% menos`} que o NOP conta` })
    }
  }

  // 3. O almoço: o que sobra no intervalo do meio-dia, com a estrada e o serviço aprendidos.
  const almoco = candidatosAoAlmoco
    .map(c => c.g - deslocamento(c.a, c.b, aprendidos) - c.servicoB)
    .filter(x => x >= 20)
  if (almoco.length >= MINIMO_DE_AMOSTRAS) {
    const novo = aCada5(limitar(mediana(almoco), 20, 120))
    if (Math.abs(novo - p.almocoMin) >= DIFERENCA_QUE_VALE) {
      aprendidos.almocoMin = novo
      propostas.push({ campo: 'Almoço', chave: 'almocoMin', atual: p.almocoMin, aprendido: novo, amostras: almoco.length,
        como: 'o intervalo a mais entre paradas no meio do dia' })
    }
  }

  // 4. A saída da base: a hora em que tocou "Iniciar rota" (de qualquer dia, até o concluído
  //    de uma vez — sair é sair); sem ela, a primeira conclusão menos o serviço e a estrada.
  const saidas: { tecnicoId: string; min: number; real: boolean }[] = []
  for (const dia of dias) {
    if (dia.saiuAs != null) { saidas.push({ tecnicoId: dia.tecnicoId, min: dia.saiuAs, real: true }); continue }
    if (!dia.serve) continue
    const primeira = dia.paradas[0]
    saidas.push({
      tecnicoId: dia.tecnicoId, real: false,
      min: primeira.fim - atendimento(primeira.itens.map(c => c.demanda), pServico) - deslocamento('BASE', primeira.regiao, aprendidos),
    })
  }
  const comoDaSaida = (xs: typeof saidas) => {
    const reais = xs.filter(x => x.real).length
    return reais === xs.length ? 'a hora do "Iniciar rota"'
      : reais ? `a hora do "Iniciar rota" (${reais}) e, sem ela, a primeira conclusão menos o serviço e a estrada`
      : 'a primeira conclusão do dia menos o serviço e a estrada até ela'
  }
  if (saidas.length >= MINIMO_DE_AMOSTRAS) {
    const novo = aCada5(limitar(mediana(saidas.map(x => x.min)), 6 * 60, 9 * 60))
    if (Math.abs(novo - paraMinutos(p.inicio)) >= 10) {
      aprendidos.inicio = paraHora(novo)
      propostas.push({ campo: 'Saída da base (geral)', chave: 'inicio', atual: p.inicio, aprendido: aprendidos.inicio, amostras: saidas.length, como: comoDaSaida(saidas) })
    }
  }
  // A saída de cada técnico, quando ele tem dias bastantes e foge da geral.
  aprendidos.saidaPorTecnico = { ...p.saidaPorTecnico }
  const porTecSaida = new Map<string, typeof saidas>()
  for (const x of saidas) porTecSaida.set(x.tecnicoId, [...(porTecSaida.get(x.tecnicoId) ?? []), x])
  for (const [tid, xs] of porTecSaida) {
    if (xs.length < 5) continue
    const novo = aCada5(limitar(mediana(xs.map(x => x.min)), 6 * 60, 9 * 60))
    const atual = p.saidaPorTecnico[tid] ?? null
    const referencia = paraMinutos(atual ?? aprendidos.inicio)
    if (Math.abs(novo - referencia) < 10) continue
    aprendidos.saidaPorTecnico[tid] = paraHora(novo)
    propostas.push({
      campo: `Saída da base — ${tecnicos.find(t => t.id === tid)?.nome ?? 'técnico'}`, chave: `saida.${tid}`,
      atual: atual ?? `${aprendidos.inicio} (geral)`, aprendido: paraHora(novo), amostras: xs.length, como: comoDaSaida(xs),
    })
  }

  // ── a prova: a previsão dos dias passados, com os tempos de hoje e os aprendidos
  const antes = medirErro(bons, p)
  const depois = medirErro(bons, aprendidos)

  const porTec = new Map<string, PorTecnico>()
  // Dia de uma parada só não diz se ele conclui na hora: fica fora da conta dele.
  for (const d of dias.filter(x => x.motivo !== 'uma parada só')) {
    const t = porTec.get(d.tecnicoId) ?? { tecnicoId: d.tecnicoId, nome: tecnicos.find(x => x.id === d.tecnicoId)?.nome ?? 'Técnico', dias: 0, naHora: 0 }
    t.dias++
    if (d.serve) t.naHora++
    porTec.set(d.tecnicoId, t)
  }

  return {
    desde: periodo.desde, ate: periodo.ate,
    diasLidos: dias.length, diasQueServem: bons.length,
    porTecnico: [...porTec.values()].sort((a, b) => a.naHora / a.dias - b.naHora / b.dias || a.nome.localeCompare(b.nome, 'pt-BR')),
    propostas, aprendidos,
    erroAtual: antes.erro, erroAprendido: depois.erro, viesAtual: antes.vies, viesAprendido: depois.vies,
  }
}

/** Os parâmetros de hoje com só as propostas escolhidas. */
export function comAsPropostas(p: ParametrosNop, a: Aprendizado, chaves: Set<Proposta['chave']>): ParametrosNop {
  const out: ParametrosNop = { ...p, porTipo: { ...p.porTipo } }
  for (const pr of a.propostas) {
    if (!chaves.has(pr.chave)) continue
    if (pr.chave === 'velocidades') {
      out.velocidadeCidade = a.aprendidos.velocidadeCidade
      out.velocidadeEstrada = a.aprendidos.velocidadeEstrada
    } else if (pr.chave.startsWith('saida.')) {
      const tid = pr.chave.slice('saida.'.length)
      out.saidaPorTecnico = { ...out.saidaPorTecnico, [tid]: a.aprendidos.saidaPorTecnico[tid] }
    } else if (pr.chave.startsWith('porTipo.')) {
      const t = pr.chave.slice('porTipo.'.length) as Tipo
      out.porTipo[t] = a.aprendidos.porTipo[t]
    } else {
      ;(out as unknown as Record<string, unknown>)[pr.chave] = (a.aprendidos as unknown as Record<string, unknown>)[pr.chave]
    }
  }
  return out
}

/** O erro da previsão do fim do dia, nos dias que servem, com estes parâmetros. */
export function provar(concluidas: Demanda[], p: ParametrosNop, inicios?: Inicios): { erro: number | null; vies: number | null } {
  return medirErro(diasReais(concluidas, inicios).filter(d => d.serve), p)
}
