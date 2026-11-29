<?php

namespace App\Http\Requests;

use App\Enums\MetodoPagamento;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Regras do corpo de POST /api/pagamentos.
 *
 * O Laravel valida ANTES de entrar no controller: dado inválido nunca chega ao gateway
 * (validar antes de cobrar). Se falhar, responde 422 `DADOS_INVALIDOS` (formato em bootstrap/app.php).
 */
class CriarPagamentoRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'pedido_id' => ['required', 'string', 'max:50'], // 50 = tamanho da coluna
            'valor_centavos' => ['required', 'integer', 'min:1'],
            'metodo' => ['required', Rule::enum(MetodoPagamento::class)],
        ];
    }
}
