<?php

namespace App\Http\Controllers;

use App\Enums\MetodoPagamento;
use App\Enums\StatusPagamento;
use App\Gateway\GatewayIndisponivel;
use App\Http\Requests\CriarPagamentoRequest;
use App\Models\Pagamento;
use App\Services\ProcessarPagamento;
use Illuminate\Http\JsonResponse;

/**
 * Só traduz HTTP ↔ serviço: lê a requisição, chama o serviço e monta a resposta.
 */
class PagamentoController extends Controller
{
    /** POST /api/pagamentos */
    public function store(CriarPagamentoRequest $request, ProcessarPagamento $processar): JsonResponse
    {
        try {
            $pagamento = $processar->executar(
                chave: $request->header('Idempotency-Key'),
                pedidoId: $request->input('pedido_id'),
                valorCentavos: $request->integer('valor_centavos'),
                metodo: MetodoPagamento::from($request->input('metodo')),
            );
        } catch (GatewayIndisponivel) {
            // Erro TEMPORÁRIO: não sabemos se cobrou. O cliente tenta de novo com a mesma chave
            // e o gateway (idempotente pela chave) devolve o resultado sem cobrar duas vezes.
            return response()->json([
                'codigo' => 'GATEWAY_INDISPONIVEL',
                'erro' => 'Serviço de pagamento indisponível. Tente novamente com a mesma Idempotency-Key.',
            ], 503)->header('Retry-After', '5');
        }

        if ($pagamento->status === StatusPagamento::Recusado) {
            return response()->json([
                'codigo' => 'PAGAMENTO_RECUSADO',
                'erro' => 'Pagamento recusado.',
                'pagamento' => $this->formatar($pagamento),
            ], 402);
        }

        return response()->json($this->formatar($pagamento), 201);
    }

    private function formatar(Pagamento $pagamento): array
    {
        return [
            'id' => $pagamento->id,
            'pedido_id' => $pagamento->pedido_id,
            'valor_centavos' => $pagamento->valor_centavos,
            'metodo' => $pagamento->metodo->value,
            'status' => $pagamento->status->value,
            'gateway_transacao_id' => $pagamento->gateway_transacao_id,
            'motivo_recusa' => $pagamento->motivo_recusa,
        ];
    }
}
