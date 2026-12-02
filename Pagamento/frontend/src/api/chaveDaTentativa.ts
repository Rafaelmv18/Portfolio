import type { CorpoPagamento, ResultadoEnvio } from './tipos'

/**
 * Qual Idempotency-Key usar: a MESMA ao repetir a mesma tentativa, uma NOVA para uma tentativa nova.
 *
 *   - mesmo corpo de uma tentativa guardada → reaproveita a chave (retry, ou clicar de novo depois de aprovado)
 *   - corpo diferente, ou nenhuma tentativa → chave nova (substitui a anterior)
 *   - recusa ou 422                         → encerrarTentativa(): o próximo clique é tentativa nova
 *                                             (ver deveDescartarAChave)
 *
 * Fica no sessionStorage: sobrevive a um F5 no meio do pagamento (o clique seguinte manda a mesma
 * chave e recebe o replay, em vez de cobrar de novo), mas é por aba e some quando a aba fecha.
 */

const ITEM = 'pagamento:tentativa'

interface Dependencias {
  storage?: Storage
  gerarUuid?: () => string
}

interface TentativaGuardada {
  chave: string
  corpo: string
}

export function obterChave(
  corpo: CorpoPagamento,
  { storage = sessionStorage, gerarUuid = () => crypto.randomUUID() }: Dependencias = {},
): string {
  const assinatura = assinar(corpo)
  const guardada = ler(storage)

  if (guardada?.corpo === assinatura) {
    return guardada.chave // retry da mesma tentativa
  }

  const nova: TentativaGuardada = { chave: gerarUuid(), corpo: assinatura }
  storage.setItem(ITEM, JSON.stringify(nova))

  return nova.chave
}

export function encerrarTentativa({ storage = sessionStorage }: Pick<Dependencias, 'storage'> = {}): void {
  storage.removeItem(ITEM)
}

/**
 * Definitivo = repetir daria o mesmo resultado; a tentativa acabou.
 * Temporário (rede, 409, 503, 500) = a chave fica, para o retry. O 500 é temporário porque o
 * backend APAGA a chave em qualquer 5xx: repetir com ela é processado de novo, com segurança.
 */
export function ehDefinitivo(resultado: ResultadoEnvio): boolean {
  switch (resultado.tipo) {
    case 'aprovado':
    case 'recusado':
    case 'dados_invalidos':
    case 'chave_reutilizada':
      return true
    case 'em_processamento':
    case 'gateway_indisponivel':
    case 'falha_de_rede':
    case 'erro_inesperado':
      return false
  }
}

/**
 * Descartar = o próximo clique com os mesmos dados é uma tentativa NOVA (chave nova).
 *
 *   recusado, 422     → descarta: tentar de novo é intencional (outro cartão, dados corrigidos)
 *   aprovado          → MANTÉM: clicar de novo (voltar no navegador, F5, clique sem querer) manda a
 *                       mesma chave e o servidor devolve o replay ("já foi pago"), sem cobrar de novo
 *   temporários       → mantém: o retry precisa da mesma chave
 */
export function deveDescartarAChave(resultado: ResultadoEnvio): boolean {
  return ehDefinitivo(resultado) && resultado.tipo !== 'aprovado'
}

/** Uma "impressão digital" do corpo, com os campos sempre na mesma ordem. */
function assinar({ pedido_id, valor_centavos, metodo }: CorpoPagamento): string {
  return JSON.stringify([pedido_id, valor_centavos, metodo])
}

/** A tentativa guardada, ou null se não houver (ou se o conteúdo estiver corrompido). */
function ler(storage: Storage): TentativaGuardada | null {
  try {
    const valor: unknown = JSON.parse(storage.getItem(ITEM) ?? 'null')
    if (
      typeof valor === 'object' &&
      valor !== null &&
      typeof (valor as TentativaGuardada).chave === 'string' &&
      typeof (valor as TentativaGuardada).corpo === 'string'
    ) {
      return valor as TentativaGuardada
    }
  } catch {
    // JSON inválido: trata como se não houvesse tentativa
  }
  return null
}
