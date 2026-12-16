// Documentos — o comprovante de campo quando o Sisloc está fora do ar (0023).
//
// Três vistas numa tela: a LISTA (o que foi emitido, o que espera a assinatura
// do cliente e o que falta lançar no Sisloc), o NOVO documento (do card do
// roteiro ou do zero, no computador do comercial) e o documento ABERTO, de
// onde se imprime, se manda o link ao cliente e se marca lançado.
//
// Duas assinaturas: a nossa, de quem emite, sempre na tela; a do cliente, na
// tela na hora ou pelo link, que ele abre no celular sem login. Assinado, não
// se edita — errou, faz outro.
import { Eraser, Eye, FileUp, Loader2, PencilLine, Save, AlertTriangle, ArrowLeft, Building2, CheckCircle2, Copy, FilePlus2, FileSignature, Link2, MessageCircle, Plus, Printer, RefreshCw, Trash2, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useData } from '../hooks/useData'
import { useToast } from '../hooks/useToast'
import { usePrint } from '../components/Print'
import { AssinaturaPad } from '../components/AssinaturaPad'
import { BotoesPdf } from '../components/BotoesPdf'
import { FolhaDocumento, FolhaNaTela, type Assinante } from '../components/FolhaDocumento'
import { FolhaContrato } from '../components/FolhaContrato'
import { ancorasDoPdf, gerarContrato, imprimirPdf, lerArquivoDeContrato } from '../lib/contrato-navegador'
import type { Ancoras } from '../lib/contrato-pdf'
import { Botao, Campo, Carregando, Input, Textarea, Vazio, cx } from '../components/ui'
import { PAPEL_LABEL } from '../lib/status'
import {
  CATEGORIAS_CHAMADO, TIPOS_EM_BRANCO, excluirDocumento, PERIODOS, moeda, totalDaLocacao, type PeriodoLocacao, guardarPdf, lerPdf, type PdfGuardado, categoriaDoChamado, rotuloDoChamado, tipoDoChamadoPedido,
  MODELOS, TIPOS_DOCUMENTO, aplicarClienteCrm, assinarNaTela, clientesDoCrm, formatarDocumento, guardarAssinatura,
  lerAssinaturaGuardada, nomeDoArquivo, type AssinaturaGuardada, apagarRascunho, lerRascunho, listarRascunhos,
  numeroDoDocumento, retirarAssinatura, linhaPreenchida, corrigirDocumento, tipoDaDemanda, type LinhaEquipamento, salvarRascunho, type Rascunho, dadosDosCards, dadosVazios, dataHora, emitirDocumento, linhaVazia,
  linkDeAssinatura, listarDocumentos, lerDocumento, marcarLancado, numeroDoc, textoDoWhatsApp, tipoDoCard,
  type AssinaturaPessoa, type ClienteCrm, type DadosDocumento, type DocumentoCampo, type TipoDocumento,
} from '../lib/documentos'
import type { Demanda, NovaDemanda } from '../lib/types'
import { fmtData, hojeISO, normalizar } from '../lib/format'

type Situacao = 'todos' | 'aguardando' | 'assinados' | 'a_lancar' | 'substituidos' | 'excluidos'

export function Documentos() {
  const [busca] = useSearchParams()
  const nav = useNavigate()
  const ver = busca.get('ver')
  const novo = busca.get('novo') === '1'
  const alterar = busca.get('alterar')
  const rascunho = busca.get('rascunho')
  const corrigir = busca.get('corrigir')
  const novoChamado = busca.get('chamado') === 'novo'
  const branco = busca.get('branco')
  const [lista, setLista] = useState<DocumentoCampo[] | null>(null)
  const [rascunhos, setRascunhos] = useState<Rascunho[]>([])
  const [falha, setFalha] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    try { setLista(await listarDocumentos()); setFalha(null) }
    catch (e) { setFalha(e instanceof Error ? e.message : String(e)) }
    setRascunhos(await listarRascunhos())
  }, [])
  useEffect(() => { carregar() }, [carregar])
  // O cliente assina pelo link no celular dele: a lista confere sozinha.
  useEffect(() => { const t = setInterval(carregar, 20000); return () => clearInterval(t) }, [carregar])

  const salvo = (id: string) => { carregar(); nav(`/documentos?ver=${id}`, { replace: true }) }
  if (branco) return <EmBranco tipoInicial={TIPOS_EM_BRANCO.includes(branco as TipoDocumento) ? branco as TipoDocumento : 'ENTREGA_LOCACAO'} />
  if (novo) return <NovoDocumento lista={lista ?? []} onSalvo={salvo} onRascunho={carregar} />
  if (novoChamado) return <NovoDocumento key={busca.get('tipo') ?? ''} lista={lista ?? []} chamado
    tipoChamado={tipoDoChamadoPedido(busca.get('tipo'))} onSalvo={salvo} onRascunho={carregar}
    onChamado={() => { carregar(); nav('/documentos?aba=chamados', { replace: true }) }} />
  if (alterar || rascunho || corrigir) return <EditorCarregado alterar={alterar ?? corrigir} correcao={!!corrigir} rascunho={rascunho} lista={lista ?? []} onSalvo={salvo} onRascunho={carregar} />
  if (ver) return <DocumentoAberto id={ver} onMudou={carregar} />
  return <Lista lista={lista} rascunhos={rascunhos} falha={falha} onAtualizar={carregar} />
}

// ---------------------------------------------------------------- abrir para alterar, ou continuar o rascunho
interface Inicial {
  tipo: TipoDocumento
  dados: DadosDocumento
  demandaId: string | null
  tecnicoId: string | null
  /** Alterar (0026): o documento que a revisão substitui. */
  substitui: { id: string; rotulo: string } | null
  /** Correção administrativa (0028): os dados mudam, as assinaturas da original ficam. */
  correcao?: { nosso: Assinante; cliente: Assinante; tipoOriginal: TipoDocumento } | null
  rascunhoId: string | null
  /** 0032: o PDF do contrato. */
  pdfId?: string | null
}

function EditorCarregado({ alterar, correcao, rascunho, lista, onSalvo, onRascunho }: {
  alterar: string | null; correcao: boolean; rascunho: string | null; lista: DocumentoCampo[]; onSalvo(id: string): void; onRascunho(): void
}) {
  const [inicial, setInicial] = useState<Inicial | null | undefined>(undefined)
  const [falha, setFalha] = useState<string | null>(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        if (rascunho) {
          const r = await lerRascunho(rascunho)
          if (!vivo) return
          if (!r) { setInicial(null); return }
          const sub = r.substitui_id ? await lerDocumento(r.substitui_id) : null
          setInicial({ tipo: r.tipo, dados: r.dados, demandaId: r.demanda_id, tecnicoId: r.tecnico_id,
            substitui: sub ? { id: sub.id, rotulo: numeroDoDocumento(sub) } : null, rascunhoId: r.id, pdfId: r.pdf_id ?? null })
        } else if (alterar) {
          const d = await lerDocumento(alterar)
          if (!vivo) return
          if (!d) { setInicial(null); return }
          if (d.substituido_por_id) { setFalha('Este documento já foi alterado: abra a revisão que vale e altere a partir dela.'); setInicial(null); return }
          setInicial({ tipo: d.tipo, dados: d.dados, demandaId: d.demanda_id, tecnicoId: d.tecnico_id,
            substitui: { id: d.id, rotulo: numeroDoDocumento(d) }, rascunhoId: null, pdfId: d.pdf_id ?? null,
            correcao: correcao ? {
              nosso: { nome: d.nosso_nome, cargo: d.nosso_cargo, documento: d.nosso_documento, assinatura: d.nossa_assinatura, em: d.nosso_assinou_em },
              cliente: { nome: d.cliente_nome, cargo: d.cliente_cargo, documento: d.cliente_documento, assinatura: d.cliente_assinatura, em: d.cliente_assinou_em },
              tipoOriginal: d.tipo,
            } : null })
        }
      } catch (e) { if (vivo) { setFalha(e instanceof Error ? e.message : String(e)); setInicial(null) } }
    })()
    return () => { vivo = false }
  }, [alterar, rascunho, correcao])
  if (inicial === undefined) return <Carregando />
  if (inicial === null) return <div className="mx-auto max-w-lg px-4 py-8"><Vazio titulo={falha ?? 'Não encontrado'} texto="Volte à lista de documentos." /></div>
  return <NovoDocumento key={`${alterar ?? rascunho ?? ''}${correcao ? ':c' : ''}`} lista={lista} inicial={inicial} onSalvo={onSalvo} onRascunho={onRascunho} />
}

