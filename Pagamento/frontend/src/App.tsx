import { useState } from 'react'
import type { listarPagamentos } from './api/listarPagamentos'
import type { pagar as pagarDeVerdade } from './api/pagar'
import { Checkout } from './components/Checkout'
import { HistoricoPedido } from './components/HistoricoPedido'
import { LinhaDoTempo, type RegistroDoTempo } from './components/LinhaDoTempo'
import { PainelDemo } from './components/PainelDemo'
import { OPCOES_DEMO_DESLIGADAS } from './demo/opcoesDemo'

interface Props {
  // Trocáveis nos testes:
  pagar?: typeof pagarDeVerdade
  listar?: typeof listarPagamentos
  gerarPedido?: () => string
}

/**
 * Quantas vezes cada pagamento voltou como REPLAY (mesma chave, nada cobrado de novo), contando
 * as tentativas e as consultas da linha do tempo. Vira o selo "reaproveitado Nx" no histórico.
 */
function contarReplays(registros: RegistroDoTempo[]): Record<string, number> {
  const contagem: Record<string, number> = {}
  for (const { evento } of registros) {
    const resultado = evento.resultado
    if (typeof resultado === 'object' && 'replay' in resultado && resultado.replay) {
      contagem[resultado.pagamento.id] = (contagem[resultado.pagamento.id] ?? 0) + 1
    }
  }
  return contagem
}

/** Um pedido fictício: PED- + 4 dígitos. */
function pedidoAleatorio(): string {
  return `PED-${Math.floor(1000 + Math.random() * 9000)}`
}

function App({ pagar, listar, gerarPedido = pedidoAleatorio }: Props) {
  // O App guarda o que os componentes compartilham.
  const [pedidoId, setPedidoId] = useState(gerarPedido)
  const [opcoesDemo, setOpcoesDemo] = useState(OPCOES_DEMO_DESLIGADAS)
  const [registros, setRegistros] = useState<RegistroDoTempo[]>([])
  const [versaoDoHistorico, setVersaoDoHistorico] = useState(0) // +1 a cada pagamento que termina

  function novoPedido() {
    setPedidoId(gerarPedido())
    setRegistros([])
  }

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
          <div className="space-y-6">
            <Checkout
              pedidoId={pedidoId}
              aoNovoPedido={novoPedido}
              opcoesDemo={opcoesDemo}
              aoAcontecer={(evento, requisicao) =>
                setRegistros((atuais) => [...atuais, { evento, requisicao, horario: new Date() }])
              }
              aoTerminar={() => setVersaoDoHistorico((v) => v + 1)}
              pagar={pagar}
            />
            <HistoricoPedido
              pedidoId={pedidoId}
              versao={versaoDoHistorico}
              replays={contarReplays(registros)}
              listar={listar}
            />
          </div>

          <div className="space-y-6">
            <PainelDemo opcoes={opcoesDemo} aoMudar={setOpcoesDemo} />
            <LinhaDoTempo registros={registros} aoLimpar={() => setRegistros([])} />
          </div>
        </div>
      </div>
    </main>
  )
}

export default App
