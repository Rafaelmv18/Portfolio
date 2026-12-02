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

    /** Mensagens em português (as mesmas do CriarPagamentoRequest para o pedido). */
    public function messages(): array
    {
        return [
            'pedido_id.required' => 'Informe o pedido.',
            'pedido_id.string' => 'O pedido deve ser um texto.',
            'pedido_id.max' => 'O pedido deve ter no máximo :max caracteres.',
        ];
    }
}
