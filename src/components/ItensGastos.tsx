// "Itens gastos": o que o técnico usou naquela manutenção. Procura, toca, acerta
// a quantidade e manda. O almoxarifado vê na hora, no app de Estoque; aqui
// aparece se confirmou ou recusou (e por quê).
import { Minus, PenLine, Plus, Search, Send, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useToast } from '../hooks/useToast'
import { lancarGastos, listarItensParaGasto, retirarGasto, type GastoLancado, type SituacaoDoGasto } from '../lib/gastos'
import { lerQuantidade, procurarItens, somarNoCarrinho, type ItemDaLista, type NoCarrinho } from '../lib/gastos-lista'
import type { Demanda } from '../lib/types'
import { Badge, Botao, Carregando, Input, Modal } from './ui'

const NA_TELA = 30
const SITUACAO: Record<SituacaoDoGasto, { rotulo: string; tom: string }> = {
  pendente: { rotulo: 'com o almoxarifado', tom: 'bg-amber-50 text-amber-800 ring-amber-200' },
  confirmado: { rotulo: 'confirmado', tom: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  recusado: { rotulo: 'recusado', tom: 'bg-red-50 text-red-700 ring-red-200' },
}
const fmtQtd = (n: number) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 })

export function ModalItensGastos({ demanda, lancados, onFechar, onMudou }: {
  demanda: Demanda
  lancados: GastoLancado[]
  onFechar(): void
  /** Lançou ou tirou: quem abriu relê a lista. */
  onMudou(): void
}) {
  const { toast, erro } = useToast()
  const [lista, setLista] = useState<ItemDaLista[] | null>(null)
  const [falha, setFalha] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [carrinho, setCarrinho] = useState<(NoCarrinho & { texto: string })[]>([])
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    let vivo = true
    listarItensParaGasto().then(l => { if (vivo) setLista(l) })
      .catch(e => { if (vivo) { setLista([]); setFalha(e instanceof Error ? e.message : String(e)) } })
    return () => { vivo = false }
  }, [])

  const achados = useMemo(() => procurarItens(lista ?? [], busca), [lista, busca])
  const marcar = (item: ItemDaLista) => setCarrinho(c =>
    somarNoCarrinho(c, item, () => crypto.randomUUID()).map(n => {
      const antes = c.find(x => x.id === n.id)
      return { ...n, texto: antes && antes.quantidade === n.quantidade ? antes.texto : fmtSimples(n.quantidade) }
    }))
  const quantidade = (id: string, texto: string) => setCarrinho(c =>
    c.map(x => (x.id === id ? { ...x, texto, quantidade: lerQuantidade(texto) ?? x.quantidade } : x)))
  const passo = (x: NoCarrinho, soma: number) => {
    const q = Math.round((x.quantidade + soma) * 100) / 100
    if (q <= 0) setCarrinho(c => c.filter(y => y.id !== x.id))
    else quantidade(x.id, fmtSimples(q))
  }
  const invalido = carrinho.some(x => lerQuantidade(x.texto) === null)

  // Um toque fora da janela não pode jogar fora o que ele marcou: avisa, e fecha no segundo.
  const [avisado, setAvisado] = useState(false)
  const fechar = () => {
    if (!carrinho.length || avisado) return onFechar()
    setAvisado(true)
    toast('Você marcou itens e não enviou. Toque em Fechar de novo para descartar.', 'info')
  }

  const enviar = async () => {
    setEnviando(true)
    try {
      await lancarGastos(demanda.id, carrinho)
      toast(`${carrinho.length} ${carrinho.length === 1 ? 'item enviado' : 'itens enviados'} ao almoxarifado.`)
      onMudou()
      onFechar()
    } catch (e) { erro(e) } finally { setEnviando(false) }
  }
  const tirar = async (g: GastoLancado) => {
    try { await retirarGasto(g.id); onMudou() } catch (e) { erro(e) }
  }

  return (
    <Modal aberto titulo="Itens gastos" largura="max-w-2xl" onFechar={fechar}
      rodape={<>
        <Botao onClick={fechar}>Fechar</Botao>
        <Botao variante="sucesso" disabled={!carrinho.length || invalido || enviando} onClick={enviar}>
          <Send size={15} />{enviando ? 'Enviando…' : carrinho.length ? `Enviar ${carrinho.length} ao almoxarifado` : 'Enviar'}
        </Botao>
      </>}>
      <p className="text-[12.5px] text-slate-600">
        <b>{demanda.equipamento_nome ?? '—'}</b> · OS {demanda.om ?? '—'} · {demanda.cliente_nome ?? '—'}. Marque o que você usou nesta manutenção.
      </p>

      {lancados.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {lancados.map(g => (
            <li key={g.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200">
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-slate-800">{fmtQtd(g.quantidade)} {g.unidade} · {g.descricao}</span>
                {g.motivo && <span className="block text-[12px] text-red-700">{g.motivo}</span>}
              </span>
              <Badge tone={SITUACAO[g.situacao].tom}>{SITUACAO[g.situacao].rotulo}</Badge>
              {g.situacao === 'pendente' && (
                <button onClick={() => tirar(g)} aria-label={`Tirar ${g.descricao}`} className="toque flex w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
                  <Trash2 size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {carrinho.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {carrinho.map(x => (
            <li key={x.id} className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 ring-1 ring-emerald-300">
              <span className="min-w-0 flex-1 text-[13px] font-semibold text-slate-800">{x.item.nome}</span>
              <button onClick={() => passo(x, -1)} aria-label={`Menos ${x.item.nome}`} className="toque flex w-10 shrink-0 items-center justify-center rounded-lg bg-white text-slate-700 ring-1 ring-slate-200"><Minus size={16} /></button>
              <span className="w-14 shrink-0">
                <Input inputMode="decimal" value={x.texto} aria-label={`Quantidade de ${x.item.nome}`} className="text-center"
                  onChange={e => quantidade(x.id, e.target.value)} />
              </span>
              <span className="w-5 shrink-0 text-[12px] text-slate-500">{x.item.unidade}</span>
              <button onClick={() => passo(x, 1)} aria-label={`Mais ${x.item.nome}`} className="toque flex w-10 shrink-0 items-center justify-center rounded-lg bg-white text-slate-700 ring-1 ring-slate-200"><Plus size={16} /></button>
            </li>
          ))}
        </ul>
      )}
      {invalido && <p className="mt-1.5 text-[12px] text-red-700">Acerte a quantidade: um número maior que zero.</p>}

      <div className="relative mt-3">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input type="search" value={busca} onChange={e => setBusca(e.target.value)} placeholder="Correia, vela, filtro 13hp…" aria-label="Procurar item" className="pl-9" />
      </div>
      {falha && <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">A lista não carregou ({falha}). Escreva o item acima e toque em usar o nome escrito.</p>}

      {!lista ? <Carregando texto="Carregando a lista…" /> : (
        <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto">
          {achados.slice(0, NA_TELA).map(i => (
            <li key={`${i.origem}-${i.id}`}>
              <button onClick={() => marcar(i)} className="toque flex w-full items-center gap-2 rounded-lg bg-white px-3 py-2 text-left ring-1 ring-slate-200 hover:bg-slate-50">
                <Plus size={16} className="shrink-0 text-emerald-600" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-slate-800">{i.nome}</span>
                  <span className="block text-[11.5px] text-slate-500">{i.origem === 'checklist' ? 'Peça do checklist' : 'Almoxarifado'}{i.codigo && ` · ${i.codigo}`}</span>
                </span>
              </button>
            </li>
          ))}
          {achados.length > NA_TELA && <li className="px-3 py-1.5 text-[12px] text-slate-500">Mais {achados.length - NA_TELA}. Escreva para achar.</li>}
          {busca.trim().length > 1 && (
            <li>
              <button onClick={() => { marcar({ origem: 'escrito', id: '', nome: busca.trim().slice(0, 200), codigo: null, unidade: 'un' }); setBusca('') }}
                className="toque flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-brand-700 ring-1 ring-dashed ring-slate-300 hover:bg-slate-50">
                <PenLine size={15} className="shrink-0" />Não está na lista: usar “{busca.trim()}”
              </button>
            </li>
          )}
        </ul>
      )}
    </Modal>
  )
}

/** No campo de digitar, sem separador de milhar. */
function fmtSimples(n: number) { return String(n).replace('.', ',') }