// ---------------------------------------------------------------- lista
function Lista({ lista, rascunhos: todosRascunhos, falha, onAtualizar }: { lista: DocumentoCampo[] | null; rascunhos: Rascunho[]; falha: string | null; onAtualizar(): void }) {
  const nav = useNavigate()
  const [busca, setBusca] = useSearchParams()
  const { tecnicoPorId } = useData()
  const { pode } = useAuth()
  const { toast, erro } = useToast()
  // Chamados (0031): quem lança na Fila abre chamado. Na aba dele ficam os
  // chamados; nos Rascunhos, só o formulário pela metade.
  const podeChamado = pode('fila.lancar')
  const aba = podeChamado && busca.get('aba') === 'chamados' ? 'chamados' : 'documentos'
  const chamados = todosRascunhos.filter(r => r.chamado)
  const rascunhos = podeChamado ? todosRascunhos.filter(r => !r.chamado) : todosRascunhos
  // A situação escolhida e a busca moram no ENDEREÇO, e não na memória da
  // lista: abrir um documento desmonta a lista, e o "← Documentos" voltava
  // para Todos, com a busca apagada.
  const SITUACOES: Situacao[] = ['todos', 'aguardando', 'assinados', 'a_lancar', 'substituidos', 'excluidos']
  const situacao: Situacao = SITUACOES.includes(busca.get('sit') as Situacao) ? busca.get('sit') as Situacao : 'todos'
  const termo = busca.get('q') ?? ''
  // Parte do endereço ATUAL do navegador, e não do último desenho da lista:
  // clicar na situação e digitar logo em seguida eram duas trocas, e a segunda
  // apagava a primeira.
  const mudarNaBusca = (chave: string, valor: string, padrao: string) => {
    const p = new URLSearchParams(window.location.search)
    if (valor === padrao) p.delete(chave); else p.set(chave, valor)
    setBusca(p, { replace: true })
  }
  const setSituacao = (s: Situacao) => mudarNaBusca('sit', s, 'todos')
  const setTermo = (t: string) => mudarNaBusca('q', t, '')
  // Para onde o documento aberto volta: esta lista, com a aba, a situação e a busca.
  const daqui = `/documentos${busca.toString() ? `?${busca.toString()}` : ''}`
  // E guardada nesta aba do navegador: o documento aberto depois de Alterar ou
  // de salvar não veio da lista, e volta para ela do mesmo jeito.
  useEffect(() => { try { sessionStorage.setItem(LISTA_LEMBRADA, daqui) } catch { /* sem armazenamento: volta para a lista inteira */ } }, [daqui])

  const conta = useMemo(() => {
    // O substituído por uma revisão (0026) sai das contas: vale a revisão.
    // O excluído (0033) também: foi aberto por engano.
    const l = (lista ?? []).filter(d => !d.substituido_por_id && !d.excluido_em)
    return {
      todos: l.length,
      aguardando: l.filter(d => !d.cliente_assinou_em).length,
      assinados: l.filter(d => d.cliente_assinou_em).length,
      a_lancar: l.filter(d => d.cliente_assinou_em && !d.lancado_no_sisloc).length,
      substituidos: (lista ?? []).filter(d => d.substituido_por_id && !d.excluido_em).length,
      excluidos: (lista ?? []).filter(d => d.excluido_em).length,
    }
  }, [lista])

  const filtrados = useMemo(() => {
    const t = termo.trim().toUpperCase()
    return (lista ?? []).filter(d =>
      (situacao === 'excluidos' ? !!d.excluido_em : !d.excluido_em)
      && (situacao === 'excluidos' || (situacao === 'substituidos' ? !!d.substituido_por_id : !d.substituido_por_id))
      && (situacao === 'todos' || situacao === 'substituidos' || situacao === 'excluidos'
        || (situacao === 'aguardando' && !d.cliente_assinou_em)
        || (situacao === 'assinados' && d.cliente_assinou_em)
        || (situacao === 'a_lancar' && d.cliente_assinou_em && !d.lancado_no_sisloc))
      && (!t || [numeroDoDocumento(d), d.dados.cliente, d.dados.referencia, d.nosso_nome, d.cliente_nome,
        ...[...d.dados.equipamentos, ...(d.dados.retirados ?? [])].map(e => `${e.descricao} ${e.patrimonio}`)].some(x => (x ?? '').toUpperCase().includes(t))))
  }, [lista, situacao, termo])

  const chips: [Situacao, string][] = [['todos', 'Todos'], ['aguardando', 'Esperando o cliente'], ['assinados', 'Assinados'], ['a_lancar', 'A lançar no Sisloc']]
  if (conta.substituidos) chips.push(['substituidos', 'Substituídos (alterados)'])
  if (conta.excluidos) chips.push(['excluidos', 'Excluídos'])

  const excluirRascunho = async (r: Rascunho) => {
    if (!window.confirm(`Excluir o rascunho de ${r.dados.cliente || 'cliente sem nome'}? Rascunho não tem assinatura, e some de vez.`)) return
    try { await apagarRascunho(r.id); toast('Rascunho excluído.'); onAtualizar() } catch (e) { erro(e) }
  }

  return (
    <div className="mx-auto max-w-5xl px-3 pb-16 pt-4 sm:px-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Documentos</h1>
          <p className="mt-0.5 max-w-2xl text-[13px] text-slate-500">
            Comprovantes de devolução, manutenção no local, retirada para manutenção e entrega de locação — para quando o
            Sisloc está fora do ar. Nossa assinatura e a do cliente, na tela ou por link.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Botao onClick={onAtualizar}><RefreshCw size={14} />Atualizar</Botao>
          <Botao onClick={() => nav('/documentos?branco=1')} title="O papel para preencher à mão, quando nem o aplicativo dá"><Printer size={14} />Imprimir em branco</Botao>
          {podeChamado && <Botao onClick={() => nav('/documentos?chamado=novo')}><Plus size={15} />Novo chamado</Botao>}
          <Botao variante="primario" onClick={() => nav('/documentos?novo=1')}><FilePlus2 size={15} />Novo documento</Botao>
        </div>
      </div>

      {podeChamado && (
        <div className="mt-4 flex gap-1 border-b border-slate-200">
          {([['documentos', 'Documentos'], ['chamados', `Chamados · ${chamados.length}`]] as const).map(([k, r]) => (
            <button key={k} onClick={() => setBusca(k === 'chamados' ? { aba: 'chamados' } : {})}
              className={cx('toque -mb-px border-b-2 px-3 text-[13.5px] font-semibold transition',
                aba === k ? 'border-brand-700 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800')}>
              {r}
            </button>
          ))}
        </div>
      )}

      {aba === 'chamados' ? <Chamados chamados={chamados} onAtualizar={onAtualizar} /> : (<>

      {falha && <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-[13px] text-red-800 ring-1 ring-red-200">{falha}</p>}

      {/* Rascunhos (0026): começado no PC, terminado no celular — ainda sem assinatura. */}
      {rascunhos.length > 0 && (
        <section className="mt-4 rounded-xl bg-white p-3 shadow-sm ring-1 ring-amber-200">
          <h2 className="mb-2 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-amber-800"><Save size={13} />Rascunhos · {rascunhos.length}</h2>
          <ul className="divide-y divide-slate-100">
            {rascunhos.map(r => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-semibold text-slate-800">{r.dados.cliente || 'Sem cliente'}</div>
                  <div className="truncate text-[11.5px] text-slate-500">
                    {MODELOS[r.tipo].rotulo}{r.substitui_id ? ' · alteração' : ''}
                    {r.tecnico_id ? ` · para ${tecnicoPorId(r.tecnico_id)?.nome ?? 'técnico'}` : ''} · salvo {dataHora(r.atualizado_em)}
                  </div>
                </div>
                <Botao variante="primario" onClick={() => nav(`/documentos?rascunho=${r.id}`)}><PencilLine size={14} />Continuar</Botao>
                <Botao variante="perigo" onClick={() => excluirRascunho(r)}><Trash2 size={14} />Excluir</Botao>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {chips.map(([k, r]) => (
          <button key={k} onClick={() => setSituacao(k)}
            className={cx('toque rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 transition',
              situacao === k ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50')}>
            {r} <span className="ml-1 tabular-nums opacity-70">{conta[k]}</span>
          </button>
        ))}
        <Input value={termo} onChange={e => setTermo(e.target.value)} placeholder="Buscar cliente, OM, patrimônio, número…" className="ml-auto w-full sm:w-72" />
      </div>

      {lista === null && !falha ? <Carregando /> : filtrados.length === 0 ? (
        <div className="mt-4"><Vazio titulo="Nenhum documento aqui" texto="Use “Novo documento”, ou o botão Documento no card do Meu roteiro." /></div>
      ) : (
        <ul className="mt-4 space-y-2">
          {filtrados.map(d => (
            <li key={d.id}>
              <button onClick={() => nav(`/documentos?ver=${d.id}`, { state: { voltar: daqui } })}
                className="w-full rounded-xl bg-white px-4 py-3 text-left shadow-sm ring-1 ring-slate-200 transition hover:ring-brand-300">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-[12.5px] font-bold text-brand-700">{numeroDoDocumento(d)}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">{MODELOS[d.tipo].rotulo}</span>
                  <Situacao d={d} />
                  <span className="ml-auto text-[11.5px] text-slate-400">{dataHora(d.criado_em)}</span>
                </div>
                <div className="mt-1 truncate text-[14px] font-semibold text-slate-800">{d.dados.cliente || '—'}</div>
                <div className="mt-0.5 truncate text-[12px] text-slate-500">
                  {d.dados.referencia && <>{MODELOS[d.tipo].rotuloReferencia} {d.dados.referencia} · </>}
                  {(d.dados.retirados?.length ? 'vem: ' + d.dados.retirados.map(e => [e.descricao, e.patrimonio].filter(Boolean).join(' ')).join(' · ') + ' · vai: ' : '')
                    + d.dados.equipamentos.map(e => [e.descricao, e.patrimonio].filter(Boolean).join(' ')).filter(Boolean).join(' · ')}
                  {' · '}por {d.nosso_nome}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      </>)}
    </div>
  )
}

function Situacao({ d }: { d: DocumentoCampo }) {
  if (d.excluido_em) return <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700 ring-1 ring-red-200">Excluído</span>
  if (d.substituido_por_id) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500 ring-1 ring-slate-200">Substituído (alterado)</span>
  if (!d.cliente_assinou_em) return <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 ring-1 ring-amber-200">Esperando o cliente</span>
  if (d.lancado_no_sisloc) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">Lançado no Sisloc</span>
  return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-200">Assinado{d.cliente_via === 'link' ? ' pelo link' : ''}</span>
}

// ---------------------------------------------------------------- novo documento
function NovoDocumento({ lista, onSalvo, onRascunho, inicial, chamado, tipoChamado, onChamado }: {
  lista: DocumentoCampo[]; onSalvo(id: string): void; onRascunho(): void; inicial?: Inicial
  /** Abrir chamado (0031): vai para a Fila sem técnico, com o documento pronto como rascunho. */
  chamado?: boolean; onChamado?(): void
  /** O tipo que o atalho da aba Chamados já escolheu (`?tipo=`). */
  tipoChamado?: TipoDocumento | null
}) {
  const nav = useNavigate()
  const local = useLocation()
  const { usuario } = useAuth()
  const { tecnicoPorId, tecnicos, clientes: clientesDoRoteiro, demandas, acoes } = useData()
  const { toast, erro } = useToast()

  // Os cards vêm do Meu roteiro pelo estado da navegação.
  const cards = ((local.state as { cards?: Demanda[] } | null)?.cards ?? []) as Demanda[]
  const souTecnico = usuario?.perfil.papel === 'TECNICO'
  // O técnico que vai terminar no celular (o escritório escolhe; o técnico é ele mesmo).
  const [tecnicoDestino, setTecnicoDestino] = useState<string>(() => inicial?.tecnicoId ?? cards[0]?.tecnico_id ?? '')
  const tecnicoId = souTecnico ? usuario!.perfil.tecnico_id : (tecnicoDestino || null)
  const tecnico = tecnicoPorId(souTecnico ? usuario!.perfil.tecnico_id : null)
  const demandaId = inicial?.demandaId ?? cards[0]?.id ?? null
  const [rascunhoId, setRascunhoId] = useState<string | null>(inicial?.rascunhoId ?? null)
  const [salvandoRascunho, setSalvandoRascunho] = useState(false)

  const [tipo, setTipo] = useState<TipoDocumento>(() => inicial?.tipo ?? tipoChamado ?? (cards.length ? tipoDoCard(cards[0].tipo) : 'ENTREGA_LOCACAO'))
  const [dados, setDados] = useState<DadosDocumento>(() => inicial ? { ...dadosVazios(), ...inicial.dados } : cards.length ? dadosDosCards(cards) : dadosVazios())
  const [nosso, setNosso] = useState({
    nome: tecnico?.nome ?? usuario?.perfil.nome ?? '',
    cargo: usuario?.perfil.papel === 'TECNICO' ? 'Técnico' : (usuario?.perfil.papel ? PAPEL_LABEL[usuario.perfil.papel] : ''),
    documento: '',
  })
  const [nossaAss, setNossaAss] = useState<{ png: string | null; em: string | null }>({ png: null, em: null })
  // A nossa assinatura guardada (0025): assina uma vez, os próximos já saem assinados.
  const [guardada, setGuardada] = useState<AssinaturaGuardada | null>(null)
  const [usarGuardada, setUsarGuardada] = useState(false)
  const [guardar, setGuardar] = useState(true)
  useEffect(() => {
    if (!usuario) return
    let vivo = true
    lerAssinaturaGuardada(usuario.id).then(g => {
      if (!vivo || !g) return
      setGuardada(g)
      setUsarGuardada(true)
      setNosso(n => ({ nome: g.nome || n.nome, cargo: g.cargo || n.cargo, documento: g.documento || n.documento }))
    })
    return () => { vivo = false }
  }, [usuario])
  const nossaPng = usarGuardada ? guardada?.assinatura ?? null : nossaAss.png
  const [modoCliente, setModoCliente] = useState<'tela' | 'link'>('tela')
  const [cliente, setCliente] = useState({ nome: '', cargo: '', documento: '' })
  const [clienteAss, setClienteAss] = useState<{ png: string | null; em: string | null }>({ png: null, em: null })
  const [salvando, setSalvando] = useState(false)

  // ---- o cliente do CRM (0024): o do card se acha sozinho; o resto, pela busca
  const [doCrm, setDoCrm] = useState<ClienteCrm | null>(null)
  const [achados, setAchados] = useState<ClienteCrm[]>([])
  const [buscandoCrm, setBuscandoCrm] = useState(false)
  const [mostrarAchados, setMostrarAchados] = useState(false)
  const clienteDoCard = cards[0]?.cliente_id ?? null
  useEffect(() => {
    let vivo = true
    const nome = cards[0]?.cliente_nome ?? ''
    ;(async () => {
      let r = clienteDoCard ? await clientesDoCrm({ clienteId: clienteDoCard }) : []
      if (!r.length && nome.trim().length >= 3) {
        r = (await clientesDoCrm({ busca: nome })).filter(c => [c.nome, c.razao_social].some(x => (x ?? '').trim().toUpperCase() === nome.trim().toUpperCase()))
      }
      if (vivo && r.length === 1) { setDoCrm(r[0]); setDados(d => aplicarClienteCrm(d, r[0])) }
    })()
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteDoCard])
  const termoCliente = dados.cliente
  useEffect(() => {
    if (!mostrarAchados || termoCliente.trim().length < 3) { setAchados([]); return }
    let vivo = true
    setBuscandoCrm(true)
    const t = setTimeout(async () => {
      const r = await clientesDoCrm({ busca: termoCliente })
      if (vivo) { setAchados(r); setBuscandoCrm(false) }
    }, 300)
    return () => { vivo = false; clearTimeout(t) }
  }, [termoCliente, mostrarAchados])
  const escolherDoCrm = (c: ClienteCrm) => {
    setDoCrm(c)
    setDados(d => aplicarClienteCrm(d, c, true))
    setMostrarAchados(false)
    setAchados([])
  }

  const m = MODELOS[tipo]
  const set = <K extends keyof DadosDocumento>(k: K, v: DadosDocumento[K]) => setDados(d => ({ ...d, [k]: v }))

  // ---- o contrato em PDF (0032): o arquivo do CRM, e o que se achou nele
  const ehContrato = tipo === 'CONTRATO'
  const [contrato, setContrato] = useState<{ id: string | null; base64: string; nome: string; sha256: string | null; ancoras: Ancoras | null } | null>(null)
  const [lendoPdf, setLendoPdf] = useState(false)
  useEffect(() => {
    if (!inicial?.pdfId) return
    let vivo = true
    ;(async () => {
      try {
        const g = await lerPdf(inicial.pdfId!)
        if (!vivo || !g) return
        setContrato({ id: g.id, base64: g.pdf, nome: g.nome ?? 'contrato.pdf', sha256: g.sha256, ancoras: null })
        const a = await ancorasDoPdf(g.pdf)
        if (vivo) setContrato(c => c && c.id === g.id ? { ...c, ancoras: a } : c)
      } catch (e) { if (vivo) erro(e) }
    })()
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inicial?.pdfId])
  const escolherPdf = async (arquivo: File | undefined) => {
    if (!arquivo) return
    setLendoPdf(true)
    try {
      const lido = await lerArquivoDeContrato(arquivo)
      setContrato({ id: null, base64: lido.base64, nome: lido.nome, sha256: lido.sha256, ancoras: lido.ancoras })
      // O número e a locatária saem do próprio PDF; o que já estava digitado fica.
      setDados(d => ({
        ...d,
        referencia: d.referencia || lido.ancoras.numero || '',
        contrato: d.contrato || lido.ancoras.numero || '',
        cliente: d.cliente || lido.ancoras.empresaLocataria || '',
      }))
    } catch (e) { erro(e) } finally { setLendoPdf(false) }
  }
  /** O PDF vai ao banco só na hora de salvar — e uma vez só. */
  const garantirPdf = async (): Promise<string | null> => {
    if (!ehContrato || !contrato) return null
    if (contrato.id) return contrato.id
    const id = await guardarPdf({ base64: contrato.base64, nome: contrato.nome, sha256: contrato.sha256 })
    setContrato(c => c ? { ...c, id } : c)
    return id
  }

  // O último documento do mesmo cliente: CNPJ, endereço e contato não se digitam duas vezes.
  const anterior = useMemo(() => {
    const c = dados.cliente.trim().toUpperCase()
    return c ? lista.find(d => d.dados.cliente.trim().toUpperCase() === c) : undefined
  }, [lista, dados.cliente])

  const falta: string[] = []
  if (!dados.cliente.trim()) falta.push('o cliente')
  if (m.troca) {
    if (!(dados.retirados ?? []).some(linhaPreenchida)) falta.push('o equipamento que está vindo')
    if (!dados.equipamentos.some(linhaPreenchida)) falta.push('o equipamento que está indo')
  } else if (!(ehContrato && !chamado) && !dados.equipamentos.some(linhaPreenchida)) falta.push('ao menos um equipamento')
  if (ehContrato && !contrato) falta.push('o PDF do contrato')
  const corrigindo = inicial?.correcao ?? null
  const [motivoCorrecao, setMotivoCorrecao] = useState('')
  if (chamado) {
    if (!dados.local.trim()) falta.push(`o ${m.rotuloLocal.toLowerCase()} (o bairro que o roteiro usa)`)
  } else if (corrigindo) {
    if (!motivoCorrecao.trim()) falta.push('o motivo da correção')
  } else {
    if (!nosso.nome.trim()) falta.push('o nosso nome')
    if (!nossaPng) falta.push('a nossa assinatura')
    if (modoCliente === 'tela' && !cliente.nome.trim()) falta.push('o nome de quem assina pelo cliente')
    if (modoCliente === 'tela' && !clienteAss.png) falta.push('a assinatura do cliente')
    if (ehContrato && modoCliente === 'tela' && !cliente.documento.trim()) falta.push('o CPF de quem assina pela locatária')
  }

  // Chamado (0031): uma demanda por equipamento na FILA, sem técnico nem data,
  // e o documento pronto como rascunho pendurado nelas. O PCM programa.
  const abrirChamado = async () => {
    if (falta.length) return
    setSalvando(true)
    try {
      // O PDF sobe antes da Fila: se não subir, nada vai para a Fila sem documento.
      if (ehContrato) await garantirPdf()
      const n = normalizar(dados.cliente)
      const cli = clientesDoRoteiro.find(c => normalizar(c.nome) === n || (c.apelidos ?? []).some(a => normalizar(a) === n))
      const recado = [
        m.manutencao && dados.relato ? `Relato: ${dados.relato}` : '',
        m.troca && dados.relato ? `Defeito: ${dados.relato}` : '',
        m.troca && (dados.retirados ?? []).some(linhaPreenchida)
          ? `Recolher: ${(dados.retirados ?? []).filter(linhaPreenchida).map(e => [e.descricao, e.patrimonio].filter(Boolean).join(' ')).join(', ')}` : '',
        dados.contato ? `Contato: ${dados.contato}${dados.fone_contato ? ' ' + dados.fone_contato : ''}` : '',
        m.valores && totalDaLocacao(dados.equipamentos) != null ? `Valor: ${moeda(totalDaLocacao(dados.equipamentos)!)} ${PERIODOS[dados.periodo ?? 'MES']}` : '',
        dados.observacoes,
        `Chamado aberto em Documentos (${MODELOS[tipo].rotulo})`,
      ].filter(Boolean).join(' · ')
      const linhas: NovaDemanda[] = dados.equipamentos.filter(linhaPreenchida).map(e => ({
        om: dados.referencia.trim() || null,
        cliente_id: cli?.id ?? null,
        cliente_nome: cli?.nome ?? (dados.cliente.trim().toUpperCase() || null),
        local: dados.local.trim().toUpperCase() || null,
        tipo: tipoDaDemanda(tipo),
        equipamento_id: null,
        equipamento_nome: e.descricao.trim().toUpperCase() || null,
        patrimonio: e.patrimonio.trim() || null,
        quantidade: Number(String(e.qtde).replace(',', '.')) || 1,
        unidade: e.un || null,
        tecnico_id: null, veiculo: null,
        data_abertura: hojeISO(), data_planejada: null, data_reagendada: null,
        observacao: recado.slice(0, 500) || null,
        origem: 'COMERCIAL',
      }))
      const { criadas, duplicadas } = await acoes.lancar(linhas, demandas)
      if (!criadas.length) throw new Error('Nada foi para a Fila: esses equipamentos já têm demanda aberta para este cliente.')
      await acoes.aprenderCadastros(criadas, clientesDoRoteiro, []).catch(() => null)
      const limpos: DadosDocumento = {
        ...dados, equipamentos: dados.equipamentos.filter(linhaPreenchida),
        retirados: m.troca ? (dados.retirados ?? []).filter(linhaPreenchida) : [],
      }
      await salvarRascunho({ tipo, dados: limpos, demandaId: criadas[0].id, tecnicoId: null, substituiId: null,
        chamado: { demandaIds: criadas.map(c => c.id) }, pdfId: await garantirPdf() })
      toast(`Chamado aberto: ${criadas.length} demanda(s) na Fila, esperando o PCM programar.`)
      if (duplicadas.length) toast(`${duplicadas.length} equipamento(s) já tinham demanda aberta e não entraram de novo.`, 'info')
      onChamado?.()
    } catch (e) { erro(e) } finally { setSalvando(false) }
  }

  // Correção administrativa (0028): a revisão leva as assinaturas da original.
  const salvarCorrecao = async () => {
    if (!corrigindo || !inicial?.substitui || falta.length) return
    setSalvando(true)
    try {
      const limpos: DadosDocumento = {
        ...dados,
        equipamentos: dados.equipamentos.filter(linhaPreenchida),
        retirados: m.troca ? (dados.retirados ?? []).filter(linhaPreenchida) : [],
      }
      const id = await corrigirDocumento(inicial.substitui.id, limpos, motivoCorrecao, tipo !== corrigindo.tipoOriginal ? tipo : null)
      toast('Corrigido. As assinaturas da original foram mantidas, e o papel diz isso.')
      onSalvo(id)
    } catch (e) { erro(e) } finally { setSalvando(false) }
  }

  const salvar = async () => {
    if (!usuario || falta.length) return
    setSalvando(true)
    try {
      const limpos: DadosDocumento = {
        ...dados,
        equipamentos: dados.equipamentos.filter(linhaPreenchida),
        retirados: m.troca ? (dados.retirados ?? []).filter(linhaPreenchida) : [],
      }
      const pessoaNossa: AssinaturaPessoa = {
        ...nosso, assinatura: nossaPng!, em: usarGuardada ? new Date().toISOString() : nossaAss.em!,
      }
      const pessoaCliente: AssinaturaPessoa | null = modoCliente === 'tela'
        ? { ...cliente, assinatura: clienteAss.png!, em: clienteAss.em! } : null
      const id = await emitirDocumento({
        tipo, dados: limpos, demandaId, tecnicoId: tecnicoId ?? null,
        nosso: pessoaNossa, cliente: pessoaCliente, usuarioId: usuario.id, substituiId: inicial?.substitui?.id ?? null,
        pdfId: await garantirPdf(),
      })
      // O rascunho virou documento: some da lista.
      if (rascunhoId) await apagarRascunho(rascunhoId).catch(() => {})
      // Guardar não pode derrubar o documento, que já está salvo: vira aviso.
      const mudou = !guardada || guardada.assinatura !== nossaPng || guardada.nome !== nosso.nome
        || (guardada.cargo ?? '') !== nosso.cargo || (guardada.documento ?? '') !== nosso.documento
      if ((usarGuardada || guardar) && mudou) {
        await guardarAssinatura({ ...nosso, assinatura: nossaPng! }).catch(e => toast(e instanceof Error ? e.message : String(e), 'info'))
      }
      toast(modoCliente === 'tela' ? 'Documento salvo e assinado.' : 'Documento salvo. Agora mande o link ao cliente.')
      onSalvo(id)
    } catch (e) { erro(e) } finally { setSalvando(false) }
  }

  // Pré-salvar: começa no PC, termina no celular. Sem assinatura — ela é do fim.
  const salvarComoRascunho = async () => {
    setSalvandoRascunho(true)
    try {
      const id = await salvarRascunho({ id: rascunhoId, tipo, dados, demandaId, tecnicoId: tecnicoId ?? null, substituiId: inicial?.substitui?.id ?? null,
        pdfId: await garantirPdf() })
      setRascunhoId(id)
      onRascunho()
      toast(tecnicoId && !souTecnico
        ? `Rascunho salvo. ${tecnicoPorId(tecnicoId)?.nome ?? 'O técnico'} acha em Documentos › Rascunhos, no celular.`
        : 'Rascunho salvo. Continue em Documentos › Rascunhos, de qualquer aparelho.')
    } catch (e) { erro(e) } finally { setSalvandoRascunho(false) }
  }

  const [vendoPrevia, setVendoPrevia] = useState(false)
  const { imprimir } = usePrint()
  const folhaPrevia = corrigindo ? (
    <FolhaDocumento tipo={tipo} numero={null} dados={dados} emitidoEm={null} rascunho nosso={corrigindo.nosso} cliente={corrigindo.cliente}
      correcao={{ motivo: motivoCorrecao || '…', por: usuario?.perfil.nome ?? null, em: new Date().toISOString(), tipoAnterior: corrigindo.tipoOriginal }} />
  ) : (
    <FolhaDocumento tipo={tipo} numero={null} dados={dados} emitidoEm={null} rascunho
      nosso={{ ...nosso, assinatura: nossaPng, em: usarGuardada ? new Date().toISOString() : nossaAss.em }}
      cliente={modoCliente === 'tela' ? { ...cliente, assinatura: clienteAss.png, em: clienteAss.em } : { nome: null, cargo: null, documento: null, assinatura: null, em: null }} />
  )

  // O contrato do jeito que vai sair: as assinaturas colhidas até aqui, nos lugares.
  const pedidoDoContrato = contrato ? {
    base64: contrato.base64, sha256: contrato.sha256, numeroApp: 'APP-——', emitidoEm: null,
    nosso: { nome: chamado ? null : nosso.nome || null, cargo: chamado ? null : nosso.cargo || null, documento: chamado ? null : nosso.documento || null,
      assinatura: chamado ? null : nossaPng, em: chamado ? null : usarGuardada ? new Date().toISOString() : nossaAss.em },
    cliente: modoCliente === 'tela' && !chamado
      ? { nome: cliente.nome || null, cargo: cliente.cargo || null, documento: cliente.documento || null, assinatura: clienteAss.png, em: clienteAss.em, via: 'tela' }
      : { nome: null, cargo: null, documento: null, assinatura: null, em: null },
  } : null

  return (
    <div className="mx-auto max-w-3xl px-3 pb-32 pt-3 sm:px-4">
      <button onClick={() => nav(-1)} className="toque inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15} />Voltar</button>
      <h1 className="mt-1 text-xl font-bold text-slate-900">
        {chamado ? 'Novo chamado' : corrigindo && inicial?.substitui ? `Corrigir ${inicial.substitui.rotulo} sem nova assinatura`
          : inicial?.substitui ? `Alterar ${inicial.substitui.rotulo}` : rascunhoId ? 'Continuar o rascunho' : 'Novo documento'}
      </h1>
      {chamado && (
        <p className="mt-2 rounded-lg bg-brand-50 px-3 py-2.5 text-[12.5px] text-brand-900 ring-1 ring-brand-100">
          O chamado vai para a <b>Fila do Roteiros</b> — uma demanda por equipamento, <b>sem técnico e sem data</b> — e fica esperando o
          PCM programar no Planejamento. O documento já fica preenchido: quando cair no roteiro de um técnico, ele abre o card e só colhe as assinaturas.
        </p>
      )}
      {cards.length > 0 && <p className="text-[12.5px] text-slate-500">Preenchido a partir do card do roteiro — confira e complete.</p>}
      {corrigindo && inicial?.substitui && (
        <p className="mt-2 rounded-lg bg-orange-50 px-3 py-2.5 text-[12.5px] text-orange-900 ring-1 ring-orange-200">
          Para <b>padronizar</b> — nome do cliente, equipamento esquecido, um número digitado errado. Sai a revisão com o mesmo número,
          com <b>as duas assinaturas da {inicial.substitui.rotulo}</b> e uma nota no papel dizendo o que se corrigiu, quem e quando.
          A {inicial.substitui.rotulo} fica guardada como estava. Se o cliente precisa concordar com a mudança, use <b>Alterar</b>.
        </p>
      )}
      {!corrigindo && inicial?.substitui && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 ring-1 ring-amber-200">
          Ao salvar, sai a <b>revisão nova, com o mesmo número</b>, e a {inicial.substitui.rotulo} fica marcada como substituída —
          não se apaga. O texto mudou: <b>o cliente assina de novo</b> (na tela ou pelo link novo).
        </p>
      )}
      {!souTecnico && !corrigindo && !chamado && (
        <div className="mt-3 rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
          <Campo rotulo="Quem termina no celular (opcional)">
            <select value={tecnicoDestino} onChange={e => setTecnicoDestino(e.target.value)} className="campo">
              <option value="">Ninguém — fica comigo e com o escritório</option>
              {tecnicos.filter(t => t.ativo || t.id === tecnicoDestino).map(t => <option key={t.id} value={t.id}>{t.nome}</option>)}
            </select>
          </Campo>
          <p className="mt-1 text-[11.5px] text-slate-500">Escolha o técnico e use <b>Salvar rascunho</b>: ele abre no celular, colhe a assinatura do cliente e fecha.</p>
        </div>
      )}

      {chamado ? (
        <Bloco titulo="1. Qual chamado">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {CATEGORIAS_CHAMADO.map(c => {
              const marcada = categoriaDoChamado(tipo) === c.categoria
              return (
                <button key={c.categoria} type="button" onClick={() => { if (!marcada) setTipo(c.tipos[0]) }}
                  className={cx('toque rounded-xl px-3 py-3 text-center text-[15px] font-bold ring-1 transition',
                    marcada ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>
                  {c.rotulo}
                </button>
              )
            })}
          </div>
          {(() => {
            // Manutenção pede no local, retirada ou entrega; Contrato pede o comprovante ou o contrato em PDF.
            const cat = CATEGORIAS_CHAMADO.find(c => c.categoria === categoriaDoChamado(tipo))
            if (!cat || cat.tipos.length < 2) return null
            return (
              <div className="mt-3">
                <div className="rotulo mb-1.5">{cat.categoria === 'MANUTENCAO' ? 'Que manutenção' : 'Que documento'}</div>
                <div className="flex flex-wrap gap-2">
                  {cat.tipos.map(t => (
                    <button key={t} type="button" onClick={() => setTipo(t)}
                      className={cx('toque inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold transition',
                        tipo === t ? 'bg-brand-100 text-brand-900 ring-2 ring-brand-600' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50')}>
                      {tipo === t && <CheckCircle2 size={14} />}{t === 'ENTREGA_LOCACAO' && cat.categoria === 'CONTRATO' ? 'Comprovante de entrega' : MODELOS[t].rotulo}
                    </button>
                  ))}
                </div>
              </div>
            )
          })()}
          <p className="mt-2 text-[12px] text-slate-500">
            Vai para a Fila como <b>{tipoDaDemanda(tipo) === 'LOCACAO' ? 'LOCAÇÃO' : tipoDaDemanda(tipo)}</b>; o documento é o de <b>{MODELOS[tipo].rotulo.toLowerCase().replace('(pdf)', 'em PDF')}</b>.
          </p>
        </Bloco>
      ) : (
      <Bloco titulo="1. Qual documento">
        <div className="grid grid-cols-2 gap-2">
          {TIPOS_DOCUMENTO.map(t => (
            <button key={t} type="button" onClick={() => setTipo(t)}
              className={cx('toque rounded-xl px-3 py-2 text-left text-[13px] font-bold ring-1 transition disabled:opacity-40',
                tipo === t ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>
              {MODELOS[t].rotulo}
            </button>
          ))}
        </div>
      </Bloco>
      )}

      {corrigindo && tipo !== corrigindo.tipoOriginal && (
        <p className="mt-2 rounded-lg bg-orange-50 px-3 py-2.5 text-[12.5px] text-orange-900 ring-1 ring-orange-200">
          O tipo muda de <b>{MODELOS[corrigindo.tipoOriginal].rotulo}</b> para <b>{MODELOS[tipo].rotulo}</b> — e com ele a declaração do papel.
          As assinaturas continuam as da original, e a nota da correção diz que o tipo foi corrigido.
        </p>
      )}

      {ehContrato && (
        <Bloco titulo="O contrato em PDF">
          <p className="text-[12.5px] text-slate-600">
            O PDF que o CRM gerou. As assinaturas vão <b>nos lugares dele</b> — a linha da locadora, a da locatária, o nome e o CPF de
            quem assina e as rubricas de cada página — e no fim entra uma página do aplicativo com o registro das assinaturas.
          </p>
          <label className={cx('toque mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed px-3 py-4 text-[13.5px] font-bold transition',
            contrato ? 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50' : 'border-brand-300 bg-brand-50 text-brand-800 hover:bg-brand-100')}>
            {lendoPdf ? <Loader2 size={16} className="animate-spin" /> : <FileUp size={16} />}
            {lendoPdf ? 'Lendo o PDF…' : contrato ? 'Trocar o PDF' : 'Escolher o PDF do contrato'}
            <input type="file" accept="application/pdf,.pdf" className="sr-only" disabled={lendoPdf}
              onChange={e => { escolherPdf(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          {contrato && (
            <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2.5 text-[12.5px] text-slate-700 ring-1 ring-slate-200">
              <div className="font-semibold text-slate-800">{contrato.nome}{contrato.ancoras?.numero ? ` · contrato nº ${contrato.ancoras.numero}` : ''}</div>
              {!contrato.ancoras ? (
                <div className="mt-1 text-slate-500">Procurando os lugares de assinar…</div>
              ) : contrato.ancoras.locadora && contrato.ancoras.locataria ? (
                <ul className="mt-1.5 space-y-0.5">
                  <li className="text-emerald-800">✓ Assinatura da locadora e da locatária, na última página</li>
                  <li className={contrato.ancoras.locatariaNome ? 'text-emerald-800' : 'text-slate-500'}>
                    {contrato.ancoras.locatariaNome ? '✓' : '—'} Nome{contrato.ancoras.locatariaCpf ? ' e CPF' : ''} de quem assina pela locatária
                  </li>
                  <li className={contrato.ancoras.rubricas.length ? 'text-emerald-800' : 'text-slate-500'}>
                    {contrato.ancoras.rubricas.length ? `✓ Rubricas em ${contrato.ancoras.rubricas.length} página(s)` : '— Sem campo de rubrica'}
                  </li>
                </ul>
              ) : (
                <p className="mt-1.5 text-amber-800">
                  Não achei os campos de assinatura neste PDF: as assinaturas vão na página do registro, no fim. Confira na prévia.
                </p>
              )}
            </div>
          )}
        </Bloco>
      )}

      <Bloco titulo="2. Cliente e local">
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo rotulo={m.rotuloReferencia === 'CONTRATO' ? 'Contrato / OS' : m.rotuloReferencia === 'FICHA' ? 'Ficha / OM' : 'Nº da OM'}>
            <Input value={dados.referencia} onChange={e => set('referencia', e.target.value)} placeholder={m.rotuloReferencia === 'FICHA' ? '001429/26' : '041803'} />
          </Campo>
          <Campo rotulo="Data prevista"><Input type="date" value={dados.data_prevista} onChange={e => set('data_prevista', e.target.value)} /></Campo>
          <div className="relative sm:col-span-2">
            <Campo rotulo="Cliente * — busca no CRM por nome, CNPJ ou código do Sisloc">
              <Input value={dados.cliente} autoComplete="off"
                onChange={e => { set('cliente', e.target.value); setDoCrm(null); setMostrarAchados(true) }}
                onFocus={() => setMostrarAchados(true)}
                onBlur={() => setTimeout(() => setMostrarAchados(false), 200)}
                placeholder="Digite 3 letras do cliente, o CNPJ ou o código do Sisloc" />
            </Campo>
            {mostrarAchados && (achados.length > 0 || buscandoCrm) && (
              <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl bg-white shadow-lg ring-1 ring-slate-200">
                {buscandoCrm && !achados.length && <li className="px-3 py-2 text-[12.5px] text-slate-500">Procurando no CRM…</li>}
                {achados.map(c => (
                  <li key={c.empresa_id}>
                    <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => escolherDoCrm(c)}
                      className="w-full px-3 py-2 text-left hover:bg-brand-50">
                      <div className="truncate text-[13px] font-semibold text-slate-800">{c.razao_social || c.nome}</div>
                      <div className="truncate text-[11.5px] text-slate-500">
                        {[c.razao_social && c.nome !== c.razao_social ? c.nome : null, formatarDocumento(c.documento), c.endereco,
                          c.codigo_sisloc ? `Sisloc ${c.codigo_sisloc}` : null].filter(Boolean).join(' · ')}
                        {c.sisloc_situacao && c.sisloc_situacao !== 'Normal' && <b className="ml-1 text-red-700">{c.sisloc_situacao}</b>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {doCrm && (
              <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-emerald-800">
                <Building2 size={13} />Dados do CRM{doCrm.codigo_sisloc ? ` · Sisloc ${doCrm.codigo_sisloc}` : ''} — confira e complete.
                {doCrm.sisloc_situacao && /bloq|alerta/i.test(doCrm.sisloc_situacao) && (
                  <span className="inline-flex items-center gap-1 rounded bg-red-50 px-1.5 py-0.5 font-bold text-red-700 ring-1 ring-red-200"><AlertTriangle size={12} />{doCrm.sisloc_situacao} no Sisloc</span>
                )}
              </p>
            )}
          </div>
          {anterior && !dados.cnpj && (
            <button type="button" onClick={() => setDados(d => ({ ...d, endereco: d.endereco || anterior.dados.endereco, cnpj: anterior.dados.cnpj, fone: anterior.dados.fone, contato: d.contato || anterior.dados.contato, fone_contato: d.fone_contato || anterior.dados.fone_contato, obra: d.obra || anterior.dados.obra }))}
              className="sm:col-span-2 rounded-lg bg-brand-50 px-3 py-2 text-left text-[12.5px] font-semibold text-brand-800 ring-1 ring-brand-100 hover:bg-brand-100">
              Usar CNPJ, endereço e contato do último documento deste cliente ({numeroDoc(anterior.numero)})
            </button>
          )}
          <Campo rotulo="Endereço" className="sm:col-span-2"><Input value={dados.endereco} onChange={e => set('endereco', e.target.value)} /></Campo>
          <Campo rotulo="CNPJ"><Input value={dados.cnpj} onChange={e => set('cnpj', e.target.value)} inputMode="numeric" /></Campo>
          <Campo rotulo="Fone"><Input value={dados.fone} onChange={e => set('fone', e.target.value)} inputMode="tel" /></Campo>
          <Campo rotulo={m.rotuloLocal} className="sm:col-span-2"><Input value={dados.local} onChange={e => set('local', e.target.value)} /></Campo>
          <Campo rotulo="Obra"><Input value={dados.obra} onChange={e => set('obra', e.target.value)} /></Campo>
          {(tipo === 'MANUTENCAO_LOCAL' || tipo === 'RETIRADA_MANUTENCAO' || tipo === 'ENTREGA_LOCACAO' || tipo === 'ENTRADA_MANUTENCAO' || tipo === 'ENTREGA_POS_MANUTENCAO') && (
            <Campo rotulo="Contrato de locação"><Input value={dados.contrato} onChange={e => set('contrato', e.target.value)} placeholder="001468/24" /></Campo>
          )}
          <Campo rotulo="Contato"><Input value={dados.contato} onChange={e => set('contato', e.target.value)} /></Campo>
          <Campo rotulo="Fone do contato"><Input value={dados.fone_contato} onChange={e => set('fone_contato', e.target.value)} inputMode="tel" /></Campo>
        </div>
      </Bloco>

      {!(ehContrato && !chamado) && <>
      <Bloco titulo={m.troca ? '3. Equipamentos da troca' : '3. Equipamentos'}>
        {m.troca ? (
          <div className="space-y-4">
            <div>
              <h3 className="mb-1.5 text-[13px] font-bold text-slate-800">⬅ Que está VINDO — devolvido pelo cliente</h3>
              <ListaEquipamentos linhas={dados.retirados ?? []} onChange={l => set('retirados', l)} />
            </div>
            <div>
              <h3 className="mb-1.5 text-[13px] font-bold text-slate-800">➡ Que está INDO — enviado ao cliente</h3>
              <ListaEquipamentos linhas={dados.equipamentos} onChange={l => set('equipamentos', l)} />
            </div>
          </div>
        ) : m.valores ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <Campo rotulo="O valor é">
                <select value={dados.periodo ?? 'MES'} onChange={e => set('periodo', e.target.value as PeriodoLocacao)} className="campo">
                  {(Object.keys(PERIODOS) as PeriodoLocacao[]).map(p => <option key={p} value={p}>{PERIODOS[p]}</option>)}
                </select>
              </Campo>
              <p className="pb-2 text-[12.5px] text-slate-600">
                {totalDaLocacao(dados.equipamentos) != null
                  ? <>Total da locação: <b className="text-slate-900">{moeda(totalDaLocacao(dados.equipamentos)!)}</b> {PERIODOS[dados.periodo ?? 'MES']}</>
                  : 'Ponha o valor de uma unidade em cada equipamento: o papel mostra o total da linha e o da locação.'}
              </p>
            </div>
            <ListaEquipamentos comValor linhas={dados.equipamentos} onChange={l => set('equipamentos', l)} />
          </div>
        ) : (
          <ListaEquipamentos linhas={dados.equipamentos} onChange={l => set('equipamentos', l)} />
        )}
      </Bloco>

      <Bloco titulo={m.manutencao ? '4. Manutenção' : '4. Observações'}>
        {m.manutencao ? (
          <div className="grid gap-3">
            <Campo rotulo="Relato do cliente"><Input value={dados.relato} onChange={e => set('relato', e.target.value)} placeholder="DEFEITO: NÃO INFORMADO." /></Campo>
            <Campo rotulo={m.rotuloProblema ?? 'Problema encontrado'}><Input value={dados.problema} onChange={e => set('problema', e.target.value)}
              placeholder={tipo === 'ENTREGA_POS_MANUTENCAO' ? 'Troca do rolamento e revisão geral' : 'Equipamento não apresentou defeito'} /></Campo>
            <Campo rotulo="Observações técnicas"><Textarea rows={3} value={dados.observacoes} onChange={e => set('observacoes', e.target.value)} /></Campo>
          </div>
        ) : (
          <div className="grid gap-3">
            {m.troca && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo rotulo="Defeito reclamado"><Input value={dados.relato} onChange={e => set('relato', e.target.value)} placeholder="Parou de funcionar" /></Campo>
                <Campo rotulo="Vendedor"><Input value={dados.vendedor ?? ''} onChange={e => set('vendedor', e.target.value)} /></Campo>
              </div>
            )}
            <Textarea rows={4} value={dados.observacoes} onChange={e => set('observacoes', e.target.value)} placeholder="Solicitante, telefone, estado do equipamento, acessórios…" />
          </div>
        )}
      </Bloco>
      </>}

      {chamado ? null : corrigindo ? (
        <Bloco titulo="5. Motivo da correção">
          <Input value={motivoCorrecao} onChange={e => setMotivoCorrecao(e.target.value)} maxLength={300}
            placeholder="Nome do cliente padronizado pelo CRM; equipamento esquecido incluído" />
          <p className="mt-1.5 text-[12px] text-slate-500">Vai impresso no papel, com o seu nome e a hora. As assinaturas não mudam.</p>
        </Bloco>
      ) : (
        <>
      <Bloco titulo="5. Nossa assinatura">
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo rotulo="Nome *"><Input value={nosso.nome} onChange={e => setNosso(n => ({ ...n, nome: e.target.value }))} /></Campo>
          <Campo rotulo="Cargo"><Input value={nosso.cargo} onChange={e => setNosso(n => ({ ...n, cargo: e.target.value }))} /></Campo>
          <Campo rotulo="Documento"><Input value={nosso.documento} onChange={e => setNosso(n => ({ ...n, documento: e.target.value }))} placeholder="matrícula, RG ou CPF" /></Campo>
        </div>
        {usarGuardada && guardada?.assinatura ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <div className="flex h-[110px] min-w-[220px] flex-1 items-center justify-center rounded-xl bg-[#ffffff] ring-1 ring-[#cbd5e1]">
              <img src={guardada.assinatura} alt="Sua assinatura guardada" className="max-h-[96px] max-w-full object-contain" />
            </div>
            <div className="text-[12.5px] text-slate-600">
              <p className="font-semibold text-emerald-700">Sua assinatura guardada vai neste documento.</p>
              <Botao type="button" className="mt-1.5" onClick={() => { setUsarGuardada(false); setNossaAss({ png: null, em: null }) }}>Assinar de novo</Botao>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-3"><AssinaturaPad onChange={(png, em) => setNossaAss({ png, em })} /></div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-[12.5px] text-slate-600">
                <input type="checkbox" checked={guardar} onChange={e => setGuardar(e.target.checked)} />
                Guardar minha assinatura para os próximos documentos
              </label>
              {guardada?.assinatura && <button type="button" onClick={() => setUsarGuardada(true)} className="text-[12.5px] font-semibold text-brand-700 hover:underline">Usar a guardada</button>}
            </div>
          </>
        )}
      </Bloco>

      <Bloco titulo="6. Assinatura do cliente">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setModoCliente('tela')}
            className={cx('toque flex items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold ring-1', modoCliente === 'tela' ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200')}>
            <FileSignature size={15} />Assinar agora, na tela
          </button>
          <button type="button" onClick={() => setModoCliente('link')}
            className={cx('toque flex items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold ring-1', modoCliente === 'link' ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200')}>
            <Link2 size={15} />Mandar link ao cliente
          </button>
        </div>
        {modoCliente === 'tela' ? (
          <div className="mt-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Campo rotulo="Nome de quem assina *"><Input value={cliente.nome} onChange={e => setCliente(c => ({ ...c, nome: e.target.value }))} /></Campo>
              <Campo rotulo="Cargo"><Input value={cliente.cargo} onChange={e => setCliente(c => ({ ...c, cargo: e.target.value }))} placeholder="Almoxarifado" /></Campo>
              <Campo rotulo={ehContrato ? 'CPF (vai no contrato)' : 'Documento'}><Input value={cliente.documento} onChange={e => setCliente(c => ({ ...c, documento: e.target.value }))} placeholder={ehContrato ? '000.000.000-00' : 'RG ou CPF'} inputMode={ehContrato ? 'numeric' : undefined} /></Campo>
            </div>
            <div className="mt-3"><AssinaturaPad onChange={(png, em) => setClienteAss({ png, em })} /></div>
          </div>
        ) : (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2.5 text-[12.5px] text-slate-600 ring-1 ring-slate-200">
            Ao salvar, o documento abre com o link e o botão do WhatsApp. O cliente abre no celular dele, confere o documento e
            assina com o dedo — sem login. O link vale 15 dias e assina uma vez só.
          </p>
        )}
      </Bloco>
        </>
      )}

      {vendoPrevia && (
        <section className="mt-4">
          <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wider text-slate-500">Prévia do documento</h2>
          {ehContrato
            ? pedidoDoContrato ? <FolhaContrato {...pedidoDoContrato} marcarLugares /> : <p className="rounded-lg bg-slate-50 px-3 py-6 text-center text-[13px] text-slate-500 ring-1 ring-slate-200">Escolha o PDF do contrato para ver a prévia.</p>
            : <FolhaNaTela>{folhaPrevia}</FolhaNaTela>}
        </section>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-3 py-2.5 pb-[calc(0.625rem+var(--safe-bottom))] backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
          <span title={falta.join(', ')} className="min-w-0 flex-1 truncate text-[12px] text-slate-500">{falta.length ? `Falta ${falta.join(', ')}.` : 'Pronto para salvar.'}</span>
          <Botao type="button" onClick={() => setVendoPrevia(v => !v)}><Eye size={14} />{vendoPrevia ? 'Fechar a prévia' : 'Pré-visualizar'}</Botao>
          {ehContrato ? (
            <Botao type="button" disabled={!pedidoDoContrato} title="Imprime o contrato, com as assinaturas colhidas até aqui"
              onClick={() => pedidoDoContrato && gerarContrato(pedidoDoContrato).then(imprimirPdf).catch(erro)}><Printer size={14} />Imprimir</Botao>
          ) : !corrigindo && (
            <Botao type="button" title="Imprime o que já está preenchido; o que falta sai em branco, para completar à mão" onClick={() => imprimir(
              <FolhaDocumento mao tipo={tipo} numero={null} dados={dados} emitidoEm={null}
                nosso={{ nome: chamado ? null : nosso.nome || null, cargo: chamado ? null : nosso.cargo || null, documento: chamado ? null : nosso.documento || null, assinatura: null, em: null }}
                cliente={{ nome: null, cargo: null, documento: null, assinatura: null, em: null }} />,
            )}><Printer size={14} />Imprimir</Botao>
          )}
          {chamado ? (
            <Botao type="button" variante="primario" disabled={!!falta.length || salvando} onClick={abrirChamado}>
              <CheckCircle2 size={15} />{salvando ? 'Abrindo…' : 'Abrir chamado'}
            </Botao>
          ) : corrigindo ? (
            <Botao type="button" variante="sucesso" disabled={!!falta.length || salvando} onClick={salvarCorrecao}>
              <CheckCircle2 size={15} />{salvando ? 'Salvando…' : 'Salvar correção'}
            </Botao>
          ) : (
            <>
              <Botao type="button" disabled={salvandoRascunho || !dados.cliente.trim()} onClick={salvarComoRascunho} title="Guarda sem assinatura, para terminar depois — em outro aparelho, ou com o técnico">
                <Save size={14} />{salvandoRascunho ? 'Salvando…' : 'Salvar rascunho'}
              </Botao>
              <Botao type="button" variante="sucesso" disabled={!!falta.length || salvando} onClick={salvar}>
                <CheckCircle2 size={15} />{salvando ? 'Salvando…' : modoCliente === 'tela' ? 'Salvar assinado' : 'Salvar e gerar o link'}
              </Botao>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200">
      <h2 className="mb-2.5 text-[12px] font-bold uppercase tracking-wider text-slate-500">{titulo}</h2>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------- documento aberto
const LISTA_LEMBRADA = 'documentos:lista'
function listaLembrada(): string {
  try { const v = sessionStorage.getItem(LISTA_LEMBRADA); if (v && v.startsWith('/documentos')) return v } catch { /* sem armazenamento */ }
  return '/documentos'
}

function DocumentoAberto({ id, onMudou }: { id: string; onMudou(): void }) {
  const nav = useNavigate()
  // A lista de onde se veio (aba, situação e busca); sem ela, a lista inteira.
  const voltar = ((useLocation().state as { voltar?: string } | null)?.voltar) ?? listaLembrada()
  const { usuario } = useAuth()
  const { toast, erro } = useToast()
  const { imprimir } = usePrint()
  const [doc, setDoc] = useState<DocumentoCampo | null | undefined>(undefined)
  const [assinando, setAssinando] = useState(false)
  const [retirando, setRetirando] = useState(false)
  const [motivo, setMotivo] = useState('')
  // 0032: o PDF do contrato, lido uma vez.
  const [pdf, setPdf] = useState<PdfGuardado | null>(null)
  // 0033: excluir (ou desfazer) — o motivo aberto.
  const [excluindo, setExcluindo] = useState(false)
  const [motivoExclusao, setMotivoExclusao] = useState('')

  const carregar = useCallback(async () => {
    try { setDoc(await lerDocumento(id)) } catch (e) { erro(e); setDoc(null) }
  }, [id, erro])
  const pdfId = doc?.tipo === 'CONTRATO' ? doc.pdf_id ?? null : null
  useEffect(() => {
    if (!pdfId) return
    let vivo = true
    lerPdf(pdfId).then(g => { if (vivo) setPdf(g) }).catch(erro)
    return () => { vivo = false }
  }, [pdfId, erro])
  useEffect(() => { carregar() }, [carregar])
  // Esperando o cliente assinar pelo link: confere a cada 10 s.
  useEffect(() => {
    if (!doc || doc.cliente_assinou_em) return
    const t = setInterval(carregar, 10000)
    return () => clearInterval(t)
  }, [doc, carregar])

  if (doc === undefined) return <Carregando />
  if (doc === null) return <div className="mx-auto max-w-lg px-4 py-8"><Vazio titulo="Documento não encontrado" /></div>

  const papel = usuario?.perfil.papel
  const escritorio = papel === 'ADMIN' || papel === 'PCM' || papel === 'COMERCIAL' || papel === 'EXPEDICAO'
  const link = linkDeAssinatura(doc.link_token)
  const folha = (
    <FolhaDocumento tipo={doc.tipo} numero={doc.numero_base ?? doc.numero} revisao={doc.revisao} dados={doc.dados} emitidoEm={doc.criado_em}
      correcao={doc.correcao_motivo ? { motivo: doc.correcao_motivo, por: doc.correcao_por ?? null, em: doc.correcao_em ?? null, tipoAnterior: doc.correcao_tipo_anterior ?? null } : null}
      nosso={{ nome: doc.nosso_nome, cargo: doc.nosso_cargo, documento: doc.nosso_documento, assinatura: doc.nossa_assinatura, em: doc.nosso_assinou_em }}
      cliente={{ nome: doc.cliente_nome, cargo: doc.cliente_cargo, documento: doc.cliente_documento, assinatura: doc.cliente_assinatura, em: doc.cliente_assinou_em }} />
  )
  // Substituído por uma revisão (0026) ou excluído (0033): só se lê, imprime e gera o PDF.
  const excluido = !!doc.excluido_em
  const vivo = !doc.substituido_por_id && !excluido
  // Excluir: o escritório, qualquer um; o técnico, o que o cliente ainda não assinou (o banco confere).
  const podeExcluir = !doc.substituido_por_id && (escritorio || !doc.cliente_assinou_em)
  const excluir = async () => {
    if (motivoExclusao.trim().length < 3) return
    try {
      await excluirDocumento(doc.id, motivoExclusao, usuario?.perfil.nome ?? '', !excluido)
      toast(excluido ? 'Exclusão desfeita: o documento voltou.' : 'Documento excluído. Fica guardado, com o motivo, em Excluídos.')
      setExcluindo(false); setMotivoExclusao(''); carregar(); onMudou()
    } catch (e) { erro(e) }
  }
  const ehContrato = doc.tipo === 'CONTRATO'
  const pedidoDoContrato = ehContrato && pdf ? {
    base64: pdf.pdf, sha256: pdf.sha256, numeroApp: numeroDoDocumento(doc), emitidoEm: doc.criado_em,
    nosso: { nome: doc.nosso_nome, cargo: doc.nosso_cargo, documento: doc.nosso_documento, assinatura: doc.nossa_assinatura, em: doc.nosso_assinou_em },
    cliente: { nome: doc.cliente_nome, cargo: doc.cliente_cargo, documento: doc.cliente_documento, assinatura: doc.cliente_assinatura, em: doc.cliente_assinou_em, via: doc.cliente_via },
  } : null

  const retirar = async () => {
    if (!motivo.trim()) return
    try {
      await retirarAssinatura(doc.id, motivo)
      toast('Assinatura retirada. Colha de novo — na tela ou pelo link.')
      setRetirando(false); setMotivo(''); carregar(); onMudou()
    } catch (e) { erro(e) }
  }

  const lancar = async (sim: boolean) => {
    try { await marcarLancado(doc.id, sim, usuario!.id); toast(sim ? 'Marcado como lançado no Sisloc.' : 'Desfeito.'); carregar(); onMudou() } catch (e) { erro(e) }
  }

  return (
    <div className="mx-auto max-w-5xl px-3 pb-16 pt-3 sm:px-4">
      <button onClick={() => nav(voltar)} className="toque inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15} />Documentos</button>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold text-slate-900">{numeroDoDocumento(doc)} · {MODELOS[doc.tipo].rotulo}</h1>
        <Situacao d={doc} />
      </div>

      <div className="mt-3 flex flex-wrap gap-2 print:hidden">
        {ehContrato ? (
          pedidoDoContrato ? (
            <>
              <BotoesPdf gerar={() => gerarContrato(pedidoDoContrato)} nome={nomeDoArquivo(doc)} chave={doc.cliente_assinou_em ?? 'sem'}
                texto={`Contrato de locação ${numeroDoDocumento(doc)} — Nova Opção`} />
              <Botao onClick={() => gerarContrato(pedidoDoContrato).then(imprimirPdf).catch(erro)}><Printer size={14} />Imprimir</Botao>
            </>
          ) : <span className="inline-flex items-center gap-1.5 text-[12.5px] text-slate-500"><Loader2 size={14} className="animate-spin" />Abrindo o contrato…</span>
        ) : (
          <>
            <BotoesPdf folha={folha} nome={nomeDoArquivo(doc)} chave={doc.cliente_assinou_em ?? 'sem'}
              texto={`${MODELOS[doc.tipo].titulo} ${numeroDoDocumento(doc)} — Nova Opção`} />
            <Botao onClick={() => imprimir(folha)}><Printer size={14} />Imprimir</Botao>
          </>
        )}
        {vivo && !doc.cliente_assinou_em && (
          <>
            <Botao onClick={() => setAssinando(true)}><FileSignature size={14} />Cliente assina na tela</Botao>
            <Botao onClick={async () => { try { await navigator.clipboard.writeText(link); toast('Link copiado.') } catch { window.prompt('Copie o link:', link) } }}><Copy size={14} />Copiar link</Botao>
            <a href={`https://wa.me/?text=${encodeURIComponent(textoDoWhatsApp(doc))}`} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700">
              <MessageCircle size={14} />Enviar no WhatsApp
            </a>
          </>
        )}
        {vivo && <Botao onClick={() => nav(`/documentos?alterar=${doc.id}`)}><PencilLine size={14} />Alterar documento</Botao>}
        {vivo && escritorio && doc.cliente_assinou_em && !ehContrato && (
          <Botao onClick={() => nav(`/documentos?corrigir=${doc.id}`)} title="Padronizar os dados (nome do cliente, equipamento esquecido) mantendo as assinaturas">
            <PencilLine size={14} />Corrigir sem nova assinatura
          </Botao>
        )}
        {vivo && doc.cliente_assinou_em && (
          <Botao variante="perigo" onClick={() => setRetirando(r => !r)}><Eraser size={14} />Retirar assinatura do cliente</Botao>
        )}
        {vivo && escritorio && doc.cliente_assinou_em && (doc.lancado_no_sisloc
          ? <Botao onClick={() => lancar(false)}><Undo2 size={14} />Desfazer “lançado no Sisloc”</Botao>
          : <Botao variante="sucesso" onClick={() => lancar(true)}><CheckCircle2 size={14} />Marcar lançado no Sisloc</Botao>)}
        <Botao onClick={() => nav('/documentos?novo=1', { state: { cards: [] } })}><Plus size={14} />Outro documento</Botao>
        {podeExcluir && !excluido && (
          <Botao variante="perigo" onClick={() => setExcluindo(x => !x)}><Trash2 size={14} />Excluir documento</Botao>
        )}
      </div>

      {excluido && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-[12.5px] text-red-900 ring-1 ring-red-200">
          <span className="flex-1">
            <b>Documento excluído</b> em {dataHora(doc.excluido_em!)}{doc.excluido_por ? ` por ${doc.excluido_por}` : ''}: {doc.excluido_motivo}.
            Fica guardado, mas não vale e não aceita assinatura — nem pelo link.
          </span>
          {podeExcluir && <Botao onClick={() => setExcluindo(x => !x)}><Undo2 size={14} />Desfazer a exclusão</Botao>}
        </div>
      )}
      {excluindo && (
        <section className="mt-3 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-red-200">
          <h2 className="text-[12px] font-bold uppercase tracking-wider text-red-700">{excluido ? 'Desfazer a exclusão' : 'Excluir o documento'}</h2>
          <p className="mt-1 text-[12.5px] text-slate-600">
            {excluido
              ? 'O documento volta para a lista e o link volta a valer (se ainda não venceu).'
              : <>Para documento <b>aberto por engano</b> — cliente errado, em duplicidade, tipo errado. Ele não se apaga: some das listas
                e do link e fica em <b>Excluídos</b>, com o motivo, o seu nome e a hora. Se o documento está certo e só um dado mudou, use <b>Alterar</b>.</>}
          </p>
          <Campo rotulo="Motivo *" className="mt-2">
            <Input value={motivoExclusao} onChange={e => setMotivoExclusao(e.target.value)} maxLength={300}
              placeholder={excluido ? 'Era o documento certo' : 'Aberto no cliente errado; duplicado do APP-000123…'} />
          </Campo>
          <div className="mt-2 flex justify-end gap-2">
            <Botao onClick={() => { setExcluindo(false); setMotivoExclusao('') }}>Cancelar</Botao>
            <Botao variante={excluido ? 'primario' : 'perigo'} disabled={motivoExclusao.trim().length < 3} onClick={excluir}>
              {excluido ? <><Undo2 size={14} />Desfazer a exclusão</> : <><Trash2 size={14} />Excluir o documento</>}
            </Botao>
          </div>
        </section>
      )}

      {!vivo && !excluido && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-100 px-3 py-2.5 text-[12.5px] text-slate-700 ring-1 ring-slate-200">
          <span className="flex-1">Este documento foi <b>alterado</b>: vale a revisão nova. Ele fica guardado como estava, mas não aceita mais assinatura.</span>
          <Botao variante="primario" onClick={() => nav(`/documentos?ver=${doc.substituido_por_id}`, { state: { voltar } })}>Abrir a revisão que vale</Botao>
        </div>
      )}
      {doc.substitui_id && (
        <p className="mt-3 text-[12px] text-slate-500">
          Esta é a revisão {doc.revisao}. <button onClick={() => nav(`/documentos?ver=${doc.substitui_id}`, { state: { voltar } })} className="font-semibold text-brand-700 hover:underline">Ver a versão anterior</button>
        </p>
      )}
      {!!doc.assinaturas_retiradas && (
        <p className="mt-2 text-[12px] text-slate-500">{doc.assinaturas_retiradas} assinatura(s) do cliente retirada(s) neste documento — ficam guardadas, com o motivo.</p>
      )}
      {retirando && (
        <section className="mt-3 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-red-200">
          <h2 className="text-[12px] font-bold uppercase tracking-wider text-red-700">Retirar a assinatura do cliente</h2>
          <p className="mt-1 text-[12.5px] text-slate-600">
            A assinatura de {doc.cliente_nome} deixa de valer e o documento volta a esperar o cliente — na tela ou pelo mesmo link.
            Ela não se apaga: fica guardada com o motivo. Se o que mudou foi o texto do documento, use <b>Alterar documento</b>.
          </p>
          <Campo rotulo="Motivo *" className="mt-2">
            <Input value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} placeholder="Assinou a pessoa errada, assinatura ilegível…" />
          </Campo>
          <div className="mt-2 flex justify-end gap-2">
            <Botao onClick={() => { setRetirando(false); setMotivo('') }}>Cancelar</Botao>
            <Botao variante="perigo" disabled={!motivo.trim()} onClick={retirar}><Eraser size={14} />Retirar a assinatura</Botao>
          </div>
        </section>
      )}

      {vivo && !doc.cliente_assinou_em && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 ring-1 ring-amber-200">
          Falta a assinatura do cliente. Mande o link (<span className="break-all font-mono">{link}</span>) ou colha na tela. Esta página
          confere sozinha e mostra quando ele assinar.
        </p>
      )}

      {assinando && (
        <AssinarNaTela onCancelar={() => setAssinando(false)} onAssinar={async a => {
          try { await assinarNaTela(doc.id, a, usuario!.id); toast('Assinatura do cliente registrada.'); setAssinando(false); carregar(); onMudou() } catch (e) { erro(e) }
        }} />
      )}

      <div className="mt-4">
        {ehContrato ? pedidoDoContrato ? <FolhaContrato {...pedidoDoContrato} /> : null : <FolhaNaTela>{folha}</FolhaNaTela>}
      </div>
    </div>
  )
}

function AssinarNaTela({ onCancelar, onAssinar }: { onCancelar(): void; onAssinar(a: AssinaturaPessoa): Promise<void> }) {
  const [p, setP] = useState({ nome: '', cargo: '', documento: '' })
  const [ass, setAss] = useState<{ png: string | null; em: string | null }>({ png: null, em: null })
  const [enviando, setEnviando] = useState(false)
  return (
    <section className="mt-3 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-brand-200">
      <h2 className="mb-2.5 text-[12px] font-bold uppercase tracking-wider text-slate-500">Assinatura do cliente</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo rotulo="Nome de quem assina *"><Input value={p.nome} onChange={e => setP(x => ({ ...x, nome: e.target.value }))} /></Campo>
        <Campo rotulo="Cargo"><Input value={p.cargo} onChange={e => setP(x => ({ ...x, cargo: e.target.value }))} /></Campo>
        <Campo rotulo="Documento"><Input value={p.documento} onChange={e => setP(x => ({ ...x, documento: e.target.value }))} placeholder="RG ou CPF" /></Campo>
      </div>
      <div className="mt-3"><AssinaturaPad onChange={(png, em) => setAss({ png, em })} /></div>
      <div className="mt-2 flex justify-end gap-2">
        <Botao onClick={onCancelar}>Cancelar</Botao>
        <Botao variante="sucesso" disabled={!p.nome.trim() || !ass.png || enviando}
          onClick={async () => { setEnviando(true); await onAssinar({ ...p, assinatura: ass.png!, em: ass.em! }); setEnviando(false) }}>
          <CheckCircle2 size={14} />Registrar assinatura
        </Botao>
      </div>
    </section>
  )
}

/** As linhas de equipamento do formulário: quantidade, unidade, código, equipamento e patrimônio. */
function ListaEquipamentos({ linhas, onChange, comValor }: { linhas: LinhaEquipamento[]; onChange(l: LinhaEquipamento[]): void; comValor?: boolean }) {
  const mudar = (i: number, k: keyof LinhaEquipamento, v: string) => onChange(linhas.map((e, j) => (j === i ? { ...e, [k]: v } : e)))
  return (
    <div className="space-y-2">
      {linhas.map((e, i) => (
        <div key={i} className={cx('grid grid-cols-[4rem_4rem_1fr_auto] gap-2 rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200',
          comValor ? 'sm:grid-cols-[4rem_4rem_6rem_1fr_9rem_7rem_auto]' : 'sm:grid-cols-[4rem_4rem_6rem_1fr_9rem_auto]')}>
          <Input value={e.qtde} onChange={x => mudar(i, 'qtde', x.target.value)} inputMode="decimal" aria-label="Quantidade" />
          <Input value={e.un} onChange={x => mudar(i, 'un', x.target.value)} aria-label="Unidade" />
          <Input value={e.codigo} onChange={x => mudar(i, 'codigo', x.target.value)} placeholder="Código" className="hidden sm:block" />
          <Input value={e.descricao} onChange={x => mudar(i, 'descricao', x.target.value)} placeholder="Equipamento" />
          <Input value={e.patrimonio} onChange={x => mudar(i, 'patrimonio', x.target.value.toUpperCase())} placeholder="Patrimônio" className={cx(comValor ? 'col-span-2' : 'col-span-3', 'sm:col-span-1')} />
          {comValor && (
            <Input value={e.valor ?? ''} onChange={x => mudar(i, 'valor', x.target.value)} placeholder="R$ unit." inputMode="decimal" aria-label="Valor da unidade" />
          )}
          <button type="button" onClick={() => onChange(linhas.filter((_, j) => j !== i))}
            className="flex items-center justify-center rounded-lg px-2 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Tirar"><Trash2 size={15} /></button>
        </div>
      ))}
      <Botao type="button" onClick={() => onChange([...linhas, linhaVazia()])}><Plus size={14} />Mais um equipamento</Botao>
    </div>
  )
}

// ---------------------------------------------------------------- chamados (0031)
/**
 * Os chamados abertos: em branco até o PCM programar. A situação não é coluna:
 * sai das demandas que o chamado abriu — sem técnico, programada para alguém,
 * feita no roteiro (falta o documento) ou cancelada.
 */
function Chamados({ chamados, onAtualizar }: { chamados: Rascunho[]; onAtualizar(): void }) {
  const nav = useNavigate()
  const { demandas, tecnicoPorId } = useData()
  const { toast, erro } = useToast()
  const porId = useMemo(() => new Map(demandas.map(d => [d.id, d])), [demandas])

  const situacao = (r: Rascunho): { texto: string; tom: string } => {
    const ds = [...new Set([...(r.demanda_ids ?? []), r.demanda_id].filter(Boolean) as string[])].map(id => porId.get(id)).filter(Boolean) as Demanda[]
    if (!ds.length) return { texto: 'Fora da Fila (concluída, arquivada ou excluída)', tom: 'bg-slate-100 text-slate-600 ring-slate-200' }
    if (ds.every(d => d.status === 'CANCELADO')) return { texto: 'Cancelado no Roteiros', tom: 'bg-slate-100 text-slate-600 ring-slate-200' }
    if (ds.every(d => d.status === 'FINALIZADO')) return { texto: 'Feito no roteiro — falta o documento', tom: 'bg-amber-50 text-amber-800 ring-amber-200' }
    const prog = ds.find(d => d.tecnico_id && d.data_planejada)
    if (prog) return { texto: `Programado: ${tecnicoPorId(prog.tecnico_id)?.nome ?? 'técnico'} · ${fmtData(prog.data_planejada!)}`, tom: 'bg-emerald-50 text-emerald-800 ring-emerald-200' }
    return { texto: 'Aguardando programação', tom: 'bg-blue-50 text-blue-800 ring-blue-200' }
  }

  const excluir = async (r: Rascunho) => {
    if (!window.confirm('Excluir o documento deste chamado? A demanda continua na Fila — se o chamado não vale mais, cancele lá também.')) return
    try { await apagarRascunho(r.id); toast('Documento do chamado excluído.'); onAtualizar() } catch (e) { erro(e) }
  }

  const atalhos = (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <span className="text-[12.5px] font-semibold text-slate-500">Abrir chamado de</span>
      {CATEGORIAS_CHAMADO.map(c => (
        <Botao key={c.categoria} onClick={() => nav(`/documentos?chamado=novo&tipo=${c.categoria}`)}><Plus size={14} />{c.rotulo}</Botao>
      ))}
    </div>
  )
  if (!chamados.length) {
    return (
      <>
        {atalhos}
        <div className="mt-4">
          <Vazio titulo="Nenhum chamado aberto" texto="Escolha acima: Manutenção, Devolução, Troca ou Contrato. O chamado vai para a Fila do Roteiros, sem técnico, com o documento já preenchido para quem for programado." />
        </div>
      </>
    )
  }
  return (
    <>
    {atalhos}
    <ul className="mt-4 space-y-2">
      {chamados.map(r => {
        const sit = situacao(r)
        return (
          <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-slate-200">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">{rotuloDoChamado(r.tipo)}</span>
                <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-bold ring-1', sit.tom)}>{sit.texto}</span>
                <span className="ml-auto text-[11.5px] text-slate-400">aberto {dataHora(r.criado_em)}</span>
              </div>
              <div className="mt-1 truncate text-[14px] font-semibold text-slate-800">{r.dados.cliente || '—'}</div>
              <div className="mt-0.5 truncate text-[12px] text-slate-500">
                {r.dados.local && <>{r.dados.local} · </>}
                {r.dados.equipamentos.map(e => [e.descricao, e.patrimonio].filter(Boolean).join(' ')).filter(Boolean).join(' · ')}
              </div>
            </div>
            <Botao onClick={() => nav(`/documentos?rascunho=${r.id}`)}><PencilLine size={14} />Abrir o documento</Botao>
            <Botao variante="perigo" onClick={() => excluir(r)}><Trash2 size={14} />Excluir</Botao>
          </li>
        )
      })}
    </ul>
    </>
  )
}

// ---------------------------------------------------------------- o papel em branco
/**
 * O documento impresso em branco, para preencher à mão: quando o Sisloc está
 * fora e o celular também não ajuda (sem bateria, sem sinal). Escolhe-se o
 * tipo, imprime-se ou sai em PDF. Não grava nada — o papel preenchido se lança
 * no Sisloc quando ele voltar.
 */
function EmBranco({ tipoInicial }: { tipoInicial: TipoDocumento }) {
  const nav = useNavigate()
  const { imprimir } = usePrint()
  const [tipo, setTipo] = useState<TipoDocumento>(tipoInicial)
  const ninguem = { nome: null, cargo: null, documento: null, assinatura: null, em: null }
  const folha = <FolhaDocumento mao tipo={tipo} numero={null} dados={{ ...dadosVazios(), cidade: '' }} emitidoEm={null} nosso={ninguem} cliente={ninguem} />
  const nome = `Em branco ${MODELOS[tipo].rotulo}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '') + '.pdf'
  return (
    <div className="mx-auto max-w-5xl px-3 pb-16 pt-3 sm:px-4">
      <button onClick={() => nav('/documentos')} className="toque inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-500 hover:text-slate-800"><ArrowLeft size={15} />Documentos</button>
      <h1 className="mt-1 text-xl font-bold text-slate-900">Imprimir em branco</h1>
      <p className="mt-0.5 max-w-2xl text-[13px] text-slate-500">
        O papel para preencher à mão e assinar à caneta. Não grava nada no aplicativo: o preenchido se lança no Sisloc quando ele voltar.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {TIPOS_EM_BRANCO.map(t => (
          <button key={t} type="button" onClick={() => setTipo(t)}
            className={cx('toque rounded-xl px-3 py-2 text-left text-[13px] font-bold ring-1 transition',
              tipo === t ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50')}>
            {MODELOS[t].rotulo}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 print:hidden">
        <Botao variante="primario" onClick={() => imprimir(folha)}><Printer size={14} />Imprimir</Botao>
        <BotoesPdf folha={folha} nome={nome} chave={tipo} texto={`${MODELOS[tipo].titulo} — em branco`} />
      </div>
      <section className="mt-4">
        <FolhaNaTela>{folha}</FolhaNaTela>
      </section>
    </div>
  )
}
