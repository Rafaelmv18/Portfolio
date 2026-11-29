<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Como um Pagamento vira JSON. Um lugar só para o formato: o POST e os GETs devolvem
 * exatamente a mesma coisa. (Sem o envelope {"data": ...}: ver AppServiceProvider.)
 *
 * @mixin \App\Models\Pagamento
 */
class PagamentoResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'pedido_id' => $this->pedido_id,
            'valor_centavos' => $this->valor_centavos,
            'metodo' => $this->metodo->value,
            'status' => $this->status->value,
            'gateway_transacao_id' => $this->gateway_transacao_id,
            'motivo_recusa' => $this->motivo_recusa,
        ];
    }
}
