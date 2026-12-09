// A folha do documento de campo, no desenho dos comprovantes do Sisloc: a
// moldura com a logomarca, a caixa do número no canto, o título, o quadro do
// cliente, a declaração, os equipamentos, as observações e as duas assinaturas.
// E, no pé, o aviso de que foi gerado pelo aplicativo — é o que separa este
// papel do que o Sisloc emitiria.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EMPRESA, MODELOS, dataCurta, dataHora, dataPorExtenso, numeroDoc, type DadosDocumento, type LinhaEquipamento, type TipoDocumento } from '../lib/documentos'

export interface Assinante {
  nome: string | null
  cargo: string | null
  documento: string | null
  assinatura: string | null
  em: string | null
}

const B = 'border-[#555]'

function Linha({ rotulo, children, larga }: { rotulo: string; children: ReactNode; larga?: boolean }) {
  return (
    <div className={larga ? 'col-span-2 flex gap-2' : 'flex gap-2'}>
      <span className="w-[27mm] shrink-0 font-bold">{rotulo}:</span>
      <span className="min-w-0 flex-1 uppercase tracking-wide">{children || ''}</span>
    </div>
  )
}

function Assinatura({ titulo, p, emissor }: { titulo: string; p: Assinante; emissor?: boolean }) {
  return (
    <div className="flex flex-col items-center text-center text-[10.5px]">
      <span className="mb-1">{titulo}</span>
      <div className="flex h-[24mm] w-full items-end justify-center">
        {p.assinatura
          ? <img src={p.assinatura} alt={`Assinatura de ${p.nome ?? ''}`} className="max-h-[24mm] max-w-[70mm] object-contain" />
          : <span className="mb-2 text-[9.5px] italic text-[#94a3b8]">{emissor ? '' : 'aguardando a assinatura'}</span>}
      </div>
      <div className="mt-1 w-[72mm] border-t border-[#000000]" />
      <div className="mt-1 leading-[1.45]">
        <div>Cargo: {p.cargo || '—'}</div>
        <div>Nome: {p.nome || '—'}</div>
        <div>Documento: {p.documento || '—'}</div>
        <div>Data da Ass.: {p.em ? dataHora(p.em) : '—'}</div>
      </div>
    </div>
  )
}

