// Os testes de `src/lib` rodam no Node puro (`--experimental-strip-types`),
// sem dependência nova. O código do app importa sem extensão ('./format'),
// como o Vite aceita; o Node não. Este gancho tenta o mesmo caminho com `.ts`
// quando o import relativo não tem extensão.
import { registerHooks } from 'node:module'

registerHooks({
  resolve(especificador, contexto, proximo) {
    if (/^\.{1,2}\//.test(especificador) && !/\.[cm]?[jt]sx?$/.test(especificador)) {
      try {
        return proximo(`${especificador}.ts`, contexto)
      } catch {
        /* cai no padrão */
      }
    }
    return proximo(especificador, contexto)
  },
})
