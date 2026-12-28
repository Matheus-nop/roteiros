// NOP, fase 2: o andamento de hoje ao vivo. A caixinha em Roteiro e a linha do
// técnico no Meu roteiro. A conta é de `lib/nop-andamento.ts`; aqui só se mostra.
import { Bot, CheckCircle2, ChevronDown, ChevronRight, CircleDashed, Clock, Radio } from 'lucide-react'
import { useEffect, useState } from 'react'
import { duracao, paraHora, paraMinutos, type ParametrosNop } from '../lib/nop'
import type { Andamento, AndamentoDoDia, Ritmo, SituacaoAoVivo } from '../lib/nop-andamento'
import type { Inicios } from '../lib/nop-inicio'
import { lerInicios } from '../lib/nop-parametros'
import { COR_SITUACAO, ListaDeAvisos } from './PainelNop'
import { cx } from './ui'

const LEMBRA_ABERTO = 'nop:andamento:aberto'

/** A hora de agora, que anda sozinha de minuto em minuto. */
export function useAgora(): Date {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setAgora(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  return agora
}

/**
 * A hora em que cada técnico tocou "Iniciar rota" hoje. Relê quando `gatilho`
 * muda (a tela passa quantos itens estão em rota: alguém saiu, muda).
 */
export function useIniciosDoDia(data: string | null, gatilho: number): Inicios {
  const [inicios, setInicios] = useState<Inicios>(new Map())
  useEffect(() => {
    if (!data) { setInicios(new Map()); return }
    let vivo = true
    lerInicios(data, data).then(i => { if (vivo) setInicios(i) }).catch(() => null)
    return () => { vivo = false }
  }, [data, gatilho])
  return inicios
}

export const ROTULO_RITMO: Record<Ritmo, { texto: string; chip: string }> = {
  concluido: { texto: 'Concluído', chip: 'bg-slate-100 text-slate-700 ring-slate-200' },
  fora_do_horario: { texto: 'Ficou aberto', chip: 'bg-red-50 text-red-800 ring-red-200' },
  nao_saiu: { texto: 'Não saiu', chip: 'bg-amber-50 text-amber-800 ring-amber-200' },
  sem_noticia: { texto: 'Sem notícia', chip: 'bg-amber-50 text-amber-800 ring-amber-200' },
  atrasado: { texto: 'Atrasado', chip: 'bg-orange-50 text-orange-800 ring-orange-200' },
  no_ritmo: { texto: 'No ritmo', chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  adiantado: { texto: 'Adiantado', chip: 'bg-sky-50 text-sky-800 ring-sky-200' },
}

const desvio = (min: number) => (Math.abs(min) < 5 ? 'no horário' : min > 0 ? `+${duracao(min)}` : `−${duracao(-min)}`)

/** "volta ~15:40 (previsto 15:10, +30min)" */
function textoDaVolta(a: Andamento): string {
  if (a.ritmo === 'concluido') return `terminou${a.ultimaConclusao != null ? ` às ${paraHora(a.ultimaConclusao)}` : ''} · base ~${paraHora(a.voltaProjetada)}`
  if (a.ritmo === 'fora_do_horario') {
    const n = a.paradas.length - a.paradasFeitas
    return `${n} parada${n === 1 ? '' : 's'} em aberto depois do expediente`
  }
  const dif = Math.abs(a.atrasoMin) >= 5 ? ` (previsto ${paraHora(a.plano.chegadaNaBase)}, ${desvio(a.atrasoMin)})` : ''
  return `volta ~${paraHora(a.voltaProjetada)}${dif}`
}

/** O selo do andamento no cartão do técnico. */
export function SeloAndamento({ a }: { a: Andamento }) {
  const c = a.ritmo === 'concluido' ? null : COR_SITUACAO[a.situacao]
  return (
    <span title={`NOP ao vivo: ${ROTULO_RITMO[a.ritmo].texto.toLowerCase()} — ${textoDaVolta(a)}`}
      className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', c?.chip ?? ROTULO_RITMO.concluido.chip)}>
      <Radio size={11} />{ROTULO_RITMO[a.ritmo].texto}{a.ritmo === 'concluido' || a.ritmo === 'fora_do_horario' ? '' : ` · volta ~${paraHora(a.voltaProjetada)}`}
    </span>
  )
}

/** A linha do técnico no Meu roteiro: como ele está e quando volta. */
export function LinhaDoAndamento({ a }: { a: Andamento }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-white/85">
      <Bot size={13} className="text-acento-400" />
      <b className="text-white">NOP:</b>
      <span>{ROTULO_RITMO[a.ritmo].texto.toLowerCase()}</span>
      {a.saiuAs != null && <span>· saiu {paraHora(a.saiuAs)}</span>}
      <span>· {textoDaVolta(a)}</span>
      {a.ritmo !== 'concluido' && a.ritmo !== 'fora_do_horario' && a.situacao === 'estoura' && <span className="font-bold text-red-200">· passa do horário</span>}
    </div>
  )
}

function Barra({ a }: { a: Andamento }) {
  const total = a.paradas.length || 1
  const pct = Math.round((a.paradasFeitas / total) * 100)
  const cor = a.ritmo === 'concluido' ? 'bg-slate-400' : a.situacao === 'estoura' ? 'bg-red-500' : a.situacao === 'apertado' ? 'bg-amber-500' : 'bg-emerald-500'
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-200"><span className={cx('block h-full rounded-full', cor)} style={{ width: `${pct}%` }} /></span>
      <span className="text-[11.5px] tabular-nums text-slate-600">{a.paradasFeitas}/{a.paradas.length} paradas</span>
    </span>
  )
}