export function FolhaDocumento({ tipo, numero, revisao, dados, nosso, cliente, emitidoEm, rascunho, correcao }: {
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
}) {
  const m = MODELOS[tipo]
  const quando = emitidoEm ?? new Date().toISOString()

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
              <div className="text-[11px]">{numeroDoc(numero)}</div>
              {revisao ? <div className="text-[9.5px] font-bold">Revisão {revisao}</div> : null}
            </div>
            <div className="flex-1 px-1 py-1.5">
              <div className="text-[10px] font-extrabold tracking-[0.14em]">{m.rotuloReferencia}</div>
              <div className="text-[11px]">{dados.referencia || '—'}</div>
            </div>
          </div>
        </div>

        {/* título */}
        <div className={`border-b ${B} py-1 text-center text-[13px] font-extrabold tracking-[0.06em]`}>{m.titulo}</div>

        {/* quadro do cliente */}
        <div className={`grid grid-cols-2 gap-x-4 gap-y-0.5 border-b ${B} px-2 py-1.5`}>
          <Linha rotulo="Data Prevista">{dataCurta(dados.data_prevista)}</Linha>
          <Linha rotulo="Data Emissão">{dataHora(quando)}</Linha>
          <Linha rotulo="Cliente" larga>{dados.cliente}</Linha>
          <Linha rotulo="Endereço" larga>{dados.endereco}</Linha>
          <Linha rotulo="CNPJ">{dados.cnpj}</Linha>
          <Linha rotulo="Fone">{dados.fone}</Linha>
          <Linha rotulo={m.rotuloLocal} larga>{dados.local}</Linha>
          {dados.obra && <Linha rotulo="Obra" larga>{dados.obra}</Linha>}
          <Linha rotulo="Contato">{dados.contato}</Linha>
          <Linha rotulo="Fone Contato">{dados.fone_contato}</Linha>
          {m.troca && dados.vendedor && <Linha rotulo="Vendedor" larga>{dados.vendedor}</Linha>}
        </div>

        {dados.contrato && (
          <div className={`border-b ${B} px-2 py-1 text-[11.5px] font-extrabold tracking-[0.08em]`}>CONTRATO DE LOCAÇÃO: {dados.contrato}</div>
        )}

        {!m.troca && <div className={`border-b ${B} px-2 py-1.5`}>{m.declaracao}</div>}

        {m.troca ? (
          <>
            <div className={`border-b ${B} px-2 py-1 text-[11px] font-extrabold tracking-[0.04em]`}>EQUIPAMENTOS QUE ESTÃO SENDO SUBSTITUÍDOS:</div>
            <TabelaEquipamentos titulo="Que está VINDO — devolvido pelo cliente" linhas={dados.retirados ?? []} patrimonioAparte />
            <TabelaEquipamentos titulo="Que está INDO — enviado ao cliente" linhas={dados.equipamentos} patrimonioAparte />
            <div className={`border-b ${B} px-2 py-1.5 text-justify`}>{m.declaracao}</div>
          </>
        ) : (
          <TabelaEquipamentos linhas={dados.equipamentos} />
        )}

        {/* manutenção ou observações */}
        <div className={`min-h-[18mm] border-b ${B} px-2 py-1.5`}>
          {m.manutencao ? (
            <div className="space-y-0.5">
              <div><b>Relato do Cliente:</b> {dados.relato}</div>
              <div><b>{m.rotuloProblema ?? 'Problema'}:</b> {dados.problema}</div>
              <div><b>Observações Técnicas:</b> {dados.observacoes}</div>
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
            <div className="tracking-wide">
              {tipo === 'ENTRADA_MANUTENCAO' ? 'Recebido na Nova Opção por' : 'Responsável pela execução da Ordem de Manutenção'}: {(nosso.nome ?? '').toUpperCase()}
            </div>
          </div>
        )}

        <div className="px-2 pt-1.5 tracking-wide"><span className="uppercase">{dados.cidade || 'NOVA IGUAÇU'}</span>, {dataPorExtenso(quando)}</div>

        {/* assinaturas */}
        <div className="grid grid-cols-2 gap-6 px-4 pb-3 pt-2" style={{ breakInside: 'avoid' }}>
          <Assinatura titulo={m.nossoRotulo} p={nosso} emissor />
          <Assinatura titulo={m.clienteRotulo} p={cliente} />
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
        <div className={`border-t ${B} bg-[#f3f4f6] px-2 py-1.5 text-center text-[9.5px] leading-snug`}>
          <b>Documento gerado pelo aplicativo Roteiros — Grupo Nova Opção</b>, em contingência do Sisloc ·{' '}
          {numeroDoc(numero, revisao)} · emitido em {dataHora(quando)} por {nosso.nome || '—'}.
          {' '}Assinaturas eletrônicas colhidas no aplicativo{cliente.assinatura ? '' : ' — falta a do cliente'}. Lançar no Sisloc quando o sistema voltar.
        </div>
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
function TabelaEquipamentos({ linhas, titulo, patrimonioAparte }: { linhas: LinhaEquipamento[]; titulo?: string; patrimonioAparte?: boolean }) {
  const eqs = linhas.filter(e => e.descricao.trim() || e.patrimonio.trim())
  const vazia: LinhaEquipamento = { qtde: '', un: '', codigo: '', descricao: '', patrimonio: '' }
  return (
    <table className={`w-full border-b ${B} text-[11px]`}>
      <thead>
        {titulo && (
          <tr><th colSpan={patrimonioAparte ? 5 : 4} className="px-2 pt-1.5 text-left text-[10.5px] font-extrabold tracking-[0.04em]">{titulo}</th></tr>
        )}
        <tr className="text-left">
          <th className="w-[14mm] px-2 py-1 text-center">Qtde.</th>
          <th className="w-[12mm] px-1 py-1 text-center">Un.</th>
          <th className="w-[18mm] px-1 py-1 text-center">Código</th>
          <th className="px-2 py-1">Equipamentos</th>
          {patrimonioAparte && <th className="w-[32mm] px-2 py-1">Patrimônio</th>}
        </tr>
      </thead>
      <tbody>
        {(eqs.length ? eqs : [vazia]).map((e, i) => (
          <tr key={i} className={`border-t ${B}`}>
            <td className="px-2 py-1 text-center">{e.qtde}</td>
            <td className="px-1 py-1 text-center">{e.un}</td>
            <td className="px-1 py-1 text-center">{e.codigo}</td>
            <td className="px-2 py-1 uppercase tracking-wide">{patrimonioAparte ? e.descricao : [e.descricao, e.patrimonio].filter(Boolean).join('  ')}</td>
            {patrimonioAparte && <td className="px-2 py-1 font-semibold tracking-wide">{e.patrimonio}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
