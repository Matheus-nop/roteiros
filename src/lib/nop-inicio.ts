// O início do roteiro: a hora em que o técnico tocou "Iniciar rota" (a demanda
// passou para EM_DESLOCAMENTO). Não é coluna: sai do `historico`, que guarda
// cada mudança de status com a hora e a demanda inteira (`snapshot`). O NOP
// conta o dia a partir dela — e, sem ela, da saída típica do técnico.
import { noRelogio } from './nop-andamento.ts'

export interface PassagemParaARua {
  alterado_em: string
  tecnico_id: string | null
  data_planejada: string | null
}

/** "tecnicoId|AAAA-MM-DD" → minutos do dia da primeira saída daquele roteiro. */
export type Inicios = Map<string, number>

export const chaveDoInicio = (tecnicoId: string, data: string) => `${tecnicoId}|${data}`

/** A primeira passagem para a rua de cada técnico em cada dia — no próprio dia. */
export function iniciosDosRoteiros(linhas: PassagemParaARua[]): Inicios {
  const out: Inicios = new Map()
  for (const l of linhas) {
    if (!l.tecnico_id || !l.data_planejada || !l.alterado_em) continue
    const r = noRelogio(l.alterado_em)
    // Iniciado em outro dia (rota aberta na véspera, ou fechada depois): não é saída.
    if (r.data !== l.data_planejada) continue
    const k = chaveDoInicio(l.tecnico_id, l.data_planejada)
    const atual = out.get(k)
    if (atual == null || r.min < atual) out.set(k, r.min)
  }
  return out
}
