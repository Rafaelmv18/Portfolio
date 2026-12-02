import { useState, type FormEvent } from 'react'
import { MAXIMO_DE_TENTATIVAS, pagar as pagarDeVerdade } from '../api/pagar'
import type { ErrosPorCampo, MetodoPagamento, ResultadoEnvio } from '../api/tipos'
import { reaisParaCentavos, trocarCentavos } from '../utils/dinheiro'

interface Props {
  /** Trocável nos testes (por padrão, o pagar de verdade, com retry e idempotência). */
  pagar?: typeof pagarDeVerdade
  gerarPedido?: () => string
}

const METODOS: Array<{ valor: MetodoPagamento; rotulo: string }> = [
  { valor: 'PIX', rotulo: 'PIX' },
  { valor: 'CARTAO', rotulo: 'Cartão' },
  { valor: 'BOLETO', rotulo: 'Boleto' },
]

/** Um pedido fictício: PED- + 4 dígitos. */
function pedidoAleatorio(): string {
  return `PED-${Math.floor(1000 + Math.random() * 9000)}`
}

export function Checkout({ pagar = pagarDeVerdade, gerarPedido = pedidoAleatorio }: Props) {
  const [pedidoId, setPedidoId] = useState(gerarPedido)
  const [valor, setValor] = useState('159,90')
  const [metodo, setMetodo] = useState<MetodoPagamento>('PIX')
  const [enviando, setEnviando] = useState(false)
  const [espera, setEspera] = useState<{ segundos: number; tentativa: number } | null>(null)
  const [resultado, setResultado] = useState<ResultadoEnvio | null>(null)

  const erros: ErrosPorCampo = resultado?.tipo === 'dados_invalidos' ? resultado.campos : {}

  async function enviar(evento: FormEvent) {
    evento.preventDefault()
    setEnviando(true)
    setResultado(null)

    // A validação fica no backend: aqui só convertemos (texto inválido vira NaN e o 422 mostra o erro).
    const final = await pagar(
      { pedido_id: pedidoId, valor_centavos: reaisParaCentavos(valor), metodo },
      { aoEsperar: (segundos, tentativa) => setEspera({ segundos, tentativa }) },
    )

    setEspera(null)
    setResultado(final)
    setEnviando(false)
  }

  function novoPedido() {
    setPedidoId(gerarPedido())
    setResultado(null)
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-lg font-semibold text-slate-800">Checkout</h2>

      <form onSubmit={enviar} className="space-y-4" noValidate>
        <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
          <div>
            <span className="block text-xs text-slate-500">Pedido</span>
            <span className="font-mono text-slate-800">{pedidoId}</span>
          </div>
          <button
            type="button"
            onClick={novoPedido}
            disabled={enviando}
            className="text-sm text-indigo-600 hover:underline disabled:opacity-50"
          >
            Novo pedido
          </button>
        </div>

        <Campo id="valor" rotulo="Valor (R$)" erros={erros.valor_centavos}>
          <input
            id="valor"
            inputMode="decimal"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            disabled={enviando}
            aria-invalid={erros.valor_centavos ? true : undefined}
            aria-describedby={erros.valor_centavos ? 'valor-erro' : undefined}
            className={classeDoCampo(Boolean(erros.valor_centavos))}
          />
        </Campo>

        <div className="flex gap-3 text-xs">
          <button
            type="button"
            onClick={() => setValor(trocarCentavos(valor, 2))}
            disabled={enviando}
            className="text-slate-500 underline hover:text-slate-700 disabled:opacity-50"
          >
            Forçar recusa
          </button>
          <button
            type="button"
            onClick={() => setValor(trocarCentavos(valor, 3))}
            disabled={enviando}
            className="text-slate-500 underline hover:text-slate-700 disabled:opacity-50"
          >
            Forçar timeout
          </button>
        </div>

        <Campo id="metodo" rotulo="Método" erros={erros.metodo}>
          <select
            id="metodo"
            value={metodo}
            onChange={(e) => setMetodo(e.target.value as MetodoPagamento)}
            disabled={enviando}
            aria-invalid={erros.metodo ? true : undefined}
            aria-describedby={erros.metodo ? 'metodo-erro' : undefined}
            className={classeDoCampo(Boolean(erros.metodo))}
          >
            {METODOS.map((m) => (
              <option key={m.valor} value={m.valor}>
                {m.rotulo}
              </option>
            ))}
          </select>
        </Campo>

        <button
          type="submit"
          disabled={enviando}
          className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-indigo-300"
        >
          {enviando ? 'Processando…' : 'Pagar'}
        </button>
      </form>

      <div role="status" aria-live="polite" className="mt-4 empty:hidden">
        {espera && (
          <p className="text-sm text-amber-700">
            Tentando de novo em {espera.segundos}s (tentativa {espera.tentativa} de {MAXIMO_DE_TENTATIVAS})…
          </p>
        )}
        {resultado && <MensagemDoResultado resultado={resultado} />}
      </div>
    </section>
  )
}

function Campo({
  id,
  rotulo,
  erros,
  children,
}: {
  id: string
  rotulo: string
  erros?: string[]
  children: React.ReactNode
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
        {rotulo}
      </label>
      {children}
      {erros && (
        <p id={`${id}-erro`} className="mt-1 text-sm text-red-600">
          {erros.join(' ')}
        </p>
      )}
    </div>
  )
}

function classeDoCampo(comErro: boolean): string {
  return `w-full rounded-lg border px-3 py-2 text-slate-800 disabled:bg-slate-100 ${
    comErro ? 'border-red-400 bg-red-50' : 'border-slate-300'
  }`
}

/** Uma mensagem para cada tipo de resultado (o TypeScript avisa se faltar algum). */
function MensagemDoResultado({ resultado }: { resultado: ResultadoEnvio }) {
  switch (resultado.tipo) {
    case 'aprovado':
      return (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <p className="font-semibold">Pagamento aprovado</p>
          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-xs">
            <dt>Pagamento</dt>
            <dd className="font-mono break-all">{resultado.pagamento.id}</dd>
            <dt>Transação</dt>
            <dd className="font-mono">{resultado.pagamento.gateway_transacao_id}</dd>
          </dl>
          {resultado.replay && (
            <p className="mt-2 text-xs">Resposta recuperada de uma tentativa anterior: nada foi cobrado de novo.</p>
          )}
        </div>
      )
    case 'recusado':
      return (
        <Aviso cor="vermelho">
          Pagamento recusado: {resultado.pagamento.motivo_recusa ?? 'motivo não informado'}
        </Aviso>
      )
    case 'dados_invalidos':
      return <Aviso cor="vermelho">Verifique os dados destacados.</Aviso>
    case 'chave_reutilizada':
      return <Aviso cor="vermelho">Esta tentativa não pôde ser processada. Tente de novo.</Aviso>
    case 'falha_de_rede':
    case 'em_processamento':
    case 'gateway_indisponivel':
      // A chave ficou guardada: o próximo clique vai com ela, e o backend não cobra duas vezes.
      return (
        <Aviso cor="amarelo">
          Não conseguimos confirmar o pagamento. Pode tentar de novo: ele não será cobrado duas vezes.
        </Aviso>
      )
    case 'erro_inesperado':
      return <Aviso cor="vermelho">Algo deu errado do nosso lado. Tente de novo em instantes.</Aviso>
  }
}

function Aviso({ cor, children }: { cor: 'vermelho' | 'amarelo'; children: React.ReactNode }) {
  const classes =
    cor === 'vermelho' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800'
  return <p className={`rounded-lg border p-3 text-sm ${classes}`}>{children}</p>
}
