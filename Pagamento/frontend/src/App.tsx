import { useState } from 'react'
import type { pagar as pagarDeVerdade } from './api/pagar'
import { Checkout } from './components/Checkout'
import { PainelDemo } from './components/PainelDemo'
import { OPCOES_DEMO_DESLIGADAS } from './demo/opcoesDemo'

interface Props {
  // Trocáveis nos testes:
  pagar?: typeof pagarDeVerdade
  gerarPedido?: () => string
}

/** Um pedido fictício: PED- + 4 dígitos. */
function pedidoAleatorio(): string {
  return `PED-${Math.floor(1000 + Math.random() * 9000)}`
}

function App({ pagar, gerarPedido = pedidoAleatorio }: Props) {
  // O App guarda o que o checkout e o painel compartilham: o pedido e as simulações ligadas.
  const [pedidoId, setPedidoId] = useState(gerarPedido)
  const [opcoesDemo, setOpcoesDemo] = useState(OPCOES_DEMO_DESLIGADAS)

  return (
    <main className="min-h-screen bg-slate-100">
      <div className="mx-auto max-w-6xl p-6">
        <header className="mb-6">
          <h1 className="text-2xl font-bold text-slate-800">Pagamentos com idempotência</h1>
          <p className="mt-1 text-slate-600">
            Cada tentativa de pagamento vai com uma <code className="text-sm">Idempotency-Key</code>: repetir a
            mesma tentativa nunca cobra duas vezes.
          </p>
        </header>

        <div className="grid gap-6 md:grid-cols-2">
          <Checkout
            pedidoId={pedidoId}
            aoNovoPedido={() => setPedidoId(gerarPedido())}
            opcoesDemo={opcoesDemo}
            pagar={pagar}
          />
          <PainelDemo opcoes={opcoesDemo} aoMudar={setOpcoesDemo} />
        </div>
      </div>
    </main>
  )
}

export default App
