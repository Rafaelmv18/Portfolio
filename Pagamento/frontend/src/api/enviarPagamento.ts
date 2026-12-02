import type { CorpoPagamento, ErrosPorCampo, Pagamento, ResultadoEnvio } from './tipos'

/**
 * Faz UMA tentativa de POST /api/pagamentos e traduz a resposta HTTP num ResultadoEnvio.
 * Não repete nem escolhe a chave: isso é papel de quem chama. Assim, nenhuma outra parte
 * do frontend precisa conhecer status HTTP ou headers.
 *
 * @param fetchFn trocável nos testes (por padrão, o fetch do navegador)
 */
export async function enviarPagamento(
  corpo: CorpoPagamento,
  chave: string,
  fetchFn: typeof fetch = fetch,
): Promise<ResultadoEnvio> {
  let resposta: Response
  try {
    resposta = await fetchFn('/api/pagamentos', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': chave,
      },
      body: JSON.stringify(corpo),
    })
  } catch {
    // O fetch só lança quando NÃO houve resposta (rede caiu, servidor fora do ar).
    // Não dá para saber se o servidor recebeu: por isso o retry precisa usar a mesma chave.
    return { tipo: 'falha_de_rede' }
  }

  return traduzirResposta({
    status: resposta.status,
    json: await lerJson(resposta),
    replay: resposta.headers.get('Idempotent-Replayed') === 'true',
    retryAfterSegundos: lerRetryAfter(resposta),
  })
}

/**
 * Status + corpo de uma resposta do POST → ResultadoEnvio. Separado do fetch porque também
 * traduz a resposta GUARDADA que vem na consulta GET /api/requisicoes/{chave}.
 */
export function traduzirResposta({
  status,
  json,
  replay,
  retryAfterSegundos,
}: {
  status: number
  json: Record<string, unknown> | null
  replay: boolean
  retryAfterSegundos: number | null
}): ResultadoEnvio {
  const codigo = typeof json?.codigo === 'string' ? json.codigo : null

  switch (status) {
    case 201:
      return { tipo: 'aprovado', pagamento: json as unknown as Pagamento, replay }
    case 402:
      return { tipo: 'recusado', pagamento: json?.pagamento as Pagamento, replay }
    case 409:
      return { tipo: 'em_processamento', retryAfterSegundos }
    case 503:
      return { tipo: 'gateway_indisponivel', retryAfterSegundos }
    case 422:
      if (codigo === 'DADOS_INVALIDOS') {
        return { tipo: 'dados_invalidos', campos: json?.campos as ErrosPorCampo }
      }
      if (codigo === 'CHAVE_REUTILIZADA') {
        return { tipo: 'chave_reutilizada' }
      }
      break
  }

  return { tipo: 'erro_inesperado', status, codigo }
}

/** O corpo como objeto JSON, ou null se não for JSON (ex.: página de erro de um proxy). */
export async function lerJson(resposta: Response): Promise<Record<string, unknown> | null> {
  try {
    return await resposta.json()
  } catch {
    return null
  }
}

/** Retry-After em segundos, ou null se o header não veio (ou não é um número). */
function lerRetryAfter(resposta: Response): number | null {
  const segundos = Number(resposta.headers.get('Retry-After'))
  return resposta.headers.has('Retry-After') && Number.isFinite(segundos) ? segundos : null
}
