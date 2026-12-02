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
        // Já existe pagamento com essa chave? Acontece em dois casos:
        //   - retomada de chave travada: o servidor morreu DEPOIS de gravar o pagamento;
        //   - a chave expirou e a limpeza apagou: o middleware não a conhece mais (nem o hash).
        // Mesmos dados → é retry: devolve o pagamento (gravar de novo estouraria o UNIQUE).
        // Dados diferentes → é a chave reaproveitada para OUTRO pagamento: recusa, igual ao
        // middleware faz nas primeiras 24h. Devolver o antigo calado enganaria o cliente.
        if ($existente = Pagamento::where('chave_idempotente', $chave)->first()) {
            $camposDiferentes = array_keys(array_filter([
                'pedido_id' => $existente->pedido_id !== $pedidoId,
                'valor_centavos' => $existente->valor_centavos !== $valorCentavos,
                'metodo' => $existente->metodo !== $metodo,
            ]));

            if ($camposDiferentes !== []) {
                throw new ChaveReutilizada($chave, $camposDiferentes);
            }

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
