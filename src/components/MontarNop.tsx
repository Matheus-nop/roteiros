// O modo automático do NOP: "monte o dia". Mostra a proposta — quem vai aonde,
// com que veículo, e por quê —, deixa o PCM trocar o técnico de cada parada, o
// veículo de cada técnico, ou tirar a parada; e só grava no "Aplicar". A conta
// é `lib/nop-montar.ts`; as áreas, `lib/nop-areas.ts`.
import { Bot, Lock, MapPinned, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useData } from '../hooks/useData'
import { useToast } from '../hooks/useToast'
import { aprenderAreas, regioesDoTecnico, type Areas } from '../lib/nop-areas'
import { montarDia, separarParaMontar, type DiaMontado } from '../lib/nop-montar'
import { duracao, paraHora, type ParametrosNop } from '../lib/nop'
import { gravarParametrosNop, lerConcluidas } from '../lib/nop-parametros'
import { REGIAO_LABEL, REGIOES, regiaoDe, type Regiao } from '../lib/regioes'
import { STATUS_A_ROTEIRIZAR } from '../lib/status'
import { addDias, diaSemana, fmtDataCurta, hojeISO } from '../lib/format'
import { COR_SITUACAO, ListaDeAvisos } from './PainelNop'
import { Botao, Campo, Input, Modal, Select, Vazio, cx } from './ui'

/** O próximo dia de semana depois de hoje: sábado e domingo não se montam sozinhos. */
export function proximoDiaUtil(hoje = hojeISO()): string {
  let d = addDias(hoje, 1)
  while ([0, 6].includes(new Date(`${d}T12:00:00`).getDay())) d = addDias(d, 1)
  return d
}

const PERIODO_DIAS = 90

