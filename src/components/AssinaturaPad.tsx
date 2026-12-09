// O quadro de assinatura: dedo no celular, caneta no tablet, mouse no computador.
//
// O quadro é sempre BRANCO com tinta escura, mesmo no tema escuro: é papel.
// Desenha em coordenadas de tela multiplicadas pela densidade do aparelho (o
// traço não sai serrilhado) e exporta um PNG de 600 px de largura com fundo
// transparente — dezenas de KB, que cabem na linha do banco (0023).
import { Eraser } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

const LARGURA_PNG = 600

export function AssinaturaPad({ onChange, altura = 170 }: { onChange(png: string | null, em: string | null): void; altura?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const desenhando = useRef(false)
  const ultimo = useRef<{ x: number; y: number } | null>(null)
  const [vazio, setVazio] = useState(true)

  // Ajusta o canvas ao tamanho na tela. Redimensionar apaga — então só no início
  // e quando a largura muda de verdade (virar o celular).
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const ajustar = () => {
      const r = c.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      const w = Math.round(r.width * dpr)
      if (c.width === w) return
      c.width = w
      c.height = Math.round(altura * dpr)
      const ctx = c.getContext('2d')!
      ctx.scale(dpr, dpr)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.lineWidth = 2.4
      ctx.strokeStyle = '#0f172a'
      setVazio(true)
      onChange(null, null)
    }
    ajustar()
    const ro = new ResizeObserver(ajustar)
    ro.observe(c)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [altura])

  const ponto = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const exportar = () => {
    const c = ref.current
    if (!c) return
    const fora = document.createElement('canvas')
    fora.width = LARGURA_PNG
    fora.height = Math.round((c.height / c.width) * LARGURA_PNG)
    fora.getContext('2d')!.drawImage(c, 0, 0, fora.width, fora.height)
    onChange(fora.toDataURL('image/png'), new Date().toISOString())
  }

  const limpar = () => {
    const c = ref.current
    if (!c) return
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    setVazio(true)
    onChange(null, null)
  }

  return (
    <div>
      <div className="relative rounded-xl bg-[#ffffff] ring-1 ring-[#cbd5e1] [color-scheme:light]">
        <canvas
          ref={ref}
          style={{ height: altura, touchAction: 'none' }}
          className="block w-full cursor-crosshair rounded-xl"
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId)
            desenhando.current = true
            const p = ponto(e)
            ultimo.current = p
            const ctx = e.currentTarget.getContext('2d')!
            ctx.beginPath()
            ctx.arc(p.x, p.y, 1.1, 0, Math.PI * 2)
            ctx.fillStyle = '#0f172a'
            ctx.fill()
          }}
          onPointerMove={e => {
            if (!desenhando.current || !ultimo.current) return
            const p = ponto(e)
            const ctx = e.currentTarget.getContext('2d')!
            ctx.beginPath()
            ctx.moveTo(ultimo.current.x, ultimo.current.y)
            ctx.lineTo(p.x, p.y)
            ctx.stroke()
            ultimo.current = p
          }}
          onPointerUp={() => {
            if (!desenhando.current) return
            desenhando.current = false
            ultimo.current = null
            setVazio(false)
            exportar()
          }}
          onPointerCancel={() => { desenhando.current = false; ultimo.current = null }}
        />
        {vazio && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] text-[#94a3b8]">
            Assine aqui com o dedo (ou o mouse)
          </span>
        )}
        <div className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-dashed border-[#cbd5e1]" />
      </div>
      <div className="mt-1.5 flex justify-end">
        <button type="button" onClick={limpar} className="toque inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold text-slate-500 hover:bg-slate-100">
          <Eraser size={13} />Limpar
        </button>
      </div>
    </div>
  )
}
