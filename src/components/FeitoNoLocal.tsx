// "+ Fiz a mais aqui" (0035): o que o técnico fez na parada além do roteiro.
// Três jeitos — escolher da lista (outra demanda aberta do mesmo cliente),
// escrever (uma linha por equipamento, e o app mostra o que entendeu antes de
// lançar), ou, no escritório, colar a consulta de OMs do Sisloc. Tudo entra
// como CONCLUÍDO no roteiro dele, naquela parada, e espera a conferência do PCM
// para contar no desempenho.
import { CheckCircle2, ClipboardPaste, ListChecks, PenLine } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useToast } from '../hooks/useToast'
import { lerFeitoEscrito } from '../lib/feito-escrito'
import { lancarFeitoNoLocal, type NovoFeito, type Via } from '../lib/feito-no-local'
import { normalizar } from '../lib/format'
import { lerOM } from '../lib/om'
import { TIPOS } from '../lib/status'
import type { Demanda, Equipamento, Tecnico, Tipo } from '../lib/types'
import { Botao, Modal, Select, Textarea, cx } from './ui'

const EM_ROTA = ['ROTEIRIZADO', 'AGUARDANDO_SAIDA', 'EM_DESLOCAMENTO']

export function ModalFeitoNoLocal({ parada, tecnicoId, data, demandas, equipamentos, tecnicos, escritorio, usuarioNome, onFechar, onLancado }: {
  /** Os itens da parada (a âncora: cliente, local, veículo, ordem). */
  parada: Demanda[]
  tecnicoId: string
  data: string
  demandas: Demanda[]
  equipamentos: Equipamento[]
  tecnicos: Tecnico[]
  /** ADMIN/PCM: ganha o "colar do Sisloc". */
  escritorio: boolean
  usuarioNome: string | null
  onFechar(): void
  onLancado(): void
}) {
  const { toast, erro } = useToast()
  const p0 = parada[0]
  const [aba, setAba] = useState<Via>('lista')
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set())
  const [texto, setTexto] = useState('')
  const [sisloc, setSisloc] = useState('')
  const [tipoPadrao, setTipoPadrao] = useState<Tipo>(p0.tipo)
  const [lancando, setLancando] = useState(false)

  // As outras abertas do mesmo cliente que não estão nesta parada.
  const candidatas = useMemo(() => {
    const cli = normalizar(p0.cliente_nome)
    const naParada = new Set(parada.map(d => d.id))
    return demandas
      .filter(d => !naParada.has(d.id) && normalizar(d.cliente_nome) === cli && d.status !== 'FINALIZADO' && d.status !== 'CANCELADO')
      .map(d => {
        const deOutro = d.tecnico_id && d.tecnico_id !== tecnicoId && d.data_planejada === data && EM_ROTA.includes(d.status)
        return { d, bloqueio: deOutro ? `no roteiro de ${tecnicos.find(t => t.id === d.tecnico_id)?.nome ?? 'outro técnico'} hoje` : null }
      })
      .sort((a, b) => Number(!!a.bloqueio) - Number(!!b.bloqueio) || normalizar(a.d.local).localeCompare(normalizar(b.d.local)))
  }, [demandas, parada, p0.cliente_nome, tecnicoId, data, tecnicos])

  const nomePeloPatrimonio = useMemo(() => {
    const m = new Map<string, string>()
    for (const e of equipamentos) if (e.patrimonio) m.set(normalizar(e.patrimonio), e.nome)
    return m
  }, [equipamentos])

  const escritas = useMemo(() => lerFeitoEscrito(texto), [texto])
  const novosDoTexto: NovoFeito[] = escritas.filter(l => l.ok).map(l => ({
    om: l.om, patrimonio: l.patrimonio,
    equipamento: l.equipamento ?? (l.patrimonio ? nomePeloPatrimonio.get(normalizar(l.patrimonio)) ?? null : null),
    tipo: l.tipo ?? tipoPadrao, quantidade: l.quantidade,
  }))

  const leituraSisloc = useMemo(() => (sisloc.trim() ? lerOM(sisloc) : null), [sisloc])
  const doCliente = (cliente: string) => !cliente.trim() || normalizar(cliente) === normalizar(p0.cliente_nome)
  const novosDoSisloc: NovoFeito[] = (leituraSisloc?.linhas ?? []).filter(l => doCliente(l.cliente)).map(l => ({
    om: l.os || null, patrimonio: l.patrimonio || null, equipamento: l.equipamento || null, tipo: tipoPadrao, quantidade: 1,
  }))
  const deOutroCliente = (leituraSisloc?.linhas ?? []).filter(l => !doCliente(l.cliente)).length

  const existentes = candidatas.filter(c => !c.bloqueio && marcadas.has(c.d.id)).map(c => c.d)
  const novos = aba === 'texto' ? novosDoTexto : aba === 'sisloc' ? novosDoSisloc : []
  const total = aba === 'lista' ? existentes.length : novos.length

  const lancar = async () => {
    if (!total) return
    setLancando(true)
    try {
      const r = await lancarFeitoNoLocal({
        tecnicoId, data, cliente: p0.cliente_nome ?? '', local: p0.local, via: aba,
        texto: aba === 'texto' ? texto : aba === 'sisloc' ? sisloc.slice(0, 4000) : null,
        existentes: aba === 'lista' ? existentes : [], novos,
        veiculo: parada.find(d => d.veiculo)?.veiculo ?? null, ordem: p0.ordem_parada, usuarioNome,
      })
      const partes = [r.concluidas && `${r.concluidas} concluída(s) do que já estava aberto`, r.criadas && `${r.criadas} lançada(s)`, r.ignoradas && `${r.ignoradas} já estava(m) concluída(s)`].filter(Boolean)
      toast(`Feito no local: ${partes.join(', ') || 'nada novo'}. O PCM confere.`)
      onLancado()
    } catch (e) { erro(e) } finally { setLancando(false) }
  }

  const abas: { v: Via; rotulo: string; icone: React.ReactNode }[] = [
    { v: 'lista', rotulo: 'Da lista', icone: <ListChecks size={14} /> },
    { v: 'texto', rotulo: 'Escrever', icone: <PenLine size={14} /> },
    ...(escritorio ? [{ v: 'sisloc' as Via, rotulo: 'Colar do Sisloc', icone: <ClipboardPaste size={14} /> }] : []),
  ]

  return (
    <Modal aberto titulo="Fiz a mais aqui" largura="max-w-2xl" onFechar={onFechar}
      rodape={<>
        <Botao onClick={onFechar}>Cancelar</Botao>
        <Botao variante="sucesso" disabled={!total || lancando} onClick={lancar}>
          <CheckCircle2 size={15} />{lancando ? 'Lançando…' : total ? `Lançar ${total} como concluído${total === 1 ? '' : 's'}` : 'Lançar'}
        </Botao>
      </>}>
      <p className="text-[12.5px] text-slate-600">
        <b>{p0.cliente_nome}</b> · {p0.local ?? 'sem local'}. O que você lançar entra <b>concluído</b> no seu roteiro de hoje, nesta parada,
        e o PCM confere depois.
      </p>
      <div className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${abas.length}, minmax(0, 1fr))` }}>
        {abas.map(a => (
          <button key={a.v} type="button" onClick={() => setAba(a.v)}
            className={cx('toque flex items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold ring-1',
              aba === a.v ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200')}>
            {a.icone}{a.rotulo}
          </button>
        ))}
      </div>

      {aba === 'lista' && (
        <div className="mt-3">
          {candidatas.length === 0 ? (
            <p className="rounded-lg bg-slate-50 px-3 py-6 text-center text-[13px] text-slate-500 ring-1 ring-slate-200">
              Nenhuma outra demanda aberta deste cliente. Use <b>Escrever</b> para lançar o que não está no sistema.
            </p>
          ) : (
            <ul className="max-h-80 space-y-1.5 overflow-y-auto">
              {candidatas.map(({ d, bloqueio }) => (
                <li key={d.id}>
                  <label className={cx('flex items-start gap-2.5 rounded-lg px-3 py-2 ring-1', bloqueio ? 'bg-slate-50 text-slate-400 ring-slate-200' : marcadas.has(d.id) ? 'bg-emerald-50 ring-emerald-300' : 'bg-white ring-slate-200')}>
                    <input type="checkbox" className="mt-1" disabled={!!bloqueio} checked={marcadas.has(d.id)}
                      onChange={() => setMarcadas(m => { const n = new Set(m); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n })} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-semibold">{d.equipamento_nome ?? '—'}</span>
                      <span className="block text-[12px]">
                        {d.tipo} · {d.patrimonio ?? `Qtd: ${d.quantidade}`} · OS {d.om ?? '—'} · {d.local ?? '—'}
                        {bloqueio && <b className="ml-1 text-amber-700">· {bloqueio}</b>}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {aba !== 'lista' && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[12.5px] text-slate-600">
          Tipo de quem não disser o tipo:
          <Select value={tipoPadrao} onChange={e => setTipoPadrao(e.target.value as Tipo)} className="w-56">
            {TIPOS.map(t => <option key={t}>{t}</option>)}
          </Select>
        </div>
      )}

      {aba === 'texto' && (
        <div className="mt-3">
          <Textarea rows={5} value={texto} onChange={e => setTexto(e.target.value)}
            placeholder={'Uma linha por equipamento, do seu jeito:\nOM 42901 gerador 240915-463 manutenção\ncortadora 260325-475 troca\n2x ponteiro devolução'} />
          {escritas.length > 0 && (
            <ul className="mt-2 space-y-1">
              {escritas.map((l, i) => (
                <li key={i} className={cx('rounded-md px-2.5 py-1.5 text-[12.5px] ring-1', l.ok ? 'bg-emerald-50/60 ring-emerald-200' : 'bg-amber-50 ring-amber-200')}>
                  {l.ok ? (
                    <>
                      <b>{l.equipamento ?? (l.patrimonio && nomePeloPatrimonio.get(normalizar(l.patrimonio))) ?? 'equipamento ?'}</b>
                      {' · '}{l.tipo ?? `${tipoPadrao} (padrão)`}
                      {l.patrimonio && <> · pat. <span className="font-mono">{l.patrimonio}</span></>}
                      {l.om && <> · OM {l.om}</>}
                      {l.quantidade > 1 && <> · qtd {l.quantidade}</>}
                    </>
                  ) : (
                    <span className="text-amber-900">Não entendi “{l.original}”: escreva a OM, o patrimônio ou o equipamento.</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {aba === 'sisloc' && (
        <div className="mt-3">
          <Textarea rows={5} value={sisloc} onChange={e => setSisloc(e.target.value)} className="font-mono text-xs"
            placeholder="Cole aqui o recorte da consulta de OMs do Sisloc (com ou sem a linha dos títulos)…" />
          {leituraSisloc && (
            <p className="mt-2 text-[12.5px] text-slate-600">
              {novosDoSisloc.length} equipamento(s) de {p0.cliente_nome}
              {deOutroCliente > 0 && <span className="text-amber-700"> · {deOutroCliente} de outro cliente ficam de fora</span>}
              {leituraSisloc.ignoradas > 0 && ` · ${leituraSisloc.ignoradas} linha(s) não lida(s)`}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