export function MontarNop({ parametros, onFechar, onGravarAreas }: {
  parametros: ParametrosNop
  onFechar(): void
  onGravarAreas(): void
}) {
  const { demandas, tecnicos, veiculos, acoes } = useData()
  const { toast, erro } = useToast()
  const [data, setData] = useState(proximoDiaUtil)
  const ativos = useMemo(() => tecnicos.filter(t => t.ativo).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [tecnicos])
  const [fora, setFora] = useState<Set<string>>(new Set())
  const [forcar, setForcar] = useState<Map<string, string | null>>(new Map())
  const [veiculosEscolhidos, setVeiculos] = useState<Record<string, string | null>>({})
  const [aba, setAba] = useState<'proposta' | 'areas'>('proposta')
  const [areas, setAreas] = useState<Areas | null>(null)
  const [falha, setFalha] = useState<string | null>(null)
  const [aplicando, setAplicando] = useState(false)

  useEffect(() => {
    let vivo = true
    const hoje = hojeISO()
    lerConcluidas(addDias(hoje, -PERIODO_DIAS), hoje)
      .then(c => { if (vivo) setAreas(aprenderAreas(c)) })
      .catch(e => { if (vivo) { setFalha(e instanceof Error ? e.message : String(e)); setAreas(aprenderAreas([])) } })
    return () => { vivo = false }
  }, [])

  // Trocou o dia: o que se escolheu valia para o outro.
  useEffect(() => { setForcar(new Map()); setVeiculos({}) }, [data])

  const doDia = useMemo(() => ativos.filter(t => !fora.has(t.id)), [ativos, fora])
  const { candidatas, jaNoDia } = useMemo(() => separarParaMontar(demandas, data), [demandas, data])
  const montagem = useMemo(() => (areas
    ? montarDia({ data, candidatas, jaNoDia, tecnicos: doDia, todosOsTecnicos: tecnicos, p: parametros, areas, forcar, veiculos: veiculosEscolhidos })
    : null), [areas, data, candidatas, jaNoDia, doDia, tecnicos, parametros, forcar, veiculosEscolhidos])

  const trocar = (chave: string, para: string) => setForcar(m => {
    const n = new Map(m)
    if (para === '' || para === '__nop') n.delete(chave)
    else n.set(chave, para === '__fora' ? null : para)
    return n
  })

  const candIds = useMemo(() => new Set(candidatas.map(d => d.id)), [candidatas])
  const aplicar = async () => {
    if (!montagem) return
    setAplicando(true)
    try {
      let itens = 0
      let tecs = 0
      for (const dia of montagem.dias) {
        const todos = dia.paradas.flatMap(x => x.itens)
        const novos = todos.filter(d => candIds.has(d.id))
        if (novos.length) {
          await acoes.atribuir(novos.map(d => d.id), { tecnico_id: dia.tecnicoId, veiculo: dia.veiculo, data_planejada: data })
          // O que estava roteirizado sem roteiro volta ao planejamento: o roteiro se gera no Pré-roteiro.
          const presos = novos.filter(d => d.status === 'ROTEIRIZADO').map(d => d.id)
          if (presos.length) await acoes.definirStatus(presos, 'AGUARDANDO_ROTEIRIZACAO')
          itens += novos.length
          tecs++
        }
        // O veículo trocado vale para o dia inteiro dele — no que ainda é planejamento.
        const aTrocar = todos.filter(d => !candIds.has(d.id) && STATUS_A_ROTEIRIZAR.includes(d.status) && d.veiculo !== dia.veiculo)
        if (dia.tecnicoId in veiculosEscolhidos && aTrocar.length) await acoes.atribuir(aTrocar.map(d => d.id), { veiculo: dia.veiculo })
        // A ordem do NOP, quando o dia ainda é todo planejamento (o roteirizado já está na mão de alguém).
        if (novos.length && todos.every(d => candIds.has(d.id) || STATUS_A_ROTEIRIZAR.includes(d.status))) await acoes.reordenar(todos)
      }
      toast(itens ? `NOP montou ${fmtDataCurta(data)}: ${itens} item(ns) para ${tecs} técnico(s). Confira no Pré-roteiro.`
        : trocasDeVeiculo ? `Veículo trocado em ${fmtDataCurta(data)}.` : 'Nada a gravar.')
      onFechar()
    } catch (e) { erro(e) } finally { setAplicando(false) }
  }

  // O veículo trocado de quem já tinha o dia: também é coisa a gravar.
  const trocasDeVeiculo = useMemo(() => (montagem?.dias ?? []).reduce((n, dia) => n + (dia.tecnicoId in veiculosEscolhidos
    ? dia.paradas.flatMap(x => x.itens).filter(d => !candIds.has(d.id) && STATUS_A_ROTEIRIZAR.includes(d.status) && d.veiculo !== dia.veiculo).length
    : 0), 0), [montagem, veiculosEscolhidos, candIds])
  const aGravar = (montagem?.distribuidos ?? 0) + trocasDeVeiculo

  const sobrasAtivas = montagem?.sobras.filter(s => !s.tirada) ?? []
  const tiradas = montagem?.sobras.filter(s => s.tirada) ?? []

  return (
    <Modal aberto largura="max-w-6xl" onFechar={onFechar}
      titulo="NOP · montar o dia"
      rodape={<>
        <Botao onClick={onFechar}>Fechar</Botao>
        {aba === 'proposta' && montagem && !aGravar && (
          <p className="mr-auto max-w-xl text-[12px] text-amber-800">
            {montagem.sobras.length
              ? 'Nada novo para gravar: o que já estava no dia fica, e o que sobrou não coube. Use “Pôr com…” para pôr mesmo assim, tire uma parada do dia de alguém, ou escolha outro dia.'
              : 'Nada novo para gravar: não há demanda esperando planejamento para este dia.'}
          </p>
        )}
        {aba === 'proposta' && (
          <Botao variante="primario" disabled={aplicando || !aGravar} onClick={aplicar}>
            <Wand2 size={14} />{aplicando ? 'Gravando…'
              : `Aplicar${montagem?.distribuidos ? ` (${montagem.distribuidos} itens)` : trocasDeVeiculo ? ' (veículo)' : ''}`}
          </Botao>
        )}
      </>}>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Campo rotulo="Dia">
          <Input type="date" value={data} onChange={e => e.target.value && setData(e.target.value)} />
        </Campo>
        <div className="min-w-0 flex-1">
          <p className="mb-1 text-[12px] font-medium text-slate-600">Quem trabalha neste dia <span className="font-normal text-slate-400">(toque para tirar quem está de folga ou férias)</span></p>
          <div className="flex flex-wrap gap-1.5">
            {ativos.map(t => {
              const fica = !fora.has(t.id)
              return (
                <button key={t.id} onClick={() => setFora(s => { const n = new Set(s); if (fica) n.add(t.id); else n.delete(t.id); return n })}
                  className={cx('rounded-full px-2.5 py-1 text-[12px] font-medium ring-1 transition',
                    fica ? 'bg-brand-50 text-brand-800 ring-brand-200' : 'bg-white text-slate-400 line-through ring-slate-200')}>
                  {t.nome}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <div className="mb-3 flex gap-1 border-b border-slate-200">
        {([['proposta', 'Proposta'], ['areas', 'Áreas dos técnicos']] as const).map(([id, r]) => (
          <button key={id} onClick={() => setAba(id)}
            className={cx('-mb-px border-b-2 px-3 py-1.5 text-[13px] font-semibold', aba === id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800')}>{r}</button>
        ))}
      </div>

      {falha && <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900 ring-1 ring-amber-200">Não li o histórico ({falha}): a proposta sai só pelo tempo, sem as áreas.</p>}
      {!montagem ? <p className="py-10 text-center text-sm text-slate-500"><Bot size={16} className="mr-1 inline" />Lendo o histórico de {PERIODO_DIAS} dias…</p>
        : aba === 'areas' ? <AreasDosTecnicos areas={areas!} parametros={parametros} tecnicos={ativos} onGravado={onGravarAreas} />
        : (
          <div className="space-y-3">
            <p className="text-[13px] text-slate-700">
              <b>{diaSemana(data)}, {fmtDataCurta(data)}</b> · {candidatas.length} item(ns) a roteirizar sem técnico ou sem data.
              {' '}O NOP distribuiu <b>{montagem.distribuidos}</b> entre {montagem.dias.filter(x => x.novos).length} técnico(s)
              {sobrasAtivas.length ? <>; <b className="text-amber-800">{sobrasAtivas.reduce((s, x) => s + x.itens.length, 0)}</b> ficam para outro dia</> : ''}.
            </p>
            <ListaDeAvisos avisos={montagem.avisos} />
            {!candidatas.length && <Vazio titulo="Nada a distribuir" texto="Não há demanda a roteirizar sem técnico ou sem data até este dia. Envie da Fila para o Planejamento primeiro." />}
            {!!candidatas.length && (
              <div className="grid gap-3 lg:grid-cols-2">
                {montagem.dias.filter(x => x.paradas.length).map(dia => (
                  <CartaoDoDia key={dia.tecnicoId} dia={dia} candIds={candIds} tecnicos={doDia} veiculos={veiculos.filter(v => v.ativo).map(v => v.nome)}
                    onVeiculo={v => setVeiculos(s => ({ ...s, [dia.tecnicoId]: v || null }))} onTrocar={trocar} />
                ))}
              </div>
            )}
            {!!candidatas.length && montagem.dias.some(x => !x.paradas.length) && (
              <p className="text-[12.5px] text-slate-500">Sem nada no dia: {montagem.dias.filter(x => !x.paradas.length).map(x => x.tecnico).join(', ')}.</p>
            )}
            {!!(sobrasAtivas.length + tiradas.length) && (
              <div className="rounded-lg ring-1 ring-amber-200">
                <h3 className="rounded-t-lg bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-900">Fica para outro dia</h3>
                <ul className="divide-y divide-slate-100">
                  {[...sobrasAtivas, ...tiradas].map(s => (
                    <li key={s.chave} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[12.5px]">
                      <div className="min-w-0 flex-1">
                        <b className="text-slate-800">{s.itens[0].cliente_nome ?? '—'}</b> <span className="text-slate-500">· {s.itens[0].local ?? 'sem local'} · {s.itens.length} item(ns)</span>
                        <p className="text-[11.5px] text-amber-800">{s.motivo}</p>
                      </div>
                      <Select className="w-44" value="" onChange={e => e.target.value && trocar(s.chave, e.target.value)}>
                        <option value="">Pôr com…</option>
                        {doDia.map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
                        {s.tirada && <option value="__nop">Devolver ao NOP</option>}
                      </Select>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-[11.5px] text-slate-500">
              Como o NOP monta: CRÍTICA e URGENTE primeiro, depois a mais antiga; cada parada vai para quem ela custa menos tempo no dia, descontada a área dele
              (onde ele atende e de que cliente cuida nos últimos {PERIODO_DIAS} dias, e as áreas fixas). Só entra o que cabe até as {parametros.fim}.
              O que já estava no dia fica como está. Nada é gravado até o Aplicar; depois, o roteiro se gera no Pré-roteiro, como sempre.
            </p>
          </div>
        )}
    </Modal>
  )
}

function CartaoDoDia({ dia, candIds, tecnicos, veiculos, onVeiculo, onTrocar }: {
  dia: DiaMontado
  candIds: Set<string>
  tecnicos: { id: string; nome: string }[]
  veiculos: string[]
  onVeiculo(v: string): void
  onTrocar(chave: string, para: string): void
}) {
  const c = COR_SITUACAO[dia.sim.situacao]
  return (
    <div className="rounded-lg ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2">
        <b className="text-[14px] text-slate-900">{dia.tecnico}</b>
        <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', c.chip)}><span className={cx('h-2 w-2 rounded-full', c.ponto)} />{c.rotulo}</span>
        <span className="whitespace-nowrap text-[12px] text-slate-500">sai {dia.saida} · volta {paraHora(dia.sim.chegadaNaBase)}{dia.sim.folgaMin >= 0 ? ` · folga ${duracao(dia.sim.folgaMin)}` : ''}</span>
        <Select className="ml-auto w-44" value={dia.veiculo ?? ''} onChange={e => onVeiculo(e.target.value)} title="Veículo do dia">
          <option value="">— Sem veículo —</option>
          {veiculos.map(v => <option key={v} value={v}>{v}</option>)}
          {dia.veiculo && !veiculos.includes(dia.veiculo) && <option value={dia.veiculo}>{dia.veiculo}</option>}
        </Select>
      </div>
      <ol className="divide-y divide-slate-100">
        {dia.paradas.map((ps, i) => {
          const novos = ps.itens.filter(d => candIds.has(d.id)).length
          return (
            <li key={ps.chave} className="flex gap-2 px-3 py-1.5 text-[12.5px]">
              <span className="mt-0.5 w-5 shrink-0 text-right font-semibold text-slate-400">{i + 1}.</span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-1.5">
                  <b className="text-slate-800">{ps.itens[0].cliente_nome ?? '—'}</b>
                  <span className="text-slate-500">· {ps.itens[0].local ?? 'sem local'}</span>
                  <span className="text-slate-400">· {REGIAO_LABEL[regiaoDe(ps.itens[0].local)]}</span>
                  <span className="text-slate-500">· {ps.itens.length} item(ns)</span>
                  {novos > 0
                    ? <span className="rounded bg-violet-50 px-1.5 text-[10.5px] font-semibold text-violet-800 ring-1 ring-violet-200">{novos === ps.itens.length ? 'NOP' : `+${novos} do NOP`}</span>
                    : <span className="rounded bg-slate-100 px-1.5 text-[10.5px] font-semibold text-slate-600">já estava</span>}
                  {ps.itens.some(d => d.prioridade === 'CRÍTICA' || d.prioridade === 'URGENTE') && <span className="rounded bg-red-50 px-1.5 text-[10.5px] font-semibold text-red-800 ring-1 ring-red-200">urgente</span>}
                </div>
                {novos > 0 && <p className="text-[11.5px] text-slate-500">{ps.porque.join(' · ')}</p>}
                {novos > 0 && !!ps.contra.length && <p className="text-[11.5px] text-amber-800">{ps.contra.join(' · ')}</p>}
              </div>
              {novos > 0 && (
                <Select className="h-7 w-36 shrink-0 py-0 text-[12px]" value="" onChange={e => e.target.value && onTrocar(ps.chave, e.target.value)} title="Mudar o técnico desta parada">
                  <option value="">Mudar…</option>
                  {tecnicos.filter(t => t.id !== dia.tecnicoId).map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
                  <option value="__fora">Deixar para outro dia</option>
                  {ps.forcada && <option value="__nop">Devolver ao NOP</option>}
                </Select>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** As áreas: o que o histórico diz de cada técnico, e as regiões que o PCM fixa. */
function AreasDosTecnicos({ areas, parametros, tecnicos, onGravado }: {
  areas: Areas
  parametros: ParametrosNop
  tecnicos: { id: string; nome: string }[]
  onGravado(): void
}) {
  const { toast, erro } = useToast()
  const [fixas, setFixas] = useState<Record<string, Regiao[]>>(parametros.areasFixas)
  const [gravando, setGravando] = useState(false)
  const mudou = JSON.stringify(fixas) !== JSON.stringify(parametros.areasFixas)
  const alternar = (tid: string, r: Regiao) => setFixas(f => {
    const atual = f[tid] ?? []
    const novo = atual.includes(r) ? atual.filter(x => x !== r) : [...atual, r]
    const out = { ...f }
    if (novo.length) out[tid] = novo
    else delete out[tid]
    return out
  })
  const gravar = async () => {
    setGravando(true)
    try { await gravarParametrosNop({ ...parametros, areasFixas: fixas }); toast('Áreas fixas gravadas.'); onGravado() } catch (e) { erro(e) } finally { setGravando(false) }
  }
  return (
    <div className="space-y-3">
      <p className="text-[12.5px] text-slate-600">
        <MapPinned size={13} className="mr-1 inline text-slate-400" />
        O NOP lê onde cada técnico atendeu nos últimos {PERIODO_DIAS} dias ({areas.visitas} visitas: técnico, dia e local). A porcentagem é a fatia dele nas visitas da região.
        Toque numa região para <b>fixar</b> para o técnico: região fixada é dele, e quem tem área fixa só sai dela quando não há outro jeito.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-500"><th className="py-1 pr-3">Técnico</th><th className="py-1">Regiões (toque para fixar)</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {tecnicos.map(t => {
              const doHist = new Map(regioesDoTecnico(areas, t.id).map(x => [x.regiao, x]))
              const visitas = areas.porTecnico.get(t.id)?.visitas ?? 0
              const deles = fixas[t.id] ?? []
              const mostrar = REGIOES.filter(r => r !== 'OUTRAS' && (doHist.has(r) || deles.includes(r)))
              const resto = REGIOES.filter(r => r !== 'OUTRAS' && !mostrar.includes(r))
              return (
                <tr key={t.id} className="align-top">
                  <td className="whitespace-nowrap py-2 pr-3"><b className="text-slate-800">{t.nome}</b><div className="text-[11px] text-slate-400">{visitas} visita(s)</div></td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1">
                      {mostrar.sort((a, b) => (doHist.get(b)?.visitas ?? 0) - (doHist.get(a)?.visitas ?? 0)).map(r => {
                        const h = doHist.get(r)
                        const fixa = deles.includes(r)
                        return (
                          <button key={r} onClick={() => alternar(t.id, r)}
                            className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] ring-1',
                              fixa ? 'bg-brand-600 font-semibold text-white ring-brand-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>
                            {fixa && <Lock size={10} />}{REGIAO_LABEL[r]}
                            {h && <span className={fixa ? 'text-white/80' : 'text-slate-400'}>{Math.round(h.daRegiao * 100)}% · {h.visitas}</span>}
                          </button>
                        )
                      })}
                      {!!resto.length && (
                        <select className="rounded-full bg-white px-2 py-0.5 text-[11.5px] text-slate-500 ring-1 ring-slate-200" value="" onChange={e => e.target.value && alternar(t.id, e.target.value as Regiao)}>
                          <option value="">+ fixar outra</option>
                          {resto.map(r => <option key={r} value={r}>{REGIAO_LABEL[r]}</option>)}
                        </select>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end gap-2">
        {mudou && <Botao onClick={() => setFixas(parametros.areasFixas)}>Desfazer</Botao>}
        <Botao variante="primario" disabled={!mudou || gravando} onClick={gravar}><Lock size={13} />{gravando ? 'Gravando…' : 'Gravar áreas fixas'}</Botao>
      </div>
    </div>
  )
}
