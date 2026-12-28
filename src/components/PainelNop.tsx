// A caixinha do NOP no Pré-roteiro: o dia de cada técnico simulado, o que não
// cabe e o que dá para fazer. Abre e fecha (lembrado no aparelho). A conta é
// de `lib/nop.ts`; aqui só se mostra e, quando a pessoa aceita, se aplica com
// as mesmas ações que o Pré-roteiro já usa (reordenar, atribuir).
import { AlertTriangle, Bot, CheckCircle2, ChevronDown, ChevronRight, GraduationCap, Info, Settings2, Sparkles, Wand2 } from 'lucide-react'
import { AprendizadoNop } from './AprendizadoNop'
import { useCallback, useEffect, useState } from 'react'
import { useToast } from '../hooks/useToast'
import { REGIAO_LABEL } from '../lib/regioes'
import { fmtData } from '../lib/format'
import {
  duracao, paraHora, paraMinutos, PARAMETROS_PADRAO,
  type AvaliacaoDoDia, type Aviso, type ParametrosNop, type RoteiroAvaliado, type Situacao, type Sugestao,
} from '../lib/nop'
import { gravarParametrosNop, lerParametrosNop, type ParametrosGravados } from '../lib/nop-parametros'
import type { Demanda, Tecnico, Tipo } from '../lib/types'
import { Botao, Campo, Confirmar, Input, Modal, cx } from './ui'

const LEMBRA_ABERTO = 'nop:aberto'

/** Os parâmetros do NOP, lidos uma vez e relidos depois de um ajuste. */
export function useParametrosNop() {
  const [estado, setEstado] = useState<ParametrosGravados>({ parametros: PARAMETROS_PADRAO, em: null, por: null, semTabela: false })
  const recarregar = useCallback(async () => {
    try { setEstado(await lerParametrosNop()) } catch { /* fica o padrão */ }
  }, [])
  useEffect(() => { recarregar() }, [recarregar])
  return { ...estado, recarregar }
}

