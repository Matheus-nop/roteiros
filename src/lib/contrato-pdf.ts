// O contrato de locação em PDF (migração 0032): o PDF que o CRM gera, com as
// assinaturas postas NOS LUGARES DELE — a linha da locadora e a da locatária,
// o nome e o CPF de quem assina pela locatária e as rubricas do rodapé de
// cada página. E, no fim, uma página do aplicativo com o registro das
// assinaturas: é ela que diz que o papel foi assinado aqui, quando e por quem.
//
// Os lugares não são coordenada gravada: saem do TEXTO do PDF, a cada vez.
// O contrato do CRM é um modelo só, mas o número de linhas do Anexo I muda a
// altura de tudo — e um PDF de outro modelo, onde não se acha nada, ainda se
// assina: as assinaturas vão só na página do registro.
//
// Este arquivo não importa nada de navegador: o leitor de PDF (`pdfjs`) entra
// por parâmetro, e assim a conta roda no Node, contra o contrato de exemplo.
import type { PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib'

export interface ItemTexto { pagina: number; x: number; y: number; w: number; h: number; str: string }
/** Um retângulo no PDF, em pontos, com o y de baixo para cima (o do próprio PDF). */
export interface Caixa { pagina: number; x: number; y: number; w: number; h: number }

export interface Ancoras {
  /** Onde vai a nossa assinatura: em cima da linha LOCADORA do fim. */
  locadora: Caixa | null
  /** Onde vai a do cliente: em cima da linha LOCATÁRIA do fim. */
  locataria: Caixa | null
  /** O "Nome: ____" e o "CPF: ____" de quem assina pela locatária. */
  locatariaNome: Caixa | null
  locatariaCpf: Caixa | null
  /** "Rubricas: Locadora ____ Locatária ____", no rodapé de cada página. */
  rubricas: { pagina: number; locadora: Caixa; locataria: Caixa }[]
  /** Lido do papel, para preencher o formulário. */
  numero: string | null
  empresaLocataria: string | null
}

export interface Assinador {
  nome: string | null
  cargo: string | null
  documento: string | null
  /** PNG em data URL. */
  assinatura: string | null
  em: string | null
  /** Como o cliente assinou: na tela, pelo link, ou cópia de uma correção. */
  via?: string | null
}

// ---------------------------------------------------------------- ler o texto
/** O leitor que se precisa do `pdfjs-dist` — no navegador e no Node é o mesmo. */
export interface LeitorPdf {
  getDocument(src: { data: Uint8Array }): { promise: Promise<{
    numPages: number
    getPage(n: number): Promise<{
      getViewport(o: { scale: number }): { width: number; height: number }
      getTextContent(): Promise<{ items: unknown[] }>
    }>
    destroy(): Promise<void>
  }> }
}

export async function extrairTexto(pdfjs: LeitorPdf, bytes: Uint8Array): Promise<{ itens: ItemTexto[]; paginas: { largura: number; altura: number }[] }> {
  // O pdfjs fica com o buffer (manda para o worker): uma cópia, para o original seguir valendo.
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise
  const itens: ItemTexto[] = []
  const paginas: { largura: number; altura: number }[] = []
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const p = await doc.getPage(n)
      const vp = p.getViewport({ scale: 1 })
      paginas.push({ largura: vp.width, altura: vp.height })
      const t = await p.getTextContent()
      for (const raw of t.items) {
        const it = raw as { str?: string; transform?: number[]; width?: number; height?: number }
        if (typeof it.str !== 'string' || !it.transform) continue
        // O hífen deste PDF vem como um caractere invisível (o "001570-01/26": um caractere de uso privado da fonte).
        const str = it.str.replace(/[\u00ad\u2010-\u2012\ue000-\uf8ff]/g, '-')
        if (!str.trim()) continue
        itens.push({ pagina: n, x: it.transform[4], y: it.transform[5], w: it.width ?? 0, h: it.height ?? Math.abs(it.transform[3]), str })
      }
    }
  } finally {
    await doc.destroy()
  }
  return { itens, paginas }
}

// ---------------------------------------------------------------- achar os lugares
interface LinhaTexto { pagina: number; y: number; itens: ItemTexto[]; texto: string; chave: string }

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
/** "LO CA D O R A" e "Locadora" são a mesma chave: LOCADORA. */
const chaveDe = (s: string) => semAcento(s).toUpperCase().replace(/\s+/g, '')
const ehTraco = (s: string) => /^_{3,}$/.test(s.trim())

