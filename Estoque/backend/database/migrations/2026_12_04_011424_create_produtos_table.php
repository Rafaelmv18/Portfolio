<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('produtos', function (Blueprint $table) {
            $table->id();
            $table->string('sku', 50)->unique();
            $table->string('nome', 255);
            $table->string('categoria', 100)->nullable();
            // numeric, e não float: dinheiro não pode acumular erro de arredondamento.
            $table->decimal('preco_custo', 12, 2);
            $table->integer('estoque_minimo');
            // O saldo vive aqui (e não só como soma das movimentações): leitura barata e um
            // único ponto de disputa, a linha do produto, que a fatia de concorrência vai proteger.
            $table->integer('saldo')->default(0);
            $table->boolean('ativo')->default(true);
            $table->timestamps();
        });

        // Regras no próprio banco: a última barreira, mesmo que um bug no código tente gravar.
        DB::statement('ALTER TABLE produtos ADD CONSTRAINT produtos_preco_custo_check CHECK (preco_custo >= 0)');
        DB::statement('ALTER TABLE produtos ADD CONSTRAINT produtos_estoque_minimo_check CHECK (estoque_minimo >= 0)');
        DB::statement('ALTER TABLE produtos ADD CONSTRAINT produtos_saldo_check CHECK (saldo >= 0)');
    }

    public function down(): void
    {
        Schema::dropIfExists('produtos');
    }
};