export const COR_SITUACAO: Record<Situacao, { ponto: string; chip: string; rotulo: string }> = {
  ok: { ponto: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200', rotulo: 'Coerente' },
  apertado: { ponto: 'bg-amber-500', chip: 'bg-amber-50 text-amber-800 ring-amber-200', rotulo: 'Apertado' },
  estoura: { ponto: 'bg-red-500', chip: 'bg-red-50 text-red-800 ring-red-200', rotulo: 'Não cabe' },
}

/** O selo do NOP no cartão do técnico: o semáforo e a hora de voltar. */
export function SeloNop({ r }: { r: RoteiroAvaliado }) {
  const c = COR_SITUACAO[r.sim.situacao]
  return (
    <span title={`NOP: ${c.rotulo.toLowerCase()} — volta à base às ${paraHora(r.sim.chegadaNaBase)}`}
      className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', c.chip)}>
      <span className={cx('h-2 w-2 rounded-full', c.ponto)} />NOP · volta {paraHora(r.sim.chegadaNaBase)}
    </span>
  )
}

const ICONE: Record<Aviso['gravidade'], React.ReactNode> = {
  alerta: <AlertTriangle size={13} className="mt-0.5 shrink-0 text-red-600" />,
  atencao: <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-600" />,
  dica: <Info size={13} className="mt-0.5 shrink-0 text-slate-400" />,
}

export function ListaDeAvisos({ avisos }: { avisos: Aviso[] }) {
  if (!avisos.length) return null
  return (
    <ul className="space-y-1">
      {avisos.map((a, i) => <li key={i} className="flex gap-1.5 text-[12.5px] text-slate-700">{ICONE[a.gravidade]}<span>{a.texto}</span></li>)}
    </ul>
  )
}

export function PainelNop({ avaliacao, parametros, podeAplicar, podeAjustar, onReordenar, onMover, todasAsDatas, tecnicos }: {
  /** Para o "O que o NOP aprendeu" dizer quem conclui na hora. */
  tecnicos: Tecnico[]
  /** A avaliação do dia escolhido; nulo quando a tela mostra todas as datas. */
  avaliacao: AvaliacaoDoDia | null
  parametros: ReturnType<typeof useParametrosNop>
  podeAplicar: boolean
  podeAjustar: boolean
  onReordenar(naOrdem: Demanda[]): Promise<unknown>
  onMover(ids: string[], tecnicoId: string, veiculo: string | null, novaOrdemDoOutro: Demanda[]): Promise<unknown>
  todasAsDatas: boolean
}) {
  const { toast, erro } = useToast()
  const [aberto, setAberto] = useState(() => { try { return localStorage.getItem(LEMBRA_ABERTO) !== '0' } catch { return true } })
  const [abertos, setAbertos] = useState<Set<string>>(new Set())
  const [confirmar, setConfirmar] = useState<Sugestao | null>(null)
  const [ajustando, setAjustando] = useState(false)
  const [aprendendo, setAprendendo] = useState(false)
  const alternar = () => setAberto(a => { const n = !a; try { localStorage.setItem(LEMBRA_ABERTO, n ? '1' : '0') } catch { /* sem armazenamento */ } return n })

  const roteiros = avaliacao?.roteiros ?? []
  const conta = { ok: 0, apertado: 0, estoura: 0 }
  for (const r of roteiros) conta[r.sim.situacao]++
  const p = parametros.parametros

  const aplicar = async (s: Sugestao) => {
    try {
      if (s.tipo === 'reordenar') { await onReordenar(s.novaOrdem.flat()); toast('Paradas reordenadas pelo NOP.') }
      else if (s.tipo === 'mover') { await onMover(s.itens.map(d => d.id), s.paraTecnicoId, s.paraVeiculo, s.novaOrdemDoOutro.flat()); toast('Parada passada para o outro técnico.') }
    } catch (e) { erro(e) }
  }

  return (
    <section className="mb-3 overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
      <button type="button" onClick={alternar} className="flex w-full flex-wrap items-center gap-2 px-4 py-2.5 text-left hover:bg-slate-50">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1a56db] text-white"><Bot size={16} /></span>
        <span className="text-[14px] font-bold text-slate-900">NOP</span>
        <span className="text-[12.5px] text-slate-500">
          {todasAsDatas ? 'avalia um dia por vez — escolha a data' : avaliacao ? `avaliação de ${fmtData(avaliacao.data)}` : ''}
        </span>
        {!todasAsDatas && roteiros.length > 0 && (
          <span className="flex flex-wrap items-center gap-1.5">
            {(['estoura', 'apertado', 'ok'] as Situacao[]).filter(s => conta[s]).map(s => (
              <span key={s} className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', COR_SITUACAO[s].chip)}>
                <span className={cx('h-2 w-2 rounded-full', COR_SITUACAO[s].ponto)} />{conta[s]} {COR_SITUACAO[s].rotulo.toLowerCase()}
              </span>
            ))}
            {!!avaliacao?.sugestoes.length && <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-200"><Sparkles size={11} />{avaliacao.sugestoes.length} sugest{avaliacao.sugestoes.length === 1 ? 'ão' : 'ões'}</span>}
          </span>
        )}
        <span className="ml-auto text-slate-400">{aberto ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
      </button>

      {aberto && !todasAsDatas && avaliacao && (
        <div className="space-y-3 border-t border-slate-100 px-4 py-3">
          {!roteiros.length && <p className="text-[13px] text-slate-500">Nenhum roteiro neste dia ainda. Atribua técnico e data no Planejamento e o NOP avalia aqui.</p>}

          {avaliacao.sugestoes.length > 0 && (
            <div className="space-y-2 rounded-lg bg-violet-50/60 p-3 ring-1 ring-violet-100">
              <h3 className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-violet-800"><Sparkles size={13} />O que o NOP sugere</h3>
              {avaliacao.sugestoes.map((s, i) => (
                <div key={i} className="flex flex-wrap items-start gap-2 rounded-md bg-white px-3 py-2 ring-1 ring-violet-100">
                  <p className="min-w-0 flex-1 text-[13px] text-slate-800">{s.texto}</p>
                  {s.tipo !== 'dividir' && podeAplicar && (s.tipo === 'reordenar' || s.aplicavel) && (
                    <Botao tamanho="sm" variante="primario" onClick={() => setConfirmar(s)}><Wand2 size={12} />Aplicar</Botao>
                  )}
                  {s.tipo === 'mover' && !s.aplicavel && <span className="text-[11.5px] text-amber-700">Não aplico sozinho: {s.motivoSemAplicar}.</span>}
                </div>
              ))}
            </div>
          )}

          {roteiros.length > 0 && (
            <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
              {roteiros.map(r => {
                const c = COR_SITUACAO[r.sim.situacao]
                const exp = abertos.has(r.tecnicoId)
                return (
                  <li key={r.tecnicoId}>
                    <button type="button" className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left hover:bg-slate-50"
                      onClick={() => setAbertos(a => { const n = new Set(a); if (n.has(r.tecnicoId)) n.delete(r.tecnicoId); else n.add(r.tecnicoId); return n })}>
                      <span className={cx('h-2.5 w-2.5 rounded-full', c.ponto)} />
                      <span className="text-[13px] font-semibold text-slate-800">{r.tecnico}</span>
                      <span className="text-[12px] text-slate-500">{r.sim.paradas.length} parada(s) · {r.itens.length} item(ns){r.veiculo ? ` · ${r.veiculo}` : ''}</span>
                      <span className={cx('ml-auto rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', c.chip)}>
                        volta {paraHora(r.sim.chegadaNaBase)} · {r.sim.folgaMin >= 0 ? `folga ${duracao(r.sim.folgaMin)}` : `${duracao(-r.sim.folgaMin)} além`}
                      </span>
                      {r.avisos.length > 0 && !exp && <span className="text-[11.5px] text-slate-500">{r.avisos.length} aviso(s)</span>}
                      <span className="text-slate-400">{exp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span>
                    </button>
                    {exp && (
                      <div className="space-y-2 bg-slate-50/60 px-3 pb-3 pt-1">
                        <ListaDeAvisos avisos={r.avisos} />
                        <ol className="space-y-0.5 text-[12.5px] text-slate-700">
                          <li className="text-slate-500">{r.saida} · sai da base em Nova Iguaçu{r.saida !== p.inicio ? ' (a saída dele)' : ''}</li>
                          {r.sim.paradas.map(x => (
                            <li key={x.n}>
                              {x.almocoAntes && <div className="text-slate-500">· almoço ({duracao(p.almocoMin)})</div>}
                              <span className={cx('font-mono', x.saida > paraMinutos(p.fim) && 'text-red-700')}>{paraHora(x.chegada)}–{paraHora(x.saida)}</span>{' '}
                              <b>{x.n}. {x.cliente}</b> <span className="text-slate-500">· {REGIAO_LABEL[x.regiao]} · {x.itens.length} item(ns) · {duracao(x.atendimentoMin)} de serviço, {duracao(x.deslocamentoMin)} de estrada antes</span>
                            </li>
                          ))}
                          <li className={cx('font-semibold', r.sim.folgaMin < 0 ? 'text-red-700' : 'text-slate-700')}>
                            {paraHora(r.sim.chegadaNaBase)} · de volta à base ({duracao(r.sim.voltaMin)} de estrada{r.sim.paradas.every(x => !x.almocoAntes) ? (r.sim.almocoMin ? `, com o almoço de ${duracao(p.almocoMin)}` : '; almoça na base') : ''})
                          </li>
                        </ol>
                        <p className="text-[11.5px] text-slate-500">
                          No total: {duracao(r.sim.atendimentoMin)} de serviço e {duracao(r.sim.deslocamentoMin)} de estrada{r.sim.almocoMin ? `, mais ${duracao(r.sim.almocoMin)} de almoço` : ''}.
                        </p>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {(avaliacao.avisosDoDia.length > 0 || avaliacao.livres.length > 0) && (
            <div className="space-y-1">
              <ListaDeAvisos avisos={avaliacao.avisosDoDia} />
              {avaliacao.livres.length > 0 && (
                <p className="flex gap-1.5 text-[12.5px] text-slate-700"><CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" />
                  Sem roteiro neste dia: {avaliacao.livres.map(t => t.nome).join(', ')} — {avaliacao.livres.length === 1 ? 'pode' : 'podem'} receber parada de quem não cabe.</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 text-[11.5px] text-slate-500">
            <span className="min-w-0 flex-1">
              Como o NOP conta: sai {p.inicio} da base{Object.keys(p.saidaPorTecnico).length ? ` (ou na saída de cada técnico)` : ''} em Nova Iguaçu e volta até {p.fim}, {duracao(p.almocoMin)} de almoço, {p.porParadaMin} min por parada,
              manutenção {p.porTipo['MANUTENÇÃO']} min e troca {p.porTipo.TROCA} min por equipamento; o deslocamento sai da região do local.
              {parametros.em ? ` Ajustado${parametros.por ? ` por ${parametros.por}` : ''} em ${fmtData(parametros.em.slice(0, 10))}.` : ' Tempos padrão.'}
            </span>
            <Botao tamanho="sm" variante="fantasma" onClick={() => setAprendendo(true)}><GraduationCap size={12} />O que o NOP aprendeu</Botao>
            {podeAjustar && <Botao tamanho="sm" variante="fantasma" onClick={() => setAjustando(true)}><Settings2 size={12} />Ajustar tempos</Botao>}
          </div>
        </div>
      )}

      <Confirmar aberto={!!confirmar} titulo="Aplicar a sugestão do NOP" confirmarTexto="Aplicar"
        texto={confirmar?.texto} onFechar={() => setConfirmar(null)}
        onConfirmar={() => { const s = confirmar!; setConfirmar(null); aplicar(s) }} />
      {aprendendo && <AprendizadoNop atual={p} tecnicos={tecnicos} podeAplicar={podeAjustar} onFechar={() => setAprendendo(false)}
        onAplicado={() => { setAprendendo(false); parametros.recarregar() }} />}
      {ajustando && <AjustarTempos atual={p} tecnicos={tecnicos} semTabela={parametros.semTabela} onFechar={() => setAjustando(false)}
        onGravado={() => { setAjustando(false); parametros.recarregar(); toast('Tempos do NOP ajustados.') }} />}
    </section>
  )
}

const ROTULO_TIPO: [Tipo, string][] = [
  ['MANUTENÇÃO', 'Manutenção'], ['ENTREGA', 'Entrega'], ['LOCACAO', 'Locação'], ['TROCA', 'Troca'], ['RETORNO', 'Retorno'],
  ['RETORNO AO CLIENTE', 'Retorno ao cliente'], ['RETIRADA', 'Retirada'], ['DEVOLUÇÃO', 'Devolução'],
  ['RETIRADA PARA ORÇAMENTO', 'Retirada p/ orçamento'], ['TREINAMENTO', 'Treinamento'], ['ASSINATURA', 'Assinatura'],
  ['SOMENTE ASSINATURA', 'Somente assinatura'], ['IDENTIFICAÇÃO', 'Identificação'],
]

function AjustarTempos({ atual, semTabela, tecnicos, onFechar, onGravado }: { atual: ParametrosNop; semTabela: boolean; tecnicos: Tecnico[]; onFechar(): void; onGravado(): void }) {
  const { erro } = useToast()
  const [p, setP] = useState<ParametrosNop>(atual)
  const [gravando, setGravando] = useState(false)
  const num = (v: string) => Math.max(0, Number(v.replace(',', '.')) || 0)
  const gravar = async () => {
    setGravando(true)
    try { await gravarParametrosNop(p); onGravado() } catch (e) { erro(e) } finally { setGravando(false) }
  }
  return (
    <Modal aberto titulo="Ajustar os tempos do NOP" largura="max-w-2xl" onFechar={onFechar}
      rodape={<>
        <Botao onClick={() => setP(PARAMETROS_PADRAO)}>Voltar ao padrão</Botao>
        <Botao onClick={onFechar}>Cancelar</Botao>
        <Botao variante="primario" disabled={gravando} onClick={gravar}>{gravando ? 'Gravando…' : 'Gravar'}</Botao>
      </>}>
      {semTabela && <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900 ring-1 ring-amber-200">Falta rodar a migração 0034 no Supabase: o ajuste não grava até lá.</p>}
      <h3 className="mb-2 text-[12px] font-bold uppercase tracking-wider text-slate-500">O dia</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Campo rotulo="Sai da base"><Input type="time" value={p.inicio} onChange={e => setP({ ...p, inicio: e.target.value })} /></Campo>
        <Campo rotulo="Volta até"><Input type="time" value={p.fim} onChange={e => setP({ ...p, fim: e.target.value })} /></Campo>
        <Campo rotulo="Almoço (min)"><Input inputMode="numeric" value={p.almocoMin} onChange={e => setP({ ...p, almocoMin: num(e.target.value) })} /></Campo>
        <Campo rotulo="Apertado abaixo de (min)"><Input inputMode="numeric" value={p.folgaApertadoMin} onChange={e => setP({ ...p, folgaApertadoMin: num(e.target.value) })} /></Campo>
      </div>
      <h3 className="mb-1 mt-4 text-[12px] font-bold uppercase tracking-wider text-slate-500">Saída de cada técnico</h3>
      <p className="mb-2 text-[12px] text-slate-500">Em branco, vale a saída geral. No dia, o NOP conta da hora em que o técnico tocou "Iniciar rota".</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tecnicos.filter(t => t.ativo || p.saidaPorTecnico[t.id]).map(t => (
          <Campo key={t.id} rotulo={t.nome}>
            <Input type="time" value={p.saidaPorTecnico[t.id] ?? ''} onChange={e => {
              const s = { ...p.saidaPorTecnico }
              if (e.target.value) s[t.id] = e.target.value; else delete s[t.id]
              setP({ ...p, saidaPorTecnico: s })
            }} />
          </Campo>
        ))}
      </div>
      <h3 className="mb-2 mt-4 text-[12px] font-bold uppercase tracking-wider text-slate-500">Na parada</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Campo rotulo="Por parada (min)"><Input inputMode="numeric" value={p.porParadaMin} onChange={e => setP({ ...p, porParadaMin: num(e.target.value) })} /></Campo>
        <Campo rotulo="Acessório da mesma OS (min)"><Input inputMode="numeric" value={p.acessorioMin} onChange={e => setP({ ...p, acessorioMin: num(e.target.value) })} /></Campo>
      </div>
      <p className="mb-1.5 mt-3 text-[12px] text-slate-500">Minutos por equipamento, pelo tipo da demanda:</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ROTULO_TIPO.map(([t, r]) => (
          <Campo key={t} rotulo={r}><Input inputMode="numeric" value={p.porTipo[t]} onChange={e => setP({ ...p, porTipo: { ...p.porTipo, [t]: num(e.target.value) } })} /></Campo>
        ))}
      </div>
      <h3 className="mb-2 mt-4 text-[12px] font-bold uppercase tracking-wider text-slate-500">Na estrada</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Campo rotulo="Entre paradas da mesma região (min)"><Input inputMode="numeric" value={p.mesmaRegiaoMin} onChange={e => setP({ ...p, mesmaRegiaoMin: num(e.target.value) })} /></Campo>
        <Campo rotulo="Velocidade na cidade (km/h)"><Input inputMode="numeric" value={p.velocidadeCidade} onChange={e => setP({ ...p, velocidadeCidade: num(e.target.value) })} /></Campo>
        <Campo rotulo="Velocidade na estrada (km/h)"><Input inputMode="numeric" value={p.velocidadeEstrada} onChange={e => setP({ ...p, velocidadeEstrada: num(e.target.value) })} /></Campo>
      </div>
      <p className="mt-3 text-[11.5px] text-slate-500">Cada ajuste fica guardado com quem fez e quando; o anterior não se apaga.</p>
    </Modal>
  )
}
