// O contrato na tela: o PDF do CRM com as assinaturas já nos lugares e a
// página do registro no fim — a mesma coisa que sai no PDF e na impressão.
// Nada de iframe: o PDF dentro de iframe não abre no celular. As páginas
// viram imagem.
import { Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Assinador } from '../lib/contrato-pdf'
import { gerarContrato, paginasEmImagem, type PedidoDeContrato } from '../lib/contrato-navegador'

export function FolhaContrato(p: PedidoDeContrato) {
  const ref = useRef<HTMLDivElement>(null)
  const [paginas, setPaginas] = useState<string[] | null>(null)
  const [falha, setFalha] = useState<string | null>(null)
  // A chave do que muda o papel: o PDF, as assinaturas e os nomes.
  const chave = JSON.stringify([p.base64.length, p.base64.slice(-32), p.sha256, p.numeroApp, p.emitidoEm, p.marcarLugares,
    resumo(p.nosso), resumo(p.cliente)])
  useEffect(() => {
    let vivo = true
    const t = setTimeout(async () => {
      try {
        const largura = Math.min(820, (ref.current?.clientWidth ?? 800) - 8)
        const pdf = await gerarContrato(p)
        const imgs = await paginasEmImagem(pdf, largura)
        if (vivo) { setPaginas(imgs); setFalha(null) }
      } catch (e) { if (vivo) setFalha(e instanceof Error ? e.message : String(e)) }
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave])
  return (
    <div ref={ref} className="rounded-xl bg-slate-200/60 p-1 sm:p-4">
      {falha ? (
        <p className="rounded-lg bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">Não deu para abrir o PDF: {falha}</p>
      ) : !paginas ? (
        <p className="flex items-center justify-center gap-2 py-16 text-[13px] text-slate-500"><Loader2 size={16} className="animate-spin" />Montando o contrato…</p>
      ) : (
        <div className="space-y-3">
          {paginas.map((src, i) => (
            <img key={i} src={src} alt={`Página ${i + 1} do contrato`} className="mx-auto block w-full max-w-[820px] bg-[#ffffff] shadow-md" />
          ))}
        </div>
      )}
    </div>
  )
}

const resumo = (a: Assinador) => [a.nome, a.cargo, a.documento, a.em, a.via, a.assinatura ? `${a.assinatura.length}:${a.assinatura.slice(-24)}` : null]
