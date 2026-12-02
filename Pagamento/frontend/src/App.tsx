import { Checkout } from './components/Checkout'

function App() {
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
          <Checkout />
        </div>
      </div>
    </main>
  )
}

export default App