/** Junta os pedaços em linhas: o pdfjs devolve "Ma", "the", "us" separados. */
export function linhasDoTexto(itens: ItemTexto[]): LinhaTexto[] {
  const linhas: LinhaTexto[] = []
  const ordem = [...itens].sort((a, b) => a.pagina - b.pagina || b.y - a.y || a.x - b.x)
  for (const it of ordem) {
    const l = linhas.find(x => x.pagina === it.pagina && Math.abs(x.y - it.y) <= 2)
    if (l) l.itens.push(it)
    else linhas.push({ pagina: it.pagina, y: it.y, itens: [it], texto: '', chave: '' })
  }
  for (const l of linhas) {
    l.itens.sort((a, b) => a.x - b.x)
    let t = ''
    let fim: number | null = null
    for (const it of l.itens) {
      if (fim !== null && it.x - fim > 1.5) t += ' '
      t += it.str
      fim = it.x + it.w
    }
    l.texto = t
    l.chave = chaveDe(t)
  }
  return linhas
}

/** Os itens de uma linha que ficam numa faixa de x (a coluna de um rótulo). */
const naColuna = (l: LinhaTexto, x0: number, x1: number) => l.itens.filter(i => i.x >= x0 - 4 && i.x < x1)

export function acharAncoras(itens: ItemTexto[], paginas: { largura: number; altura: number }[]): Ancoras {
  const linhas = linhasDoTexto(itens)
  const meia = (p: number) => (paginas[p - 1]?.largura ?? 595) / 2

  // Os rótulos LOCADORA e LOCATÁRIA, lado a lado. Aparecem duas vezes no
  // contrato: nas partes contratantes (alto da página 1) e nas assinaturas
  // (fim). A assinatura é o ÚLTIMO par — e só existe se houver dois: com um
  // par só, ele é o das partes, e carimbar ali seria assinar no lugar errado.
  const rotulos = (k: string) => linhas.flatMap(l => splitRotulos(l, k))
  const pares: { dora: Caixa; taria: Caixa }[] = []
  for (const d of rotulos('LOCADORA')) {
    const t = rotulos('LOCATARIA').find(x => x.pagina === d.pagina && Math.abs(x.y - d.y) <= 3 && x.x > d.x)
    if (t) pares.push({ dora: d, taria: t })
  }
  pares.sort((a, b) => a.dora.pagina - b.dora.pagina || b.dora.y - a.dora.y)
  const assinatura = pares.length >= 2 ? pares[pares.length - 1] : null

  const caixaDaAssinatura = (r: Caixa): Caixa => {
    // A linha de assinar fica logo acima do rótulo; a imagem pousa nela.
    const largura = Math.min(250, meia(r.pagina) - 20)
    return { pagina: r.pagina, x: r.x, y: r.y + 8.5, w: largura, h: 28 }
  }

  // "Nome: ____ · CPF: ____" logo abaixo do rótulo da locatária.
  let locatariaNome: Caixa | null = null
  let locatariaCpf: Caixa | null = null
  if (assinatura) {
    const t = assinatura.taria
    const abaixo = linhas.filter(l => l.pagina === t.pagina && l.y < t.y && t.y - l.y <= 45)
      .sort((a, b) => b.y - a.y)
    for (const l of abaixo) {
      const col = naColuna(l, t.x, t.x + meia(t.pagina) - 10)
      if (!chaveDe(col.map(i => i.str).join('')).startsWith('NOME')) continue
      const tracos = col.filter(i => ehTraco(i.str))
      if (tracos[0]) locatariaNome = { pagina: l.pagina, x: tracos[0].x, y: l.y, w: tracos[0].w, h: 10 }
      if (tracos[1] && chaveDe(col.map(i => i.str).join('')).includes('CPF')) locatariaCpf = { pagina: l.pagina, x: tracos[1].x, y: l.y, w: tracos[1].w, h: 10 }
      break
    }
  }

  // As rubricas do rodapé: o primeiro traço é o da locadora, o segundo o da locatária.
  const rubricas: Ancoras['rubricas'] = []
  for (const l of linhas) {
    if (!l.chave.includes('RUBRICAS:')) continue
    const tracos = l.itens.filter(i => ehTraco(i.str))
    if (tracos.length < 2) continue
    const [a, b] = tracos
    rubricas.push({
      pagina: l.pagina,
      locadora: { pagina: l.pagina, x: a.x, y: l.y, w: a.w, h: 12 },
      locataria: { pagina: l.pagina, x: b.x, y: l.y, w: b.w, h: 12 },
    })
  }

  // O número do contrato e o nome da locatária, para o formulário.
  let numero: string | null = null
  for (const l of linhas) {
    const m = semAcento(l.texto).match(/contrato\s+de\s+loca\S*o\s+n\s*[ºo°]\s*([0-9][0-9./-]*[0-9])/i)
      ?? semAcento(l.texto).match(/contrato\s*n\s*[ºo°]\s*([0-9][0-9./-]*[0-9])/i)
    if (m) { numero = m[1]; break }
  }
  let empresaLocataria: string | null = null
  const partes = pares[0]?.taria
  if (partes) {
    const prox = linhas.filter(l => l.pagina === partes.pagina && l.y < partes.y && partes.y - l.y <= 25).sort((a, b) => b.y - a.y)[0]
    if (prox) {
      const col = naColuna(prox, partes.x, partes.x + meia(partes.pagina))
      const nome = juntar(col).trim()
      if (nome) empresaLocataria = nome
    }
  }

  return {
    locadora: assinatura ? caixaDaAssinatura(assinatura.dora) : null,
    locataria: assinatura ? caixaDaAssinatura(assinatura.taria) : null,
    locatariaNome, locatariaCpf, rubricas, numero, empresaLocataria,
  }
}

