// Os formatos que a API do backend recebe e devolve.

export type MetodoPagamento = 'PIX' | 'CARTAO' | 'BOLETO'

export type StatusPagamento = 'APROVADO' | 'RECUSADO'

/** O corpo do POST /api/pagamentos. Dinheiro sempre em centavos (inteiro), nunca float. */
export interface CorpoPagamento {
  pedido_id: string
  valor_centavos: number
  metodo: MetodoPagamento
}

/** Um pagamento, como o backend devolve (PagamentoResource). */
export interface Pagamento {
  id: string
  pedido_id: string
  valor_centavos: number
  metodo: MetodoPagamento
  status: StatusPagamento
  gateway_transacao_id: string | null
  motivo_recusa: string | null
}

/** Erro de validação por campo: { valor_centavos: ['mensagem', ...], ... } */
export type ErrosPorCampo = Record<string, string[]>

/**
 * O resultado de UMA tentativa de pagamento, já traduzido do HTTP.
 * Cada caso tem um `tipo` diferente: o TypeScript obriga quem usa a tratar todos.
 *
 *   definitivos (repetir dá o mesmo resultado): aprovado, recusado, dados_invalidos, chave_reutilizada
 *   temporários (vale tentar de novo, com a MESMA chave): em_processamento, gateway_indisponivel, falha_de_rede
 *   erro_inesperado: algo que não deveria acontecer (500, 502...)
 */
export type ResultadoEnvio =
  /** replay = a resposta veio guardada de uma tentativa anterior (header Idempotent-Replayed). */
  | { tipo: 'aprovado'; pagamento: Pagamento; replay: boolean }
  | { tipo: 'recusado'; pagamento: Pagamento; replay: boolean }
  | { tipo: 'dados_invalidos'; campos: ErrosPorCampo }
  | { tipo: 'chave_reutilizada' }
  /** retryAfterSegundos = quanto o servidor pediu para esperar; null se ele não disse. */
  | { tipo: 'em_processamento'; retryAfterSegundos: number | null }
  | { tipo: 'gateway_indisponivel'; retryAfterSegundos: number | null }
  | { tipo: 'falha_de_rede' }
  | { tipo: 'erro_inesperado'; status: number; codigo: string | null }
