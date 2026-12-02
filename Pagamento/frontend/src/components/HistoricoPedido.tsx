import { useEffect, useState } from 'react'
import { listarPagamentos } from '../api/listarPagamentos'
import type { MetodoPagamento, Pagamento, StatusPagamento } from '../api/tipos'
import { centavosParaReais } from '../utils/dinheiro'

interface Props {
  pedidoId: string
  /** Muda a cada pagamento que termina: sinal para recarregar a lista. */
  versao: number
  /**
   * Quantas vezes cada pagamento (por id) voltou como REPLAY nesta aba. O backend não conta isso:
   * vem da linha do tempo, então some num F5 ou num novo pedido.
   */
  replays?: Record<string, number>
  /** Trocável nos testes. */
  listar?: typeof listarPagamentos
}

const NOME_DO_METODO: Record<MetodoPagamento, string> = { PIX: 'PIX', CARTAO: 'Cartão', BOLETO: 'Boleto' }
const NOME_DO_STATUS: Record<StatusPagamento, string> = { APROVADO: 'Aprovado', RECUSADO: 'Recusado' }

/**
 * Os pagamentos que o BACKEND gravou para o pedido. É a prova da demo: com idempotência, um
 * pagamento só; no "jeito errado", mais de um aprovado (cobrança repetida).
 */
export function HistoricoPedido({ pedidoId, versao, replays = {}, listar = listarPagamentos }: Props) {
  // undefined = carregando; null = falhou
  const [pagamentos, setPagamentos] = useState<Pagamento[] | null | undefined>(undefined)

  useEffect(() => {
    let ativo = true // ignora a resposta se o pedido mudar antes dela chegar
    listar(pedidoId).then((lista) => {
      if (ativo) setPagamentos(lista)
    })
    return () => {
      ativo = false
    }
  }, [pedidoId, versao, listar])

  const aprovados = pagamentos?.filter((p) => p.status === 'APROVADO').length ?? 0

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-1 text-lg font-semibold text-slate-800">Histórico do pedido</h2>
      <p className="mb-4 text-xs text-slate-500">O que o backend gravou para {pedidoId}.</p>

      {pagamentos === undefined && <p className="text-sm text-slate-500">Carregando…</p>}
      {pagamentos === null && <p className="text-sm text-red-600">Não foi possível carregar o histórico.</p>}
      {pagamentos?.length === 0 && <p className="text-sm text-slate-500">Nenhum pagamento neste pedido.</p>}

      {pagamentos && pagamentos.length > 0 && (
        <>
          {aprovados > 1 && (
            <p role="alert" className="mb-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800">
              ⚠ Este pedido foi cobrado {aprovados} vezes
            </p>
          )}
          <p className="mb-2 text-sm text-slate-700">
            {pagamentos.length} {pagamentos.length === 1 ? 'pagamento' : 'pagamentos'} neste pedido
          </p>
          <ul className="space-y-2 text-sm">
            {pagamentos.map((p) => (
              <li key={p.id} className="rounded-lg bg-slate-50 px-3 py-2">
                <div className="flex items-center justify-between">
                  <span>
                    {centavosParaReais(p.valor_centavos)} · {NOME_DO_METODO[p.metodo]}
                    <span className="ml-2 font-mono text-xs text-slate-500" title={p.id}>
                      {p.id.slice(0, 8)}…
                    </span>
                  </span>
                  <span className={p.status === 'APROVADO' ? 'text-emerald-700' : 'text-red-700'}>
                    {NOME_DO_STATUS[p.status]}
                  </span>
                </div>
                {replays[p.id] > 0 && (
                  // Mesmo pagamento devolvido de novo (mesma chave): uma cobrança só.
                  <p className="mt-1 text-xs text-emerald-700">
                    ↺ reaproveitado {replays[p.id]}x (sem nova cobrança)
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
