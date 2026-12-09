// A folha do documento de campo, no desenho dos comprovantes do Sisloc: a
// moldura com a logomarca, a caixa do número no canto, o título, o quadro do
// cliente, a declaração, os equipamentos, as observações e as duas assinaturas.
// E, no pé, o aviso de que foi gerado pelo aplicativo — é o que separa este
// papel do que o Sisloc emitiria.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EMPRESA, MODELOS, PERIODOS, dataCurta, dataHora, dataPorExtenso, moeda, numeroDoc, totalDaLinha, totalDaLocacao, valorEmNumero, type DadosDocumento, type LinhaEquipamento, type PeriodoLocacao, type TipoDocumento } from '../lib/documentos'

export interface Assinante {
  nome: string | null
  cargo: string | null
  documento: string | null
  assinatura: string | null
  em: string | null
}

const B = 'border-[#555]'

/** O espaço de escrever à caneta, na folha impressa para preencher à mão. */
function Traco({ className = '' }: { className?: string }) {
  return <span className={`inline-block min-h-[5.5mm] flex-1 border-b border-dotted border-[#666] ${className}`} />
}

function Linha({ rotulo, children, larga, mao }: { rotulo: string; children: ReactNode; larga?: boolean; mao?: boolean }) {
  return (
    <div className={(larga ? 'col-span-2 ' : '') + (mao ? 'flex items-end gap-2' : 'flex gap-2')}>
      <span className="w-[27mm] shrink-0 font-bold">{rotulo}:</span>
      {mao && !children ? <Traco /> : <span className="min-w-0 flex-1 uppercase tracking-wide">{children || ''}</span>}
    </div>
  )
}

function Assinatura({ titulo, p, emissor, mao }: { titulo: string; p: Assinante; emissor?: boolean; mao?: boolean }) {
  const campo = (rotulo: string, v: string | null | undefined) => mao
    ? <div className="flex items-end gap-1 text-left">{rotulo}: {v ? <span>{v}</span> : <Traco />}</div>
    : <div>{rotulo}: {v || '—'}</div>
  return (
    <div className="flex flex-col items-center text-center text-[10.5px]">
      <span className="mb-1">{titulo}</span>
      <div className={`flex ${mao ? 'h-[13mm]' : 'h-[24mm]'} w-full items-end justify-center`}>
        {p.assinatura && !mao
          ? <img src={p.assinatura} alt={`Assinatura de ${p.nome ?? ''}`} className="max-h-[24mm] max-w-[70mm] object-contain" />
          : <span className="mb-2 text-[9.5px] italic text-[#94a3b8]">{emissor || mao ? '' : 'aguardando a assinatura'}</span>}
      </div>
      <div className="mt-1 w-[72mm] border-t border-[#000000]" />
      {mao ? (
        <div className="mt-1 grid w-[84mm] grid-cols-2 gap-x-2 gap-y-1 leading-[1.45]">
          {campo('Nome', p.nome)}
          {campo('Doc.', p.documento)}
          {campo('Cargo', p.cargo)}
          {campo('Data', null)}
        </div>
      ) : (
        <div className="mt-1 leading-[1.45]">
          {campo('Cargo', p.cargo)}
          {campo('Nome', p.nome)}
          {campo('Documento', p.documento)}
          {campo('Data da Ass.', p.em ? dataHora(p.em) : null)}
        </div>
      )}
    </div>
  )
}

