<?php

namespace App\Http\Controllers;

use App\Http\Resources\RequisicaoResource;
use App\Models\RequisicaoIdempotente;

/**
 * Consulta de uma Idempotency-Key: em que pé está a operação, SEM reenviá-la.
 */
class RequisicaoController extends Controller
{
    /**
     * GET /api/requisicoes/{chave}
     *
     * 200 sempre que a chave existe, mesmo se o pagamento falhou: o resultado do pagamento
     * vem DENTRO da resposta (resposta_http). 404 = a chave nunca chegou ou foi liberada
     * por um erro temporário → é seguro reenviar com ela.
     */
    public function show(RequisicaoIdempotente $requisicao): RequisicaoResource
    {
        return RequisicaoResource::make($requisicao);
    }
}