/** Os rótulos de uma linha com esta chave — um por coluna (as duas metades da página). */
function splitRotulos(l: LinhaTexto, k: string): Caixa[] {
  // A linha "LOCADORA ... LOCATÁRIA" vem inteira: separa pelos vãos grandes.
  const grupos: ItemTexto[][] = []
  for (const it of l.itens) {
    const g = grupos[grupos.length - 1]
    const ult = g?.[g.length - 1]
    if (g && ult && it.x - (ult.x + ult.w) < 12) g.push(it)
    else grupos.push([it])
  }
  return grupos
    .filter(g => chaveDe(g.map(i => i.str).join('')) === k)
    .map(g => ({ pagina: l.pagina, x: g[0].x, y: l.y, w: g[g.length - 1].x + g[g.length - 1].w - g[0].x, h: 8 }))
}

function juntar(itens: ItemTexto[]): string {
  let t = ''
  let fim: number | null = null
  for (const it of itens) {
    if (fim !== null && it.x - fim > 1.5) t += ' '
    t += it.str
    fim = it.x + it.w
  }
  return t
}

// ---------------------------------------------------------------- carimbar
/** A fonte padrão do PDF (WinAnsi) não escreve tudo: o que ela não tem, sai. */
const paraWinAnsi = (s: string) => s.replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, '')

function dataHoraBr(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }).replace(',', '')
}

function bytesDaImagem(dataUrl: string): Uint8Array {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return base64ParaBytes(b64)
}

export function base64ParaBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export function bytesParaBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Põe a imagem DENTRO da caixa, sem deformar, apoiada no pé dela. */
function desenharNaCaixa(pg: PDFPage, img: PDFImage, c: Caixa, alinhar: 'esquerda' | 'centro') {
  const escala = Math.min(c.w / img.width, c.h / img.height)
  const w = img.width * escala
  const h = img.height * escala
  const x = alinhar === 'centro' ? c.x + (c.w - w) / 2 : c.x + 6
  pg.drawImage(img, { x, y: c.y, width: w, height: h })
}

function quebrar(texto: string, fonte: PDFFont, tamanho: number, largura: number): string[] {
  const linhas: string[] = []
  for (const par of paraWinAnsi(texto).split('\n')) {
    let atual = ''
    for (const palavra of par.split(/\s+/)) {
      const tenta = atual ? `${atual} ${palavra}` : palavra
      if (fonte.widthOfTextAtSize(tenta, tamanho) > largura && atual) { linhas.push(atual); atual = palavra }
      else atual = tenta
    }
    linhas.push(atual)
  }
  return linhas
}

