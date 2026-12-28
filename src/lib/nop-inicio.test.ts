import { test } from 'node:test'
import { strictEqual as e } from 'node:assert'
import { chaveDoInicio, iniciosDosRoteiros } from './nop-inicio.ts'
import { paraHora } from './nop.ts'

test('o início do roteiro: a primeira saída do técnico no próprio dia', () => {
  const i = iniciosDosRoteiros([
    { alterado_em: '2026-12-29T08:31:00-03:00', tecnico_id: 'igor', data_planejada: '2026-12-29' },
    { alterado_em: '2026-12-29T08:30:00-03:00', tecnico_id: 'igor', data_planejada: '2026-12-29' },
    { alterado_em: '2026-12-29T11:05:00Z', tecnico_id: 'victor', data_planejada: '2026-12-29' }, // 08:05 em SP
    // aberta na véspera: não é saída
    { alterado_em: '2026-12-28T18:00:00-03:00', tecnico_id: 'rafael', data_planejada: '2026-12-29' },
    { alterado_em: '2026-12-29T08:00:00-03:00', tecnico_id: null, data_planejada: '2026-12-29' },
  ])
  e(i.size, 2)
  e(paraHora(i.get(chaveDoInicio('igor', '2026-12-29'))!), '08:30')
  e(paraHora(i.get(chaveDoInicio('victor', '2026-12-29'))!), '08:05')
  e(i.has(chaveDoInicio('rafael', '2026-12-29')), false)
})
