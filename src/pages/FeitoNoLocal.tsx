// O feito no local (0035), do lado do escritório: o que os técnicos lançaram
// a mais nas paradas, para o PCM conferir — e a carga real de cada um no
// período (o roteiro planejado + o feito no local). Só o conferido conta no
// desempenho: o a conferir aparece à parte, e o recusado fica de fora.
import { Check, CheckCheck, ClipboardPaste, ListChecks, PenLine, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../hooks/useAuth'
import { useData } from '../hooks/useData'
import { useToast } from '../hooks/useToast'
import { conferirFeito, listarFeitos, type FeitoNoLocal as Feito, type SituacaoDoFeito } from '../lib/feito-no-local'
import { addDias, fmtData, hojeISO } from '../lib/format'
import { dataHora } from '../lib/documentos'
import { db } from '../lib'
import type { Demanda } from '../lib/types'
import { Badge, Botao, Campo, Input, Modal, Pagina, Select, Vazio, cx } from '../components/ui'

const ROTULO: Record<SituacaoDoFeito, { texto: string; tom: string }> = {
  a_conferir: { texto: 'A conferir', tom: 'bg-amber-50 text-amber-800 ring-amber-200' },
  aceito: { texto: 'Aceito', tom: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  recusado: { texto: 'Recusado', tom: 'bg-red-50 text-red-700 ring-red-200' },
}
const VIA: Record<Feito['via'], React.ReactNode> = {
  lista: <><ListChecks size={12} />da lista</>,
  texto: <><PenLine size={12} />escrito</>,
  sisloc: <><ClipboardPaste size={12} />do Sisloc</>,
}

function diasEntre(desde: string, ate: string): string[] {
  const out: string[] = []
  for (let d = desde; d <= ate && out.length < 62; d = addDias(d, 1)) out.push(d)
  return out
}

export function FeitoNoLocal() {
  const { tecnicos, tecnicoPorId } = useData()
  const { usuario } = useAuth()
  const { toast, erro } = useToast()
  const hoje = hojeISO()
  const [desde, setDesde] = useState(addDias(hoje, -6))
  const [ate, setAte] = useState(hoje)
  const [tecnicoId, setTecnicoId] = useState('')
  const [situacao, setSituacao] = useState<SituacaoDoFeito | ''>('a_conferir')
  const [feitos, setFeitos] = useState<Feito[]>([])
  const [concluidas, setConcluidas] = useState<Demanda[]>([])
  const [recusando, setRecusando] = useState<Feito | null>(null)
  const [motivo, setMotivo] = useState('')
  const datas = useMemo(() => diasEntre(desde, ate), [desde, ate])

  const carregar = useCallback(async () => {
    try {
      const [f, c] = await Promise.all([
        listarFeitos({ datas, tecnicoId: tecnicoId || null }),
        db.select<Demanda>('demandas', { in: { status: ['FINALIZADO'], data_planejada: datas }, ...(tecnicoId ? { eq: { tecnico_id: tecnicoId } } : {}) }),
      ])
      setFeitos(f); setConcluidas(c)
    } catch (e) { erro(e) }
  }, [datas, tecnicoId, erro])
  useEffect(() => { carregar() }, [carregar])

  // A carga real: o planejado concluído e o feito no local, por técnico.
  const carga = useMemo(() => {
    const doLocal = new Set(feitos.map(f => f.demanda_id))
    const m = new Map<string, { planejado: number; aceito: number; aConferir: number; recusado: number; dias: Set<string> }>()
    const de = (id: string) => { let x = m.get(id); if (!x) { x = { planejado: 0, aceito: 0, aConferir: 0, recusado: 0, dias: new Set() }; m.set(id, x) } return x }
    for (const d of concluidas) {
      if (!d.tecnico_id || doLocal.has(d.id) || d.origem === 'NO_LOCAL') continue
      const x = de(d.tecnico_id); x.planejado++; if (d.data_planejada) x.dias.add(d.data_planejada)
    }
    for (const f of feitos) {
      const x = de(f.tecnico_id); x.dias.add(f.data)
      if (f.situacao === 'aceito') x.aceito++; else if (f.situacao === 'a_conferir') x.aConferir++; else x.recusado++
    }
    return [...m.entries()].map(([id, x]) => ({ id, nome: tecnicoPorId(id)?.nome ?? 'Técnico', ...x }))
      .sort((a, b) => (b.planejado + b.aceito) - (a.planejado + a.aceito))
  }, [concluidas, feitos, tecnicoPorId])

  const lista = useMemo(() => feitos.filter(f => !situacao || f.situacao === situacao), [feitos, situacao])
  const conta = { a_conferir: 0, aceito: 0, recusado: 0 }
  for (const f of feitos) conta[f.situacao]++

  const aceitar = async (fs: Feito[]) => {
    try {
      for (const f of fs) await conferirFeito(f.id, true, null, usuario?.perfil.nome)
      toast(fs.length > 1 ? `${fs.length} aceitos.` : 'Aceito: conta no desempenho.')
      carregar()
    } catch (e) { erro(e) }
  }
  const recusar = async () => {
    if (!recusando || motivo.trim().length < 3) return
    try {
      await conferirFeito(recusando.id, false, motivo, usuario?.perfil.nome)
      toast('Recusado: não conta no desempenho.')
      setRecusando(null); setMotivo(''); carregar()
    } catch (e) { erro(e) }
  }
  const aConferirNaLista = lista.filter(f => f.situacao === 'a_conferir')

  return (
    <Pagina titulo="Feito no local" subtitulo="O que os técnicos lançaram a mais nas paradas · confira, e veja a carga real de cada um (roteiro + feito no local)">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Campo rotulo="De"><Input type="date" value={desde} max={ate} onChange={e => setDesde(e.target.value)} /></Campo>
        <Campo rotulo="Até"><Input type="date" value={ate} min={desde} onChange={e => setAte(e.target.value)} /></Campo>
        <Campo rotulo="Técnico">
          <Select value={tecnicoId} onChange={e => setTecnicoId(e.target.value)} className="w-52">
            <option value="">Todos os técnicos</option>
            {tecnicos.filter(t => t.ativo).map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </Select>
        </Campo>
        {datas.length >= 62 && <span className="text-[12px] text-amber-700">Período longo: mostrando os primeiros 62 dias.</span>}
      </div>

      <section className="mb-4 overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
        <h2 className="border-b border-slate-100 px-4 py-2.5 text-[12px] font-bold uppercase tracking-wider text-slate-500">
          Carga real · {fmtData(desde)} a {fmtData(ate)}
        </h2>
        {carga.length === 0 ? <p className="px-4 py-4 text-[13px] text-slate-500">Nada concluído no período.</p> : (
          <table className="tabela w-full">
            <thead><tr>
              <th>Técnico</th><th className="text-right">Dias</th><th className="text-right">Do roteiro</th>
              <th className="text-right">No local · aceito</th><th className="text-right">Carga real</th><th className="text-right">Por dia</th>
              <th className="text-right">A conferir</th><th className="text-right">Recusado</th>
            </tr></thead>
            <tbody>
              {carga.map(c => {
                const real = c.planejado + c.aceito
                return (
                  <tr key={c.id}>
                    <td className="font-semibold">{c.nome}</td>
                    <td className="text-right tabular-nums">{c.dias.size}</td>
                    <td className="text-right tabular-nums">{c.planejado}</td>
                    <td className="text-right tabular-nums">{c.aceito || '—'}{real > 0 && c.aceito > 0 && <span className="ml-1 text-[11px] text-slate-500">({Math.round((c.aceito / real) * 100)}%)</span>}</td>
                    <td className="text-right font-bold tabular-nums">{real}</td>
                    <td className="text-right tabular-nums">{c.dias.size ? (real / c.dias.size).toFixed(1).replace('.', ',') : '—'}</td>
                    <td className="text-right tabular-nums">{c.aConferir ? <span className="font-semibold text-amber-700">{c.aConferir}</span> : '—'}</td>
                    <td className="text-right tabular-nums">{c.recusado || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        <p className="border-t border-slate-100 px-4 py-2 text-[11.5px] text-slate-500">
          Carga real = o que estava no roteiro e foi concluído + o feito no local <b>aceito</b>. O a conferir ainda não conta; o recusado não conta.
        </p>
      </section>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {([['a_conferir', 'A conferir'], ['aceito', 'Aceitos'], ['recusado', 'Recusados'], ['', 'Todos']] as [SituacaoDoFeito | '', string][]).map(([v, r]) => (
          <button key={v || 'todos'} onClick={() => setSituacao(v)}
            className={cx('toque rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1', situacao === v ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}>
            {r} <span className="opacity-70">{v ? conta[v] : feitos.length}</span>
          </button>
        ))}
        {aConferirNaLista.length > 1 && (
          <Botao className="ml-auto" variante="sucesso" onClick={() => aceitar(aConferirNaLista)}><CheckCheck size={14} />Aceitar os {aConferirNaLista.length} a conferir</Botao>
        )}
      </div>

      {lista.length === 0 ? (
        <Vazio titulo="Nada aqui" texto={situacao === 'a_conferir' ? 'Nenhum feito no local esperando conferência no período.' : 'Nada lançado no período com este filtro.'} />
      ) : (
        <ul className="space-y-2">
          {lista.map(f => (
            <li key={f.id} className="flex flex-wrap items-start gap-3 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-500">
                  <span className="font-semibold text-slate-700">{tecnicoPorId(f.tecnico_id)?.nome ?? 'Técnico'}</span>
                  <span>· {fmtData(f.data)}</span>
                  <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold ring-1', ROTULO[f.situacao].tom)}>{ROTULO[f.situacao].texto}</span>
                  <span className="inline-flex items-center gap-1">{VIA[f.via]}</span>
                  <Badge>{f.ja_existia ? 'já estava aberta' : 'nova'}</Badge>
                </div>
                <div className="mt-1 text-[14px] font-semibold text-slate-800">{f.equipamento_nome ?? '—'} <span className="font-normal text-slate-500">· {f.tipo}</span></div>
                <div className="text-[12.5px] text-slate-600">
                  {f.cliente_nome} · {f.local ?? '—'}
                  {f.patrimonio && <> · pat. <span className="font-mono">{f.patrimonio}</span></>}
                  {f.om && <> · OS {f.om}</>}
                  {f.quantidade > 1 && <> · qtd {f.quantidade}</>}
                </div>
                <div className="mt-0.5 text-[11.5px] text-slate-500">
                  lançado por {f.lancado_por_nome ?? '—'} em {dataHora(f.lancado_em)}
                  {f.texto_original && f.via === 'texto' && <> · escreveu: “{f.texto_original.length > 140 ? `${f.texto_original.slice(0, 140)}…` : f.texto_original}”</>}
                </div>
                {f.situacao !== 'a_conferir' && (
                  <div className="mt-0.5 text-[11.5px] text-slate-500">
                    {f.situacao === 'aceito' ? 'Aceito' : 'Recusado'} por {f.conferido_por_nome ?? '—'}{f.conferido_em ? ` em ${dataHora(f.conferido_em)}` : ''}{f.conferencia_motivo ? `: ${f.conferencia_motivo}` : ''}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                {f.situacao !== 'aceito' && <Botao tamanho="sm" variante="sucesso" onClick={() => aceitar([f])}><Check size={13} />Aceitar</Botao>}
                {f.situacao !== 'recusado' && <Botao tamanho="sm" variante="perigo" onClick={() => { setRecusando(f); setMotivo('') }}><X size={13} />Recusar</Botao>}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal aberto={!!recusando} titulo="Recusar o feito no local" onFechar={() => setRecusando(null)}
        rodape={<><Botao onClick={() => setRecusando(null)}>Cancelar</Botao><Botao variante="perigo" disabled={motivo.trim().length < 3} onClick={recusar}><X size={14} />Recusar</Botao></>}>
        <p className="text-[13px] text-slate-600">
          <b>{recusando?.equipamento_nome}</b> · {recusando?.cliente_nome}. Recusado, ele não conta na carga nem no desempenho do técnico. A demanda
          continua como está: se o serviço não aconteceu, reabra ou cancele no Histórico.
        </p>
        <Campo rotulo="Motivo *" className="mt-3">
          <Input value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} placeholder="Já estava no roteiro de outro dia; equipamento errado…" />
        </Campo>
      </Modal>
    </Pagina>
  )
}
