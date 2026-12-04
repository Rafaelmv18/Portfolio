<?php

namespace Tests\Feature\Banco;

use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Garante que as regras da tabela `produtos` ficam no PRÓPRIO banco (UNIQUE, CHECK),
 * e não só no código PHP. É a última barreira: nem um bug no código consegue gravar
 * um saldo negativo. Por isso os testes gravam direto com DB::table, sem passar pelo model.
 */
class EstruturaProdutosTest extends TestCase
{
    use RefreshDatabase;

    // Códigos SQLSTATE do PostgreSQL. Exigir o código certo evita que o teste passe
    // por outro motivo (ex.: "tabela não existe" também é uma QueryException).
    private const VIOLA_UNIQUE = '23505';
    private const VIOLA_CHECK = '23514';

    public function test_saldo_negativo_e_recusado_pelo_banco(): void
    {
        $this->esperarViolacao(self::VIOLA_CHECK);
        $this->criarProduto(['saldo' => -1]);
    }

    public function test_preco_de_custo_negativo_e_recusado_pelo_banco(): void
    {
        $this->esperarViolacao(self::VIOLA_CHECK);
        $this->criarProduto(['preco_custo' => -1]);
    }

    public function test_estoque_minimo_negativo_e_recusado_pelo_banco(): void
    {
        $this->esperarViolacao(self::VIOLA_CHECK);
        $this->criarProduto(['estoque_minimo' => -1]);
    }

    public function test_o_mesmo_sku_nao_pode_ser_gravado_duas_vezes(): void
    {
        $this->criarProduto(['sku' => 'CAM-AZ-M']);

        $this->esperarViolacao(self::VIOLA_UNIQUE);
        $this->criarProduto(['sku' => 'CAM-AZ-M']);
    }

    private function esperarViolacao(string $sqlstate): void
    {
        $this->expectException(QueryException::class);
        $this->expectExceptionCode($sqlstate);
    }

    private function criarProduto(array $dados = []): void
    {
        static $sequencia = 0;
        $sequencia++;

        DB::table('produtos')->insert(array_merge([
            'sku' => "SKU-{$sequencia}",
            'nome' => 'Camiseta azul M',
            'categoria' => 'Camisetas',
            'preco_custo' => 25.90,
            'estoque_minimo' => 5,
        ], $dados));
    }
}
