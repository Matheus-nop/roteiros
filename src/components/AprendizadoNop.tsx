// NOP, fase 3: o que ele aprendeu com o histórico. Lê as conclusões dos
// últimos dias, propõe os tempos novos, prova a proposta (o erro de prever o fim
// dos dias passados, antes e depois) e, se o PCM quiser, grava — na mesma
// tabela dos ajustes à mão (0034), uma linha nova, a última vale.
import { GraduationCap, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useToast } from '../hooks/useToast'
import { addDias, fmtData, hojeISO } from '../lib/format'
import { duracao, type ParametrosNop } from '../lib/nop'
import { aprender, comAsPropostas, MINIMO_DE_AMOSTRAS, provar, type Aprendizado, type Proposta } from '../lib/nop-aprendizado'
import { gravarParametrosNop, lerConcluidas, lerInicios } from '../lib/nop-parametros'
import type { Inicios } from '../lib/nop-inicio'
import type { Demanda, Tecnico } from '../lib/types'
import { Botao, Modal, Select, cx } from './ui'

const PERIODOS = [30, 60, 90] as const

/** "erra 1h35 (prevê o fim 1h30 antes do que acontece)" */
function textoDoErro(erro: number | null, vies: number | null): string {
  if (erro == null) return '—'
  const lado = vies == null || Math.abs(vies) < 10 ? '' : vies > 0 ? ` — prevê o fim ${duracao(vies)} antes do que acontece` : ` — prevê o fim ${duracao(-vies)} depois do que acontece`
  return `${duracao(erro)} em média${lado}`
}

