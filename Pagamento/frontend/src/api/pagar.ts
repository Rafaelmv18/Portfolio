import { deveDescartarAChave, ehDefinitivo, encerrarTentativa, obterChave } from './chaveDaTentativa'
import { consultarRequisicao, type ResultadoConsulta } from './consultarRequisicao'
import { enviarPagamento } from './enviarPagamento'
import type { CorpoPagamento, ResultadoEnvio } from './tipos'

/** 1 envio + até 3 retries. */
export const MAXIMO_DE_TENTATIVAS = 4

/** O que aconteceu em cada passo do pagamento (alimenta a linha do tempo da tela). */
export type EventoPagamento =
  /** simulado = a resposta chegou, mas foi descartada de propósito (simulação de queda de rede). */
  | { tipo: 'tentativa'; numero: number; chave: string; resultado: ResultadoEnvio; simulado: boolean }
  | { tipo: 'consulta'; chave: string; resultado: ResultadoConsulta }

export interface OpcoesPagar {
  /** Chamado antes de cada espera: para a tela mostrar "tentando de novo em Xs". */
  aoEsperar?: (segundos: number, proximaTentativa: number) => void
  /** Chamado a cada tentativa e na consulta de segurança. */
  aoAcontecer?: (evento: EventoPagamento) => void

  // Simulações da demonstração:
  /** Na 1ª tentativa, o servidor processa e responde, mas a resposta é descartada (como se a rede caísse). */
  perderResposta?: boolean
  /** O JEITO ERRADO: cada retry vai com uma chave nova (o servidor não reconhece a repetição). */
  chaveNovaACadaRetry?: boolean

  // Trocáveis nos testes:
  fetchFn?: typeof fetch
  storage?: Storage
  gerarUuid?: () => string
  esperar?: (segundos: number) => Promise<void>
}

/**
 * Paga, insistindo sozinho quando o problema é TEMPORÁRIO, sempre com a MESMA chave
 * (o backend garante que repetir não cobra de novo).
 *
 *   definitivo (aprovado, recusado, 422)  → devolve; recusa/422 descartam a chave, aprovado a mantém
 *                                           (clicar de novo com os mesmos dados recebe o replay)
 *   temporário (rede, 409, 503, 5xx)      → espera e tenta de novo
 *   acabaram as tentativas                → consulta a chave (GET /api/requisicoes/{chave}) antes de
 *                                           desistir; sem resposta definitiva, devolve o último resultado
 *                                           SEM encerrar a tentativa: o próximo clique vai com a mesma chave
 */
export async function pagar(corpo: CorpoPagamento, opcoes: OpcoesPagar = {}): Promise<ResultadoEnvio> {
  const {
    aoEsperar,
    aoAcontecer,
    perderResposta = false,
    chaveNovaACadaRetry = false,
    fetchFn = fetch,
    storage,
    gerarUuid,
    esperar = esperarDeVerdade,
  } = opcoes

  // A chave é escolhida UMA vez e fica fixa em todos os retries DESTA chamada. Reler o storage a
  // cada retry seria um bug: no clique duplo, a outra chamada termina antes, encerra a tentativa
  // (apaga a chave do storage) e o retry desta sairia com uma chave NOVA → cobrança dupla.
  // O storage serve para o PRÓXIMO clique (e para o F5), não para os retries.
  let chave = obterChave(corpo, { storage, gerarUuid })

  for (let tentativa = 1; ; tentativa++) {
    if (chaveNovaACadaRetry && tentativa > 1) {
      // Jeito errado (de propósito): joga fora a chave da tentativa anterior e gera outra.
      encerrarTentativa({ storage })
      chave = obterChave(corpo, { storage, gerarUuid })
    }

    const simulado = perderResposta && tentativa === 1
    const resultado = await enviarPagamento(corpo, chave, simulado ? descartandoResposta(fetchFn) : fetchFn)
    aoAcontecer?.({ tipo: 'tentativa', numero: tentativa, chave, resultado, simulado })

    if (ehDefinitivo(resultado)) {
      if (deveDescartarAChave(resultado)) {
        encerrarTentativa({ storage }) // recusa/422: o próximo clique é tentativa nova
      }
      return resultado // aprovado: a chave fica, e clicar de novo recebe o replay
    }

    if (!valeRepetir(resultado)) {
      return resultado
    }

    if (tentativa === MAXIMO_DE_TENTATIVAS) {
      return consultarAntesDeDesistir(chave, resultado, { aoAcontecer, fetchFn, storage })
    }

    const segundos = tempoDeEspera(resultado, tentativa)
    aoEsperar?.(segundos, tentativa + 1)
    await esperar(segundos)
  }
}

/**
 * As tentativas acabaram sem resposta definitiva. Antes de desistir, pergunta ao servidor o que
 * aconteceu com a chave, sem reenviar o pagamento.
 */
async function consultarAntesDeDesistir(
  chave: string,
  ultimo: ResultadoEnvio,
  { aoAcontecer, fetchFn, storage }: Pick<OpcoesPagar, 'aoAcontecer' | 'fetchFn' | 'storage'>,
): Promise<ResultadoEnvio> {
  const consulta = await consultarRequisicao(chave, fetchFn)
  aoAcontecer?.({ tipo: 'consulta', chave, resultado: consulta })

  // 'nao_encontrada' (reenviar é seguro) ou 'falhou': fica o último resultado, com a chave guardada.
  if (consulta === 'nao_encontrada' || consulta === 'falhou') {
    return ultimo
  }

  if (deveDescartarAChave(consulta)) {
    encerrarTentativa({ storage })
  }
  return consulta
}

/**
 * Simulação de queda de rede: a requisição vai de verdade e o servidor processa e responde,
 * mas a resposta é jogada fora, como se a conexão tivesse caído no caminho de volta.
 */
function descartandoResposta(fetchFn: typeof fetch): typeof fetch {
  return async (...args) => {
    await fetchFn(...args)
    throw new TypeError('Resposta perdida (simulação de queda de rede)')
  }
}

/** Um erro inesperado que não é 5xx (ex.: 404, 405) não melhora repetindo. */
function valeRepetir(resultado: ResultadoEnvio): boolean {
  return resultado.tipo !== 'erro_inesperado' || resultado.status >= 500
}

/**
 * O servidor pediu um tempo (Retry-After)? Respeita. Se não, backoff exponencial: 1s, 2s, 4s...
 * (dobra a cada tentativa, para não martelar um servidor que está com problema).
 */
function tempoDeEspera(resultado: ResultadoEnvio, tentativa: number): number {
  const pedidoPeloServidor =
    resultado.tipo === 'em_processamento' || resultado.tipo === 'gateway_indisponivel'
      ? resultado.retryAfterSegundos
      : null

  return pedidoPeloServidor ?? 2 ** (tentativa - 1)
}

function esperarDeVerdade(segundos: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, segundos * 1000))
}
