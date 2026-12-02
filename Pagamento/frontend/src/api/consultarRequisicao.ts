import { lerJson, traduzirResposta } from './enviarPagamento'
import type { ResultadoEnvio } from './tipos'

/**
 * O que a consulta descobriu:
 *   - um ResultadoEnvio: a chave existe (CONCLUIDO/FALHOU → a resposta guardada; PROCESSANDO → em_processamento)
 *   - 'nao_encontrada': a chave nunca chegou ou foi liberada por um erro temporário (reenviar é seguro)
 *   - 'falhou': nem a consulta conseguiu resposta
 */
export type ResultadoConsulta = ResultadoEnvio | 'nao_encontrada' | 'falhou'

/** GET /api/requisicoes/{chave}: o estado de um pagamento pela chave, SEM reenviá-lo. */
export async function consultarRequisicao(
  chave: string,
  fetchFn: typeof fetch = fetch,
): Promise<ResultadoConsulta> {
  let resposta: Response
  try {
    resposta = await fetchFn(`/api/requisicoes/${chave}`, { headers: { Accept: 'application/json' } })
  } catch {
    return 'falhou'
  }

  if (resposta.status === 404) {
    return 'nao_encontrada'
  }

  const json = await lerJson(resposta)
  if (resposta.status !== 200 || json === null) {
    return 'falhou'
  }

  if (json.status === 'PROCESSANDO') {
    return { tipo: 'em_processamento', retryAfterSegundos: null }
  }

  // CONCLUIDO ou FALHOU: a resposta que o POST teria devolvido, guardada pelo backend.
  return traduzirResposta({
    status: Number(json.resposta_http),
    json: json.resposta as Record<string, unknown> | null,
    replay: true, // veio guardada, não foi processada agora
    retryAfterSegundos: null,
  })
}