export interface MontarContrato {
  pdf: Uint8Array
  ancoras: Ancoras
  nosso: Assinador
  cliente: Assinador
  /** "APP-000123" — o número do documento no aplicativo. */
  numeroApp: string
  emitidoEm: string | null
  /** O SHA-256 do PDF como veio do CRM: prova de que o texto é o mesmo. */
  hash: string | null
  /** Pré-visualização: marca, em azul-claro, onde cada assinatura vai cair. */
  marcarLugares?: boolean
  /** Assinaturas já recortadas (sem a margem vazia do quadro de assinar). */
  imagens?: { nosso?: string | null; cliente?: string | null }
}

export async function montarContrato(o: MontarContrato): Promise<Uint8Array> {
  // O pdf-lib só baixa quando um contrato é montado.
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.load(o.pdf, { ignoreEncryption: true })
  const fonte = await doc.embedFont(StandardFonts.Helvetica)
  const negrito = await doc.embedFont(StandardFonts.HelveticaBold)
  const paginas = doc.getPages()
  const pg = (n: number) => paginas[n - 1]
  const a = o.ancoras

  const pngNosso = o.imagens?.nosso ?? o.nosso.assinatura
  const pngCliente = o.imagens?.cliente ?? o.cliente.assinatura
  const imgNosso = pngNosso ? await doc.embedPng(bytesDaImagem(pngNosso)) : null
  const imgCliente = pngCliente ? await doc.embedPng(bytesDaImagem(pngCliente)) : null

  const azul = rgb(0.11, 0.34, 0.86)
  const marca = (c: Caixa, texto: string) => {
    if (!o.marcarLugares || !pg(c.pagina)) return
    pg(c.pagina).drawRectangle({ x: c.x, y: c.y, width: c.w, height: c.h, color: rgb(0.86, 0.91, 1), opacity: 0.55, borderColor: azul, borderWidth: 0.6, borderOpacity: 0.8 })
    const t = paraWinAnsi(texto)
    const tam = Math.min(7, c.h * 0.6)
    pg(c.pagina).drawText(t, { x: c.x + 3, y: c.y + (c.h - tam) / 2 + 1, size: tam, font: fonte, color: azul })
  }

  if (a.locadora && pg(a.locadora.pagina)) {
    if (imgNosso) desenharNaCaixa(pg(a.locadora.pagina), imgNosso, a.locadora, 'esquerda')
    else marca(a.locadora, 'Assinatura da locadora')
  }
  if (a.locataria && pg(a.locataria.pagina)) {
    if (imgCliente) desenharNaCaixa(pg(a.locataria.pagina), imgCliente, a.locataria, 'esquerda')
    else marca(a.locataria, 'Assinatura da locatária')
  }
  const escreverNoTraco = (c: Caixa | null, v: string | null, rotulo: string) => {
    if (!c || !pg(c.pagina)) return
    if (!v) { marca({ ...c, y: c.y - 2, h: 9 }, rotulo); return }
    let tam = 7.5
    const t = paraWinAnsi(v.toUpperCase())
    // Cabe no traço: o nome comprido encolhe em vez de passar por cima do "CPF:".
    while (tam > 4 && negrito.widthOfTextAtSize(t, tam) > c.w + 2) tam -= 0.25
    pg(c.pagina).drawText(t, { x: c.x + 1, y: c.y + 2.2, size: tam, font: negrito, color: rgb(0.05, 0.1, 0.25) })
  }
  escreverNoTraco(a.locatariaNome, o.cliente.nome, 'nome')
  escreverNoTraco(a.locatariaCpf, o.cliente.documento, 'CPF')
  for (const r of a.rubricas) {
    const p = pg(r.pagina)
    if (!p) continue
    const caixa = (c: Caixa): Caixa => ({ pagina: c.pagina, x: c.x - 2, y: c.y - 1, w: c.w + 4, h: 13 })
    if (imgNosso) desenharNaCaixa(p, imgNosso, caixa(r.locadora), 'centro'); else marca(caixa(r.locadora), 'rubrica')
    if (imgCliente) desenharNaCaixa(p, imgCliente, caixa(r.locataria), 'centro'); else marca(caixa(r.locataria), 'rubrica')
  }

  // ---- a página do registro: o que faz deste PDF um documento do aplicativo
  const [lg, al] = paginas[0] ? [paginas[0].getWidth(), paginas[0].getHeight()] : [595.28, 841.89]
  const reg = doc.addPage([lg, al])
  const m = 48
  let y = al - m
  const escrever = (t: string, o2: { tam?: number; f?: PDFFont; cor?: RGB; larg?: number; x?: number; esp?: number } = {}) => {
    const tam = o2.tam ?? 9.5
    for (const linha of quebrar(t, o2.f ?? fonte, tam, o2.larg ?? lg - 2 * m)) {
      reg.drawText(linha, { x: o2.x ?? m, y, size: tam, font: o2.f ?? fonte, color: o2.cor ?? rgb(0.1, 0.1, 0.12) })
      y -= tam * (o2.esp ?? 1.45)
    }
  }
  reg.drawRectangle({ x: m - 10, y: y - 30, width: lg - 2 * m + 20, height: 44, color: rgb(0.07, 0.21, 0.35) })
  y -= 6
  escrever('REGISTRO DAS ASSINATURAS ELETRÔNICAS', { tam: 13, f: negrito, cor: rgb(1, 1, 1) })
  escrever(`${a.numero ? `Contrato de locação nº ${a.numero}` : 'Contrato de locação'} · ${o.numeroApp}`, { tam: 9.5, cor: rgb(0.85, 0.9, 0.97) })
  y -= 22
  escrever('Documento assinado pelo aplicativo Roteiros — Grupo Nova Opção. As assinaturas abaixo foram colhidas no aplicativo e postas no contrato nos campos da locadora e da locatária e nas rubricas de cada página, sem nenhuma outra mudança no texto do contrato.', { tam: 9.5 })
  if (!a.locadora || !a.locataria) {
    y -= 4
    escrever('Os campos de assinatura não foram localizados neste PDF: as assinaturas valem por esta página, que é parte integrante do contrato.', { tam: 9.5, f: negrito, cor: rgb(0.6, 0.25, 0.05) })
  }
  y -= 14

  const bloco = (titulo: string, p: Assinador, img: PDFImage | null, via?: string | null) => {
    const topo = y
    reg.drawRectangle({ x: m, y: topo - 112, width: lg - 2 * m, height: 112, borderColor: rgb(0.7, 0.73, 0.78), borderWidth: 0.8 })
    y = topo - 16
    escrever(titulo, { tam: 8.5, f: negrito, x: m + 12, cor: rgb(0.35, 0.38, 0.45) })
    const caixa: Caixa = { pagina: 0, x: m + 12, y: topo - 98, w: 200, h: 62 }
    if (img) desenharNaCaixa(reg, img, caixa, 'esquerda')
    else reg.drawText('falta assinar', { x: m + 18, y: topo - 70, size: 9, font: fonte, color: rgb(0.6, 0.6, 0.65) })
    reg.drawLine({ start: { x: m + 12, y: topo - 100 }, end: { x: m + 222, y: topo - 100 }, thickness: 0.7, color: rgb(0, 0, 0) })
    y = topo - 36
    const x = m + 250
    const linha = (r: string, v: string | null) => escrever(`${r}: ${v || '—'}`, { x, larg: lg - m - x - 10, tam: 9.5 })
    linha('Nome', p.nome)
    linha('Cargo', p.cargo)
    linha('Documento', p.documento)
    linha('Assinado em', dataHoraBr(p.em))
    if (via !== undefined) linha('Como', via === 'link' ? 'pelo link, no aparelho do cliente' : via === 'tela' ? 'na tela do aparelho da Nova Opção' : via ? 'cópia da assinatura original (correção)' : '—')
    y = topo - 126
  }
  bloco('LOCADORA — NOVA OPÇÃO 2008 MÁQUINAS E SERVIÇOS LTDA', o.nosso, imgNosso)
  bloco(`LOCATÁRIA${a.empresaLocataria ? ` — ${a.empresaLocataria}` : ''}`, o.cliente, imgCliente, o.cliente.via ?? null)

  y -= 6
  escrever(`Emitido no aplicativo em ${dataHoraBr(o.emitidoEm)}.`, { tam: 8.5, cor: rgb(0.3, 0.32, 0.38) })
  if (o.hash) escrever(`Impressão digital do PDF original (SHA-256): ${o.hash}`, { tam: 7.5, cor: rgb(0.3, 0.32, 0.38) })
  escrever('Assinatura eletrônica nos termos da MP nº 2.200-2/2001, como prevê o próprio contrato.', { tam: 8.5, cor: rgb(0.3, 0.32, 0.38) })

  return doc.save()
}
