<?php

namespace App\Http\Controllers;

use App\Enums\MetodoPagamento;
use App\Enums\StatusPagamento;
use App\Gateway\GatewayIndisponivel;
use App\Http\Requests\CriarPagamentoRequest;
use App\Http\Requests\ListarPagamentosRequest;
use App\Http\Resources\PagamentoResource;
use App\Models\Pagamento;
use App\Services\ChaveReutilizada;
use App\Services\ProcessarPagamento;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Log;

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
        } catch (ChaveReutilizada $e) {
            // Mesma resposta e mesmo log do middleware (que cobre as primeiras 24h). Detalhes só no log.
            Log::warning('Idempotency-Key reutilizada com outro corpo', [
                'chave' => $e->chave,
                'campos_diferentes' => $e->camposDiferentes,
            ]);

            return response()->json([
                'codigo' => 'CHAVE_REUTILIZADA',
                'erro' => 'Requisição inválida para esta Idempotency-Key.',
            ], 422);
        }

        $formatado = PagamentoResource::make($pagamento)->resolve($request);

        if ($pagamento->status === StatusPagamento::Recusado) {
            return response()->json([
                'codigo' => 'PAGAMENTO_RECUSADO',
                'erro' => 'Pagamento recusado.',
                'pagamento' => $formatado,
            ], 402);
        }

        return response()->json($formatado, 201);
    }

    /**
     * GET /api/pagamentos?pedido_id=...
     *
     * Todos os pagamentos do pedido, inclusive os recusados (histórico de tentativas),
     * do mais antigo para o mais novo. Nenhum resultado → lista vazia, não 404.
     */
    public function index(ListarPagamentosRequest $request): AnonymousResourceCollection
    {
        $pagamentos = Pagamento::where('pedido_id', $request->input('pedido_id'))
            ->orderBy('criado_em')
            ->get();

        return PagamentoResource::collection($pagamentos);
    }

    /**
     * GET /api/pagamentos/{id}
     *
     * O Laravel busca o pagamento pelo id da URL (route model binding) e responde 404 sozinho
     * se ele não existir.
     */
    public function show(Pagamento $pagamento): PagamentoResource
    {
        return PagamentoResource::make($pagamento);
    }
}
