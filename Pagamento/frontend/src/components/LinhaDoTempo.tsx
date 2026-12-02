import type { ResultadoConsulta } from '../api/consultarRequisicao'
import type { EventoPagamento } from '../api/pagar'
import type { ResultadoEnvio } from '../api/tipos'
import type { Requisicao } from './Checkout'

/** Um evento do pagar, com de qual requisição veio (clique duplo) e quando chegou. */
export interface RegistroDoTempo {
  evento: EventoPagamento
  requisicao: Requisicao
  horario: Date
}

interface Props {
  registros: RegistroDoTempo[]
  aoLimpar: () => void
}

/** Cada requisição que o frontend fez, em ordem: é onde se vê "mesma chave" × "chave nova" e o replay. */
export function LinhaDoTempo({ registros, aoLimpar }: Props) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-800">Linha do tempo</h2>
        {registros.length > 0 && (
          <button type="button" onClick={aoLimpar} className="text-sm text-indigo-600 hover:underline">
            Limpar
          </button>
        )}
      </div>

      {registros.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma requisição ainda.</p>
      ) : (
        <ol className="space-y-2 text-sm">
          {registros.map((registro, i) => (
            <Linha key={i} registro={registro} />
          ))}
        </ol>
      )}
    </section>
  )
}

function Linha({ registro: { evento, requisicao, horario } }: { registro: RegistroDoTempo }) {
  const ehTentativa = evento.tipo === 'tentativa'

  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-3 py-2">
      <span className="font-mono text-xs text-slate-500">{horario.toLocaleTimeString('pt-BR')}</span>
      {requisicao && <Selo cor="indigo">{requisicao}</Selo>}
      <span className="font-medium text-slate-700">{ehTentativa ? `Tentativa ${evento.numero}` : 'Consulta'}</span>
      <span className="font-mono text-xs text-slate-500" title={evento.chave}>
        chave {evento.chave.slice(0, 8)}…
      </span>
      <span className="text-slate-800">
        {ehTentativa ? descreverTentativa(evento.resultado) : descreverConsulta(evento.resultado)}
      </span>
      {ehTentativa && evento.simulado && <Selo cor="amarelo">resposta perdida (simulado)</Selo>}
      {temReplay(evento) && <Selo cor="verde">replay</Selo>}
    </li>
  )
}

/** Resultado do POST, com o status HTTP que o backend devolveu. */
function descreverTentativa(resultado: ResultadoEnvio): string {
  switch (resultado.tipo) {
    case 'aprovado':
      return '201 aprovado'
    case 'recusado':
      return '402 recusado'
    case 'dados_invalidos':
      return '422 dados inválidos'
    case 'chave_reutilizada':
      return '422 chave reutilizada'
    case 'em_processamento':
      return '409 em processamento'
    case 'gateway_indisponivel':
      return '503 gateway indisponível'
    case 'falha_de_rede':
      return 'sem resposta (rede)'
    case 'erro_inesperado':
      return `${resultado.status} erro inesperado`
  }
}

/** Resultado da consulta GET /api/requisicoes/{chave}: sem o status do POST, que não se aplica. */
function descreverConsulta(resultado: ResultadoConsulta): string {
  if (resultado === 'nao_encontrada') return 'chave não encontrada'
  if (resultado === 'falhou') return 'consulta sem resposta'
  return descreverTentativa(resultado).replace(/^\d+ /, '')
}

function temReplay(evento: EventoPagamento): boolean {
  const resultado = evento.resultado
  return typeof resultado === 'object' && 'replay' in resultado && resultado.replay
}

function Selo({ cor, children }: { cor: 'indigo' | 'amarelo' | 'verde'; children: React.ReactNode }) {
  const classes = {
    indigo: 'bg-indigo-100 text-indigo-700',
    amarelo: 'bg-amber-100 text-amber-800',
    verde: 'bg-emerald-100 text-emerald-700',
  }[cor]
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${classes}`}>{children}</span>
}