export function AprendizadoNop({ atual, tecnicos, podeAplicar, onFechar, onAplicado }: {
  atual: ParametrosNop
  tecnicos: Tecnico[]
  podeAplicar: boolean
  onFechar(): void
  onAplicado(): void
}) {
  const { toast, erro } = useToast()
  const [dias, setDias] = useState<(typeof PERIODOS)[number]>(60)
  const [concluidas, setConcluidas] = useState<Demanda[] | null>(null)
  const [inicios, setInicios] = useState<Inicios>(new Map())
  const [falha, setFalha] = useState<string | null>(null)
  const [marcadas, setMarcadas] = useState<Set<Proposta['chave']>>(new Set())
  const [gravando, setGravando] = useState(false)
  const ate = addDias(hojeISO(), -1)
  const desde = addDias(hojeISO(), -dias)

  useEffect(() => {
    let vivo = true
    setConcluidas(null); setFalha(null)
    // A hora do "Iniciar rota" ajuda, mas não é obrigatória: sem ela, a saída se deduz.
    Promise.all([lerConcluidas(desde, ate), lerInicios(desde, ate).catch(() => new Map() as Inicios)])
      .then(([c, i]) => { if (vivo) { setInicios(i); setConcluidas(c) } })
      .catch(e => { if (vivo) setFalha(e instanceof Error ? e.message : String(e)) })
    return () => { vivo = false }
  }, [desde, ate])

  const a: Aprendizado | null = useMemo(
    () => (concluidas ? aprender(concluidas, atual, tecnicos, { desde, ate }, inicios) : null),
    [concluidas, atual, tecnicos, desde, ate, inicios],
  )
  useEffect(() => { setMarcadas(new Set(a?.propostas.map(p => p.chave) ?? [])) }, [a])
  const escolhidos = useMemo(() => (a ? comAsPropostas(atual, a, marcadas) : atual), [a, atual, marcadas])
  const prova = useMemo(() => (concluidas && a ? provar(concluidas, escolhidos, inicios) : null), [concluidas, a, escolhidos, inicios])

  const aplicar = async () => {
    if (!a || !marcadas.size) return
    setGravando(true)
    try {
      await gravarParametrosNop(escolhidos)
      toast(`NOP: ${marcadas.size} tempo(s) aprendido(s) em uso.`)
      onAplicado()
    } catch (e) { erro(e) } finally { setGravando(false) }
  }

  return (
    <Modal aberto titulo="O que o NOP aprendeu" largura="max-w-3xl" onFechar={onFechar}
      rodape={<>
        <Botao onClick={onFechar}>Fechar</Botao>
        {podeAplicar && a && a.propostas.length > 0 && (
          <Botao variante="primario" disabled={!marcadas.size || gravando} onClick={aplicar}>
            <Wand2 size={14} />{gravando ? 'Gravando…' : `Usar ${marcadas.size === a.propostas.length ? 'os tempos aprendidos' : `os ${marcadas.size} marcados`}`}
          </Botao>
        )}
      </>}>
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-slate-600">
        <GraduationCap size={16} className="text-[#1a56db]" />
        Das conclusões dos roteiros dos últimos
        <Select value={dias} onChange={e => setDias(Number(e.target.value) as typeof dias)} className="w-24">
          {PERIODOS.map(p => <option key={p} value={p}>{p} dias</option>)}
        </Select>
        <span className="text-slate-500">({fmtData(desde)} a {fmtData(ate)})</span>
      </div>

      {falha && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-800 ring-1 ring-red-200">Não consegui ler o histórico: {falha}</p>}
      {!falha && !a && <p className="mt-4 text-[13px] text-slate-500">Lendo as conclusões…</p>}

      {a && (
        <div className="mt-3 space-y-4">
          <p className="text-[13px] text-slate-700">
            Li <b>{a.diasLidos}</b> dia(s) de roteiro. <b>{a.diasQueServem}</b> foram concluídos na hora, parada a parada, e ensinam;
            {' '}{a.diasLidos - a.diasQueServem} foram concluídos de uma vez, em outro dia ou com uma parada só, e ficam de fora.
            {' '}Em <b>{inicios.size}</b> dia(s) o técnico tocou <b>Iniciar rota</b> — é de lá que sai a hora de saída.
          </p>

          {a.diasQueServem < 5 ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200">
              Pouco histórico ainda para aprender: são precisos dias concluídos na hora, e ao menos {MINIMO_DE_AMOSTRAS} medições de cada tempo.
              Peça à equipe para tocar <b>Concluí</b> em cada item quando terminar — é isso que ensina o NOP.
            </p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Com os tempos de hoje</div>
                  <div className="text-[14px] font-semibold text-slate-800">erra {textoDoErro(a.erroAtual, a.viesAtual)}</div>
                </div>
                <div className={cx('rounded-lg px-3 py-2 ring-1', prova && a.erroAtual != null && prova.erro != null && prova.erro < a.erroAtual ? 'bg-emerald-50 ring-emerald-200' : 'bg-slate-50 ring-slate-200')}>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Com {marcadas.size === a.propostas.length ? 'os aprendidos' : 'os marcados'}</div>
                  <div className="text-[14px] font-semibold text-slate-800">erra {textoDoErro(prova?.erro ?? null, prova?.vies ?? null)}</div>
                </div>
              </div>
              <p className="text-[11.5px] text-slate-500">
                A prova: o NOP refaz a previsão de cada dia passado, na ordem do roteiro, e compara a hora prevista da última parada com a hora real da última conclusão.
              </p>

              {a.propostas.length === 0 ? (
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900 ring-1 ring-emerald-200">Os tempos de hoje já batem com o que acontece. Nada a mudar.</p>
              ) : (
                <table className="tabela w-full">
                  <thead><tr><th className="w-8" /><th>Tempo</th><th className="text-right">Hoje</th><th className="text-right">Aprendido</th><th className="text-right">Medições</th><th>Como mediu</th></tr></thead>
                  <tbody>
                    {a.propostas.map(p => (
                      <tr key={p.chave}>
                        <td><input type="checkbox" disabled={!podeAplicar} checked={marcadas.has(p.chave)}
                          onChange={() => setMarcadas(m => { const n = new Set(m); if (n.has(p.chave)) n.delete(p.chave); else n.add(p.chave); return n })} /></td>
                        <td className="font-semibold">{p.campo}</td>
                        <td className="whitespace-nowrap text-right tabular-nums">{typeof p.atual === 'number' ? `${p.atual} min` : p.atual}</td>
                        <td className="whitespace-nowrap text-right font-bold tabular-nums text-[#1a56db]">{typeof p.aprendido === 'number' ? `${p.aprendido} min` : p.aprendido}</td>
                        <td className="text-right tabular-nums">{p.amostras}</td>
                        <td className="text-[12px] text-slate-500">{p.como}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}

          {a.porTecnico.length > 0 && (
            <div>
              <h3 className="mb-1 text-[12px] font-bold uppercase tracking-wider text-slate-500">Quem conclui na hora</h3>
              <table className="tabela w-full">
                <thead><tr><th>Técnico</th><th className="text-right">Dias</th><th className="text-right">Na hora</th><th className="text-right">%</th></tr></thead>
                <tbody>
                  {a.porTecnico.map(t => {
                    const pct = Math.round((t.naHora / t.dias) * 100)
                    return (
                      <tr key={t.tecnicoId}>
                        <td>{t.nome}</td>
                        <td className="text-right tabular-nums">{t.dias}</td>
                        <td className="text-right tabular-nums">{t.naHora}</td>
                        <td className={cx('text-right font-semibold tabular-nums', pct < 50 ? 'text-red-700' : pct < 80 ? 'text-amber-700' : 'text-emerald-700')}>{pct}%</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="mt-1 text-[11.5px] text-slate-500">
                Quem conclui tudo de uma vez não ensina o NOP e aparece sempre atrasado no andamento ao vivo. Dia de uma parada só também não entra.
              </p>
            </div>
          )}
          {!podeAplicar && <p className="text-[12px] text-slate-500">Só o ADMIN e o PCM passam a usar os tempos aprendidos.</p>}
        </div>
      )}
    </Modal>
  )
}
