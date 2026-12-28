// A lista em que o técnico marca o que gastou, e o que ele já marcou. Conta
// pura, com teste: a busca é usada de pé, com o dedo, em cem peças parecidas.
import { normalizar } from './format'

export interface ItemDaLista {
  /** Peça do checklist (RH), material do almoxarifado, ou escrito à mão. */
  origem: 'checklist' | 'material' | 'escrito'
  id: string
  nome: string
  codigo: string | null
  unidade: string
}

export interface NoCarrinho {
  /** Nasce no celular e vai junto: reenviar com a internet ruim não duplica. */
  id: string
  item: ItemDaLista
  quantidade: number
}

/** Todas as palavras, em qualquer ordem, no nome ou no código. */
export function procurarItens(lista: ItemDaLista[], busca: string): ItemDaLista[] {
  const palavras = normalizar(busca).split(/\s+/).filter(Boolean)
  if (!palavras.length) return lista
  return lista.filter(i => {
    const alvo = normalizar(`${i.nome} ${i.codigo ?? ''}`)
    return palavras.every(p => alvo.includes(p))
  })
}

/** Marcar o mesmo item de novo soma, em vez de abrir outra linha. */
export function somarNoCarrinho(carrinho: NoCarrinho[], item: ItemDaLista, novoId: () => string): NoCarrinho[] {
  const igual = (c: NoCarrinho) => c.item.origem === item.origem && (item.origem === 'escrito'
    ? normalizar(c.item.nome) === normalizar(item.nome) : c.item.id === item.id)
  if (carrinho.some(igual)) return carrinho.map(c => (igual(c) ? { ...c, quantidade: c.quantidade + 1 } : c))
  return [...carrinho, { id: novoId(), item, quantidade: 1 }]
}

/** "1,5" vira 1.5; vazio, zero ou letra não vale. */
export function lerQuantidade(texto: string): number | null {
  const n = Number(texto.trim().replace(',', '.'))
  return Number.isFinite(n) && n > 0 && n <= 9999 ? Math.round(n * 100) / 100 : null
}
