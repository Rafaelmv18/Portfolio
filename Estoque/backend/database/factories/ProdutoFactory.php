<?php

namespace Database\Factories;

use App\Models\Produto;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * Gera produtos para os testes. A factory consegue preencher `saldo` e `ativo` mesmo
 * fora do $fillable, porque o Laravel desliga a proteção só enquanto ela cria o model.
 *
 * @extends Factory<Produto>
 */
class ProdutoFactory extends Factory
{
    public function definition(): array
    {
        return [
            'sku' => strtoupper($this->faker->unique()->bothify('???-??-##')),
            'nome' => ucfirst($this->faker->words(3, true)),
            'categoria' => $this->faker->randomElement(['Camisetas', 'Bermudas', 'Calçados', 'Meias']),
            'preco_custo' => $this->faker->randomFloat(2, 1, 500),
            'estoque_minimo' => $this->faker->numberBetween(0, 20),
        ];
    }

    /** Produto com saldo já em estoque (até existirem movimentações, só a factory faz isso). */
    public function comSaldo(int $saldo): static
    {
        return $this->state(fn () => ['saldo' => $saldo]);
    }

    public function inativo(): static
    {
        return $this->state(fn () => ['ativo' => false]);
    }
}
