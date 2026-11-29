<?php

namespace App\Services;

use App\Enums\MetodoPagamento;
use App\Enums\StatusPagamento;
use App\Gateway\GatewayPagamento;
use App\Models\Pagamento;

/**
 * A regra de negócio do pagamento: cobrar no gateway e gravar o resultado.
 * Não sabe nada de HTTP nem de idempotência (isso é papel do middleware).
 */
class ProcessarPagamento
{
    // O Laravel entrega aqui o que estiver ligado à interface (hoje, o GatewayFake).
    public function __construct(private GatewayPagamento $gateway) {}

    public function executar(
        string $chave,
        string $pedidoId,
        int $valorCentavos,
        MetodoPagamento $metodo,
    ): Pagamento {
        // Já existe pagamento com essa chave? Acontece ao retomar uma chave travada quando o
        // servidor morreu DEPOIS de gravar o pagamento. Devolve ele: gravar de novo estouraria
        // o UNIQUE da chave_idempotente (500) em todo retry, para sempre.
        if ($existente = Pagamento::where('chave_idempotente', $chave)->first()) {
            return $existente;
        }

        // A MESMA chave vai para o gateway: se precisarmos repetir, ele não cobra duas vezes.
        $resultado = $this->gateway->cobrar($chave, $valorCentavos, $metodo);

        // Aprovado ou recusado, o pagamento é gravado: a recusa também é um registro real.
        return Pagamento::create([
            'chave_idempotente' => $chave,
            'pedido_id' => $pedidoId,
            'valor_centavos' => $valorCentavos,
            'metodo' => $metodo,
            'status' => $resultado->aprovado ? StatusPagamento::Aprovado : StatusPagamento::Recusado,
            'gateway_transacao_id' => $resultado->transacaoId,
            'motivo_recusa' => $resultado->motivoRecusa,
        ]);
    }
}
