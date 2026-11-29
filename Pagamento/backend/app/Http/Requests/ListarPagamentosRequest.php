<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * Regras da busca GET /api/pagamentos?pedido_id=...
 *
 * `pedido_id` é obrigatório: ninguém lista TODOS os pagamentos de uma vez.
 * Se faltar, responde 422 `DADOS_INVALIDOS` (formato em bootstrap/app.php).
 */
class ListarPagamentosRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'pedido_id' => ['required', 'string', 'max:50'], // 50 = tamanho da coluna
        ];
    }
}