export function FolhaDocumento({ tipo, numero, revisao, dados, nosso, cliente, emitidoEm, rascunho, correcao, mao }: {
  tipo: TipoDocumento
  numero: number | null
  /** A revisão (0026): alterar mantém o número e soma "rev. 1". */
  revisao?: number | null
  dados: DadosDocumento
  nosso: Assinante
  cliente: Assinante
  emitidoEm: string | null
  /** Pré-visualização antes de salvar: tarja no topo. */
  rascunho?: boolean
  /** Correção administrativa (0028): os dados mudaram, as assinaturas são as da original. */
  correcao?: { motivo: string; por: string | null; em: string | null; tipoAnterior?: TipoDocumento | null } | null
  /**
   * Para preencher à mão: o papel impresso em branco (ou com o que já se
   * sabe), para quando nem o aplicativo dá. O que falta vira linha de
   * escrever, a tabela ganha linhas vazias e as assinaturas são de caneta.
   */
  mao?: boolean
}) {
  const m = MODELOS[tipo]
  const quando = emitidoEm ?? new Date().toISOString()
  // Texto que, à mão, vira o espaço de escrever.
  const texto = (v: string | null | undefined, linhas = 1) => v
    ? <span className="whitespace-pre-wrap uppercase">{v}</span>
    : mao ? <span className="flex flex-col gap-1">{Array.from({ length: linhas }, (_, i) => <Traco key={i} className="w-full" />)}</span> : null

  return (
    <div className="folha-documento mx-auto w-[194mm] bg-[#ffffff] font-sans text-[11px] leading-snug text-[#000000] [color-scheme:light]" style={{ breakInside: 'avoid' }}>
      {rascunho && (
        <div className="mb-2 rounded bg-[#fef3c7] px-3 py-1.5 text-center text-[11px] font-bold text-[#78350f] print:hidden">
          PRÉ-VISUALIZAÇÃO — o documento ganha número e vale depois de salvo com as assinaturas
        </div>
      )}
      <div className={`border ${B}`}>
        {/* cabeçalho */}
        <div className={`flex border-b ${B}`}>
          <div className="flex w-[40mm] shrink-0 items-center justify-center p-2">
            <img src="/logo.png" alt="Grupo Nova Opção" className="max-h-[16mm] w-auto" />
          </div>
          <div className="flex-1 px-2 py-1.5 text-center">
            <div className="text-[12px] font-extrabold tracking-[0.12em]">{EMPRESA.razao}</div>
            <div className="text-[9px] leading-tight">{EMPRESA.endereco}</div>
            <div className="text-[9px] leading-tight">{EMPRESA.contato}</div>
            <div className="text-[9px] leading-tight text-[#1d4ed8] underline">{EMPRESA.site}</div>
            <div className="text-[9.5px] italic">{EMPRESA.social}</div>
          </div>
          <div className={`flex w-[38mm] shrink-0 flex-col border-l ${B} text-center`}>
            <div className={`flex-1 border-b ${B} px-1 py-1.5`}>
              <div className="text-[10px] font-extrabold tracking-[0.14em]">COMPROVANTE</div>
              <div className="text-[11px]">{mao && !numero ? <span className="text-[9px] italic">preenchido à mão</span> : numeroDoc(numero)}</div>
              {revisao ? <div className="text-[9.5px] font-bold">Revisão {revisao}</div> : null}
            </div>
            <div className="flex-1 px-1 py-1.5">
              <div className="text-[10px] font-extrabold tracking-[0.14em]">{m.rotuloReferencia}</div>
              <div className="text-[11px]">{dados.referencia || (mao ? <span className="mx-auto mt-1 block h-[5mm] w-[28mm] border-b border-dotted border-[#666]" /> : '—')}</div>
            </div>
          </div>
        </div>

        {/* título */}
        <div className={`border-b ${B} py-1 text-center text-[13px] font-extrabold tracking-[0.06em]`}>{m.titulo}</div>

        {/* quadro do cliente */}
        <div className={`grid grid-cols-2 gap-x-4 border-b ${B} px-2 py-1.5 ${mao ? 'gap-y-1' : 'gap-y-0.5'}`}>
          <Linha mao={mao} rotulo="Data Prevista">{dataCurta(dados.data_prevista)}</Linha>
          <Linha mao={mao} rotulo="Data Emissão">{emitidoEm || !mao ? dataHora(quando) : ''}</Linha>
          <Linha mao={mao} rotulo="Cliente" larga>{dados.cliente}</Linha>
          <Linha mao={mao} rotulo="Endereço" larga>{dados.endereco}</Linha>
          <Linha mao={mao} rotulo="CNPJ">{dados.cnpj}</Linha>
          <Linha mao={mao} rotulo="Fone">{dados.fone}</Linha>
          <Linha mao={mao} rotulo={m.rotuloLocal} larga>{dados.local}</Linha>
          {(dados.obra || mao) && <Linha mao={mao} rotulo="Obra" larga>{dados.obra}</Linha>}
          <Linha mao={mao} rotulo="Contato">{dados.contato}</Linha>
          <Linha mao={mao} rotulo="Fone Contato">{dados.fone_contato}</Linha>
          {m.troca && (dados.vendedor || mao) && <Linha mao={mao} rotulo="Vendedor" larga>{dados.vendedor}</Linha>}
        </div>

        {(dados.contrato || mao) && (
          <div className={`flex items-end gap-2 border-b ${B} px-2 py-1 text-[11.5px] font-extrabold tracking-[0.08em]`}>
            CONTRATO DE LOCAÇÃO: {dados.contrato || <Traco className="max-w-[60mm]" />}
          </div>
        )}

        {!m.troca && <div className={`border-b ${B} px-2 py-1.5`}>{m.declaracao}</div>}

        {m.troca ? (
          <>
            <div className={`border-b ${B} px-2 py-1 text-[11px] font-extrabold tracking-[0.04em]`}>EQUIPAMENTOS QUE ESTÃO SENDO SUBSTITUÍDOS:</div>
            <TabelaEquipamentos titulo="Que está VINDO — devolvido pelo cliente" linhas={dados.retirados ?? []} patrimonioAparte minimo={mao ? 2 : 0} />
            <TabelaEquipamentos titulo="Que está INDO — enviado ao cliente" linhas={dados.equipamentos} patrimonioAparte minimo={mao ? 2 : 0} />
            <div className={`border-b ${B} px-2 py-1.5 text-justify`}>{m.declaracao}</div>
          </>
        ) : (
          <TabelaEquipamentos linhas={dados.equipamentos} minimo={mao ? (m.manutencao ? 4 : 8) : 0}
            valores={m.valores ? { periodo: dados.periodo ?? 'MES', mao: !!mao } : undefined} />
        )}

        {/* manutenção ou observações */}
        <div className={`min-h-[18mm] border-b ${B} px-2 py-1.5`}>
          {m.manutencao ? (
            mao ? (
              <div className="space-y-1.5">
                <div><b>Relato do Cliente:</b> {texto(dados.relato, 2)}</div>
                <div><b>{m.rotuloProblema ?? 'Problema'}:</b> {texto(dados.problema, 2)}</div>
                <div><b>Observações Técnicas:</b> {texto(dados.observacoes, 1)}</div>
              </div>
            ) : (
              <div className="space-y-0.5">
                <div><b>Relato do Cliente:</b> {dados.relato}</div>
                <div><b>{m.rotuloProblema ?? 'Problema'}:</b> {dados.problema}</div>
                <div><b>Observações Técnicas:</b> {dados.observacoes}</div>
              </div>
            )
          ) : mao ? (
            <div className="space-y-1.5">
              <div><b>Observações:</b> {texto(dados.observacoes, m.troca ? 2 : 3)}</div>
              {m.troca && <div><b>Defeito reclamado:</b> {texto(dados.relato, 1)}</div>}
            </div>
          ) : (
            <>
              <div><b>Observações:</b> <span className="whitespace-pre-wrap uppercase">{dados.observacoes}</span></div>
              {m.troca && dados.relato && <div className="mt-0.5"><b>Defeito reclamado:</b> {dados.relato}</div>}
            </>
          )}
        </div>

        {m.manutencao && (
          <div className={`border-b ${B} px-2 py-1.5`}>
            <div>Tipo de Manutenção: {m.manutencao}</div>
            <div className={mao ? 'flex items-end gap-1 tracking-wide' : 'tracking-wide'}>
              {tipo === 'ENTRADA_MANUTENCAO' ? 'Recebido na Nova Opção por' : 'Responsável pela execução da Ordem de Manutenção'}: {mao && !nosso.nome ? <Traco /> : (nosso.nome ?? '').toUpperCase()}
            </div>
          </div>
        )}

        {mao && !emitidoEm ? (
          <div className="flex items-end gap-1 px-2 pt-2 tracking-wide">
            {dados.cidade ? <span className="uppercase">{dados.cidade}</span> : <Traco className="max-w-[55mm]" />}, <Traco className="max-w-[12mm]" /> de <Traco className="max-w-[40mm]" /> de <Traco className="max-w-[16mm]" />
          </div>
        ) : (
          <div className="px-2 pt-1.5 tracking-wide"><span className="uppercase">{dados.cidade || 'NOVA IGUAÇU'}</span>, {dataPorExtenso(quando)}</div>
        )}

        {/* assinaturas */}
        <div className="grid grid-cols-2 gap-6 px-4 pb-3 pt-2" style={{ breakInside: 'avoid' }}>
          <Assinatura titulo={m.nossoRotulo} p={nosso} emissor mao={mao} />
          <Assinatura titulo={m.clienteRotulo} p={cliente} mao={mao} />
        </div>

        {/* a correção administrativa: dito no papel, sempre */}
        {correcao && (
          <div className={`border-t ${B} bg-[#fff7ed] px-2 py-1.5 text-[9.5px] leading-snug text-[#7c2d12]`}>
            <b>Revisão {revisao} — correção administrativa</b> em {correcao.em ? dataHora(correcao.em) : '—'}
            {correcao.por ? ` por ${correcao.por}` : ''}: {correcao.motivo}.
            {correcao.tipoAnterior && correcao.tipoAnterior !== tipo
              ? <> <b>Tipo corrigido de “{MODELOS[correcao.tipoAnterior].rotulo}” para “{m.rotulo}”.</b></> : null}
            {' '}Os dados acima foram corrigidos depois das assinaturas;
            as assinaturas são as da versão original ({numeroDoc(numero)}), colhidas nas datas indicadas.
          </div>
        )}

        {/* o aviso do aplicativo */}
        {mao ? (
          <div className={`border-t ${B} bg-[#f3f4f6] px-2 py-1.5 text-center text-[9.5px] leading-snug`}>
            <b>Documento impresso pelo aplicativo Roteiros — Grupo Nova Opção</b>, para preencher à mão em contingência do Sisloc ·
            impresso em {dataHora(new Date().toISOString())}. Assinaturas à caneta. Lançar no Sisloc quando o sistema voltar.
          </div>
        ) : (
          <div className={`border-t ${B} bg-[#f3f4f6] px-2 py-1.5 text-center text-[9.5px] leading-snug`}>
            <b>Documento gerado pelo aplicativo Roteiros — Grupo Nova Opção</b>, em contingência do Sisloc ·{' '}
            {numeroDoc(numero, revisao)} · emitido em {dataHora(quando)} por {nosso.nome || '—'}.
            {' '}Assinaturas eletrônicas colhidas no aplicativo{cliente.assinatura ? '' : ' — falta a do cliente'}. Lançar no Sisloc quando o sistema voltar.
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * A folha na tela: no celular o A4 não cabe, e rolar de lado esconde metade
 * do documento. Aqui ela encolhe até caber na largura (o `zoom`, que o Safari
 * e o Chrome entendem), sem mexer no PDF nem na impressão.
 */
export function FolhaNaTela({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ajustar = () => setZoom(Math.min(1, (el.clientWidth - 8) / 740))
    ajustar()
    const ro = new ResizeObserver(ajustar)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div ref={ref} className="overflow-hidden rounded-xl bg-slate-200/60 p-1 sm:p-4">
      <div style={{ zoom }}>{children}</div>
    </div>
  )
}

/** Um quadro de equipamentos. Na troca, com título e o patrimônio em coluna própria. */
function TabelaEquipamentos({ linhas, titulo, patrimonioAparte, minimo = 0, valores }: {
  linhas: LinhaEquipamento[]; titulo?: string; patrimonioAparte?: boolean
  /** À mão: completa com linhas vazias até este tanto, para escrever. */
  minimo?: number
  /** Entrega de locação: o valor da unidade, o da linha e o total no período. */
  valores?: { periodo: PeriodoLocacao; mao: boolean }
}) {
  const preenchidas = linhas.filter(e => e.descricao.trim() || e.patrimonio.trim())
  const vazia: LinhaEquipamento = { qtde: '', un: '', codigo: '', descricao: '', patrimonio: '' }
  const eqs = minimo > preenchidas.length ? [...preenchidas, ...Array.from({ length: minimo - preenchidas.length }, () => vazia)] : preenchidas
  const alta = minimo > 0
  const total = valores ? totalDaLocacao(preenchidas) : null
  // Sem valor digitado em nenhuma linha, o papel digital não mostra as colunas;
  // à mão, mostra sempre — é para escrever.
  const comValor = !!valores && (valores.mao || total != null)
  const colunas = (patrimonioAparte ? 5 : 4) + (comValor ? 2 : 0)
  return (
    <table className={`w-full border-b ${B} text-[11px]`}>
      <thead>
        {titulo && (
          <tr><th colSpan={colunas} className="px-2 pt-1.5 text-left text-[10.5px] font-extrabold tracking-[0.04em]">{titulo}</th></tr>
        )}
        <tr className="text-left">
          <th className="w-[14mm] px-2 py-1 text-center">Qtde.</th>
          <th className="w-[12mm] px-1 py-1 text-center">Un.</th>
          <th className="w-[18mm] px-1 py-1 text-center">Código</th>
          <th className="px-2 py-1">Equipamentos</th>
          {patrimonioAparte && <th className="w-[32mm] px-2 py-1">Patrimônio</th>}
          {comValor && <th className="w-[24mm] px-2 py-1 text-right">Valor unit.</th>}
          {comValor && <th className="w-[26mm] px-2 py-1 text-right">Total</th>}
        </tr>
      </thead>
      <tbody>
        {(eqs.length ? eqs : [vazia]).map((e, i) => (
          <tr key={i} className={`border-t ${B} ${alta ? 'h-[7mm]' : ''}`}>
            <td className="px-2 py-1 text-center">{e.qtde}</td>
            <td className="px-1 py-1 text-center">{e.un}</td>
            <td className="px-1 py-1 text-center">{e.codigo}</td>
            <td className="px-2 py-1 uppercase tracking-wide">{patrimonioAparte ? e.descricao : [e.descricao, e.patrimonio].filter(Boolean).join('  ')}</td>
            {patrimonioAparte && <td className="px-2 py-1 font-semibold tracking-wide">{e.patrimonio}</td>}
            {comValor && <td className="px-2 py-1 text-right tabular-nums">{valorEmNumero(e.valor) != null ? moeda(valorEmNumero(e.valor)!) : ''}</td>}
            {comValor && <td className="px-2 py-1 text-right tabular-nums">{totalDaLinha(e) != null ? moeda(totalDaLinha(e)!) : ''}</td>}
          </tr>
        ))}
        {comValor && valores && (
          <tr className={`border-t ${B} font-extrabold`}>
            <td colSpan={colunas - 1} className="px-2 py-1 text-right tracking-[0.04em]">TOTAL DA LOCAÇÃO ({PERIODOS[valores.periodo].toUpperCase()})</td>
            <td className="px-2 py-1 text-right tabular-nums">{total != null ? moeda(total) : 'R$'}</td>
          </tr>
        )}
      </tbody>
    </table>
  )
}
