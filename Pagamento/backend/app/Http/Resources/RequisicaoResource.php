<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Como uma Idempotency-Key vira JSON na consulta GET /api/requisicoes/{chave}.
 * Sempre os mesmos campos: em PROCESSANDO, resposta_http e resposta vêm null.
 *
 * @mixin \App\Models\RequisicaoIdempotente
 */
class RequisicaoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'chave' => $this->chave,
            'status' => $this->status->value,
            'resposta_http' => $this->resposta_http,
            // A resposta guardada como OBJETO JSON (o cast do model já converte), não como texto.
            'resposta' => $this->resposta_corpo,
        ];
    }
}
