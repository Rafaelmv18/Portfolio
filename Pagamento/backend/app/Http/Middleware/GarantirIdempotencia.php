<?php

namespace App\Http\Middleware;

use App\Enums\StatusRequisicao;
use App\Models\RequisicaoIdempotente;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Protege rotas que ALTERAM dados (ex.: criar pagamento) com a Idempotency-Key.
 *
 * NA IDA (antes do controller):
 *   - exige a chave e que ela seja um UUID (400);
 *   - tenta gravar a chave como PROCESSANDO:
 *       • gravou (chave nova)     → deixa a requisição seguir para o controller;
 *       • não gravou (já existia) → compara o corpo e:
 *           - terminou (CONCLUIDO/FALHOU)      → devolve a resposta guardada, SEM chamar o controller;
 *           - PROCESSANDO recente              → 409 (a 1ª ainda está rodando);
 *           - PROCESSANDO travado (> 5 min)    → assume a chave e processa de novo.
 *
 * NA VOLTA (depois do controller):
 *   - guarda a resposta junto com a chave, para devolver igual nas repetições;
 *   - se foi erro temporário (5xx), apaga a chave para o cliente poder tentar de novo.
 *
 * Erros: para fora vão só um `codigo` estável e uma mensagem neutra (quem decide o que
 * mostrar ao usuário é o frontend). Os detalhes ficam no log, para uso interno.
 */
class GarantirIdempotencia
{
    /**
     * Depois desse tempo em PROCESSANDO, a chave é considerada TRAVADA (o servidor morreu no meio).
     * Precisa ser bem maior que a requisição mais lenta possível (ex.: timeout do gateway, ~30 s);
     * se fosse curto, poderíamos "retomar" uma requisição que ainda está viva, só lenta.
     */
    private const TEMPO_MAXIMO_PROCESSANDO_MINUTOS = 5;

    public function handle(Request $request, Closure $next): Response
    {
        $chave = $request->header('Idempotency-Key');

        if ($chave === null || $chave === '') {
            return $this->erro(400, 'CHAVE_AUSENTE', 'O header Idempotency-Key é obrigatório.');
        }

        if (! Str::isUuid($chave)) {
            return $this->erro(400, 'CHAVE_INVALIDA', 'O header Idempotency-Key precisa ser um UUID.');
        }

        $hashCorpo = hash('sha256', $request->getContent()); // "impressão digital" do corpo

        // INSERT ... ON CONFLICT DO NOTHING: verificar e gravar numa operação só (sem race condition).
        // Devolve quantas linhas foram inseridas: 1 = chave nova, 0 = chave já existia.
        $inseridas = DB::table('requisicoes_idempotentes')->insertOrIgnore([
            'chave' => $chave,
            'endpoint' => $this->endpoint($request),
            'hash_corpo' => $hashCorpo,
            'status' => StatusRequisicao::Processando->value,
            'atualizado_em' => now(), // relógio do PHP: o mesmo usado para detectar chave travada
        ]);

        if ($inseridas === 0) {
            $requisicao = RequisicaoIdempotente::find($chave);

            // Corrida rara: entre o INSERT e o find(), a outra requisição teve um 5xx e APAGOU a
            // chave. Não sabemos o resultado dela, mas a chave está livre: o cliente tenta de novo
            // e, aí, a chave é gravada normalmente. (Processar aqui exigiria um novo INSERT.)
            if ($requisicao === null) {
                return $this->emProcessamento();
            }

            return $this->responderRepeticao($requisicao, $request, $hashCorpo, $next);
        }

        return $this->processar($chave, $request, $next); // chave nova
    }

    /** Chama o controller e, na volta, guarda o resultado (ou libera a chave). */
    private function processar(string $chave, Request $request, Closure $next): Response
    {
        $resposta = $next($request);

        // ---- na volta: guarda a resposta para as repetições ----
        //   2xx → CONCLUIDO (deu certo)
        //   4xx → FALHOU    (resultado DEFINITIVO, ex.: recusa: repetir daria o mesmo resultado)
        //   5xx → apaga a chave (erro TEMPORÁRIO, ex.: timeout no gateway): guardar faria todo
        //         retry receber o mesmo erro para sempre. Liberada, o retry é processado de novo.
        if ($resposta->isSuccessful() || $resposta->isClientError()) {
            RequisicaoIdempotente::whereKey($chave)->update([
                'status' => $resposta->isSuccessful() ? StatusRequisicao::Concluido : StatusRequisicao::Falhou,
                'resposta_http' => $resposta->getStatusCode(),
                'resposta_corpo' => $resposta->getContent(),
                'atualizado_em' => now(),
            ]);
        } elseif ($resposta->isServerError()) {
            RequisicaoIdempotente::whereKey($chave)->delete();
        }

        return $resposta;
    }

    private function responderRepeticao(
        RequisicaoIdempotente $requisicao,
        Request $request,
        string $hashCorpo,
        Closure $next,
    ): Response {
        // Mesma chave, corpo diferente: não é repetição, é a chave reaproveitada para OUTRO pedido.
        if ($requisicao->hash_corpo !== $hashCorpo) {
            Log::warning('Idempotency-Key reutilizada com outro corpo', [
                'chave' => $requisicao->chave,
                'endpoint' => $this->endpoint($request),
                'hash_original' => $requisicao->hash_corpo,
                'hash_recebido' => $hashCorpo,
            ]);

            return $this->erro(422, 'CHAVE_REUTILIZADA', 'Requisição inválida para esta Idempotency-Key.');
        }

        // Terminou (com sucesso ou com falha definitiva) → devolve a resposta guardada.
        if (in_array($requisicao->status, [StatusRequisicao::Concluido, StatusRequisicao::Falhou], true)) {
            return response($requisicao->getRawOriginal('resposta_corpo'), $requisicao->resposta_http)
                ->header('Content-Type', 'application/json')
                ->header('Idempotent-Replayed', 'true');
        }

        // PROCESSANDO há mais tempo que o limite → a 1ª requisição morreu (servidor caiu) e ninguém
        // liberou a chave. Tentamos ASSUMIR a chave com um UPDATE atômico: verificar e gravar numa
        // operação só, então se dois retries chegarem juntos, só UM consegue (o outro recebe 0).
        $assumiu = RequisicaoIdempotente::whereKey($requisicao->chave)
            ->where('status', StatusRequisicao::Processando)
            ->where('atualizado_em', '<', now()->subMinutes(self::TEMPO_MAXIMO_PROCESSANDO_MINUTOS))
            ->update(['atualizado_em' => now()]); // renovado: para os próximos, volta a ser "recente"

        if ($assumiu === 1) {
            return $this->processar($requisicao->chave, $request, $next); // retoma do zero
        }

        // PROCESSANDO recente → a 1ª ainda está rodando (ex.: clique duplo). Processar de novo
        // seria cobrar em paralelo; ainda não há resposta para repetir. O cliente espera e tenta de novo.
        return $this->emProcessamento();
    }

    /** 409 + Retry-After: "ainda não há resposta para esta chave, tente de novo em instantes". */
    private function emProcessamento(): JsonResponse
    {
        return $this->erro(409, 'EM_PROCESSAMENTO', 'Requisição em processamento. Tente novamente em instantes.')
            ->header('Retry-After', '2');
    }

    private function erro(int $status, string $codigo, string $mensagem): JsonResponse
    {
        return response()->json(['codigo' => $codigo, 'erro' => $mensagem], $status);
    }

    private function endpoint(Request $request): string
    {
        return $request->method().' /'.$request->route()->uri();
    }
}
