<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Produto extends Model
{
    /** @use HasFactory<\Database\Factories\ProdutoFactory> */
    use HasFactory;

    protected $table = 'produtos';

    /**
     * Só os campos que o usuário pode informar. `saldo` e `ativo` ficam de fora de propósito:
     * mesmo que alguém esqueça a validação, a atribuição em massa não consegue alterá-los.
     * O saldo só muda por movimentação; o ativo, pelas ações de desativar/reativar.
     */
    protected $fillable = [
        'sku',
        'nome',
        'categoria',
        'preco_custo',
        'estoque_minimo',
    ];

    protected function casts(): array
    {
        return [
            'preco_custo' => 'decimal:2',
            'estoque_minimo' => 'integer',
            'saldo' => 'integer',
            'ativo' => 'boolean',
        ];
    }
}
