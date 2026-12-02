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

    /**
     * Mensagens em português, escritas para quem está pagando: o frontend mostra cada uma junto
     * do campo. (Aqui, e não num arquivo de tradução: não depende do APP_LOCALE de cada ambiente.)
     */
    public function messages(): array
    {
        return [
            'pedido_id.required' => 'Informe o pedido.',
            'pedido_id.string' => 'O pedido deve ser um texto.',
            'pedido_id.max' => 'O pedido deve ter no máximo :max caracteres.',
            'valor_centavos.required' => 'O valor é obrigatório.',
            'valor_centavos.integer' => 'O valor deve ser um número inteiro de centavos.',
            // min:1 é 1 CENTAVO: para quem paga, em reais.
            'valor_centavos.min' => 'O valor deve ser de pelo menos R$ 0,01.',
            'metodo.required' => 'Escolha o método de pagamento.',
            'metodo.enum' => 'Escolha um método válido: PIX, cartão ou boleto.',
        ];
    }
}