export function PainelAndamento({ dia, parametros }: { dia: AndamentoDoDia; parametros: ParametrosNop }) {
  const [aberto, setAberto] = useState(() => { try { return localStorage.getItem(LEMBRA_ABERTO) !== '0' } catch { return true } })
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const alternar = () => setAberto(x => { const n = !x; try { localStorage.setItem(LEMBRA_ABERTO, n ? '1' : '0') } catch { /* sem armazenamento */ } return n })
  const p = parametros
  const conta: Partial<Record<Ritmo | SituacaoAoVivo, number>> = {}
  for (const a of dia.andamentos) {
    if (a.ritmo !== 'concluido' && a.ritmo !== 'fora_do_horario' && a.situacao === 'estoura') conta.estoura = (conta.estoura ?? 0) + 1
    conta[a.ritmo] = (conta[a.ritmo] ?? 0) + 1
  }
  const chips: { k: string; n: number | undefined; chip: string; texto: string }[] = [
    { k: 'estoura', n: conta.estoura, chip: COR_SITUACAO.estoura.chip, texto: 'não fecha' },
    ...(['fora_do_horario', 'nao_saiu', 'sem_noticia', 'atrasado', 'no_ritmo', 'adiantado', 'concluido'] as Ritmo[])
      .map(r => ({ k: r, n: conta[r], chip: ROTULO_RITMO[r].chip, texto: ROTULO_RITMO[r].texto.toLowerCase() })),
  ]

  return (
    <section className="mb-3 overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
      <button type="button" onClick={alternar} className="flex w-full flex-wrap items-center gap-2 px-4 py-2.5 text-left hover:bg-slate-50">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1a56db] text-white"><Bot size={16} /></span>
        <span className="text-[14px] font-bold text-slate-900">NOP</span>
        <span className="inline-flex items-center gap-1 text-[12.5px] text-slate-500"><Radio size={12} className="text-emerald-600" />andamento de hoje · {paraHora(dia.agora)}</span>
        <span className="flex flex-wrap items-center gap-1.5">
          {chips.filter(c => c.n).map(c => (
            <span key={c.k} className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', c.chip)}>{c.n} {c.texto}</span>
          ))}
        </span>
        <span className="ml-auto text-slate-400">{aberto ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
      </button>

      {aberto && (
        <div className="space-y-3 border-t border-slate-100 px-4 py-3">
          {!dia.andamentos.length && <p className="text-[13px] text-slate-500">Nenhum roteiro hoje.</p>}
          <ListaDeAvisos avisos={dia.avisosDoDia} />

          {dia.andamentos.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
              {dia.andamentos.map(a => {
                const exp = abertos.has(a.tecnicoId)
                const c = a.ritmo === 'concluido' ? null : COR_SITUACAO[a.situacao]
                return (
                  <li key={a.tecnicoId}>
                    <button type="button" className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left hover:bg-slate-50"
                      onClick={() => setAbertos(s => { const n = new Set(s); if (n.has(a.tecnicoId)) n.delete(a.tecnicoId); else n.add(a.tecnicoId); return n })}>
                      <span className={cx('h-2.5 w-2.5 rounded-full', c?.ponto ?? 'bg-slate-400')} />
                      <span className="w-28 truncate text-[13px] font-semibold text-slate-800">{a.tecnico}</span>
                      <Barra a={a} />
                      <span className="text-[11.5px] text-slate-500">{a.itensFeitos}/{a.itensTotal} itens{a.feitosNoLocal ? ` · ${a.feitosNoLocal} no local` : ''}</span>
                      <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', ROTULO_RITMO[a.ritmo].chip)}>{ROTULO_RITMO[a.ritmo].texto}</span>
                      <span className={cx('ml-auto text-[12px] font-semibold', a.ritmo !== 'concluido' && a.situacao === 'estoura' ? 'text-red-700' : 'text-slate-700')}>{textoDaVolta(a)}</span>
                      {a.avisos.length > 0 && !exp && <span className="text-[11.5px] text-slate-500">{a.avisos.length} aviso(s)</span>}
                      <span className="text-slate-400">{exp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
                    </button>
                    {exp && (
                      <div className="space-y-2 bg-slate-50/60 px-3 pb-3 pt-1">
                        <ListaDeAvisos avisos={a.avisos} />
                        <ol className="space-y-0.5 text-[12.5px] text-slate-700">
                          <li className="text-slate-500">
                            {a.saiuAs != null
                              ? <>Saiu da base às <b className="text-slate-700">{paraHora(a.saiuAs)}</b> (Iniciar rota){Math.abs(a.saiuAs - a.saidaPrevista) >= 5 ? ` · a saída prevista era ${paraHora(a.saidaPrevista)}` : ''}</>
                              : <>Sem "Iniciar rota": o NOP conta da saída prevista, {paraHora(a.saidaPrevista)}</>}
                          </li>
                          {a.paradas.map(x => (
                            <li key={x.n} className="flex flex-wrap items-baseline gap-x-1.5">
                              {x.estado === 'feita' ? <CheckCircle2 size={13} className="shrink-0 self-center text-emerald-600" />
                                : x.estado === 'em_andamento' ? <Clock size={13} className="shrink-0 self-center text-sky-600" />
                                : <CircleDashed size={13} className="shrink-0 self-center text-slate-400" />}
                              <b>{x.n}. {x.cliente}</b>
                              <span className="text-slate-500">· {x.local} · {x.feitos}/{x.itens.length}</span>
                              <span className="text-slate-500">· previsto {paraHora(x.chegadaPrevista)}–{paraHora(x.saidaPrevista)}</span>
                              {x.estado === 'feita' && x.concluidaAs != null && (
                                <span className={cx('font-semibold', (x.desvioMin ?? 0) >= 30 ? 'text-orange-700' : (x.desvioMin ?? 0) <= -30 ? 'text-sky-700' : 'text-emerald-700')}>
                                  · concluída {paraHora(x.concluidaAs)} ({desvio(x.desvioMin ?? 0)})
                                </span>
                              )}
                              {x.estado === 'feita' && x.concluidaAs == null && <span className="text-slate-500">· fechada sem hora do dia</span>}
                              {x.estado !== 'feita' && x.saidaProjetada != null && (
                                <span className={cx('font-semibold', x.saidaProjetada > paraMinutos(p.fim) ? 'text-red-700' : 'text-slate-700')}>
                                  · deve terminar ~{paraHora(x.saidaProjetada)}
                                </span>
                              )}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          <p className="border-t border-slate-100 pt-2 text-[11.5px] text-slate-500">
            Como o NOP acompanha: o dia conta da hora em que o técnico tocou "Iniciar rota" (sem ela, da saída prevista dele); a hora de cada "Concluí"
            contra a prevista, e a volta projetada de novo a partir da última parada concluída. Sem GPS — quem não toca "Concluí" na hora parece atrasado. Atualiza sozinho a cada minuto.
          </p>
        </div>
      )}
    </section>
  )
}
