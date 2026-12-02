import type { OpcoesDemo } from '../demo/opcoesDemo'

const INTERRUPTORES: Array<{ opcao: keyof OpcoesDemo; rotulo: string; explicacao: string }> = [
  {
    opcao: 'perderResposta',
    rotulo: 'Simular queda de rede',
    explicacao:
      'O servidor processa e responde, mas a resposta "se perde". O retry vai com a mesma chave e recebe a resposta guardada (replay): um pagamento só.',
  },
  {
    opcao: 'chaveNovaACadaRetry',
    rotulo: 'Jeito errado: chave nova a cada retry',
    explicacao:
      'Ligue junto com a queda de rede. Com uma chave nova, o servidor não tem como saber que é o mesmo pagamento e cobra de novo: dois pagamentos no histórico.',
  },
  {
    opcao: 'cliqueDuplo',
    rotulo: 'Simular clique duplo',
    explicacao:
      'Duas requisições ao mesmo tempo com a mesma chave. Uma processa; a outra recebe 409 (em processamento), tenta de novo e recebe o replay.',
  },
]

interface Props {
  opcoes: OpcoesDemo
  aoMudar: (opcoes: OpcoesDemo) => void
}

export function PainelDemo({ opcoes, aoMudar }: Props) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="mb-4 text-lg font-semibold text-slate-800">Simulações</h2>

      <ul className="space-y-4">
        {INTERRUPTORES.map(({ opcao, rotulo, explicacao }) => (
          <li key={opcao}>
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                role="switch"
                checked={opcoes[opcao]}
                onChange={(e) => aoMudar({ ...opcoes, [opcao]: e.target.checked })}
                // nome = só o rótulo; a explicação vira a descrição (lida depois do nome)
                aria-labelledby={`rotulo-${opcao}`}
                aria-describedby={`explicacao-${opcao}`}
                className="mt-1 h-4 w-4 accent-indigo-600"
              />
              <span>
                <span id={`rotulo-${opcao}`} className="block text-sm font-medium text-slate-800">
                  {rotulo}
                </span>
                <span id={`explicacao-${opcao}`} className="block text-xs text-slate-500">
                  {explicacao}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}
