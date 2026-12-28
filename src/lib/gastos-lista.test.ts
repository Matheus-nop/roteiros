import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lerQuantidade, procurarItens, somarNoCarrinho, type ItemDaLista } from './gastos-lista'

const item = (p: Partial<ItemDaLista>): ItemDaLista => ({ origem: 'checklist', id: '1', nome: 'VELA DE IGNIÇÃO', codigo: null, unidade: 'un', ...p })
const lista = [item({}), item({ id: '2', nome: 'FILTRO DE AR MOTOR 13HP', codigo: '14000036' }), item({ id: '3', nome: 'FILTRO DE AR GERADOR' })]

test('a busca aceita sem acento, fora de ordem e pelo código', () => {
  assert.deepEqual(procurarItens(lista, 'ignicao').map(i => i.id), ['1'])
  assert.deepEqual(procurarItens(lista, '13hp filtro').map(i => i.id), ['2'])
  assert.deepEqual(procurarItens(lista, '140000').map(i => i.id), ['2'])
  assert.equal(procurarItens(lista, '  ').length, 3)
})

test('marcar de novo soma, e peça e material de mesmo id não se confundem', () => {
  let n = 0
  const id = () => String(++n)
  let c = somarNoCarrinho([], lista[0], id)
  c = somarNoCarrinho(c, lista[0], id)
  c = somarNoCarrinho(c, item({ origem: 'material' }), id)
  assert.deepEqual(c.map(x => [x.id, x.quantidade]), [['1', 2], ['2', 1]])
})

test('o escrito à mão se reconhece pelo nome', () => {
  const c = somarNoCarrinho(somarNoCarrinho([], item({ origem: 'escrito', id: '', nome: 'Parafuso' }), () => 'a'),
    item({ origem: 'escrito', id: '', nome: 'PARAFUSO' }), () => 'b')
  assert.deepEqual(c.map(x => x.quantidade), [2])
})

test('a quantidade aceita vírgula e recusa zero, letra e exagero', () => {
  assert.equal(lerQuantidade('1,5'), 1.5)
  assert.equal(lerQuantidade('0'), null)
  assert.equal(lerQuantidade(''), null)
  assert.equal(lerQuantidade('dois'), null)
  assert.equal(lerQuantidade('10000'), null)
})
