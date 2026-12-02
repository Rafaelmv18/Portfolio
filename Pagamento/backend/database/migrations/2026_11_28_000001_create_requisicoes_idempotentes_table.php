<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Uma linha por Idempotency-Key recebida. A chave é a PK: o PostgreSQL não deixa
 * gravar a mesma chave duas vezes, e é isso que impede a cobrança dupla.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('requisicoes_idempotentes', function (Blueprint $table) {
            $table->uuid('chave')->primary();
            $table->string('endpoint', 100);
            $table->char('hash_corpo', 64);              // SHA-256 do corpo, em hexadecimal
            $table->string('status', 20);
            $table->smallInteger('resposta_http')->nullable();
            // json, e NÃO jsonb: o jsonb guarda uma versão binária e, ao devolver, REORDENA as chaves
            // e muda os espaços. A idempotência promete devolver a resposta IDÊNTICA à primeira, e o
            // json guarda o texto exatamente como foi gerado. (Não consultamos dentro dessa coluna,
            // então não perdemos nada do jsonb.)
            $table->json('resposta_corpo')->nullable();
            $table->timestampTz('criado_em')->useCurrent();
            $table->timestampTz('atualizado_em')->useCurrent();
            // Índice: a limpeza agendada faz "WHERE expira_em < now()"; sem ele, leria a tabela inteira.
            $table->timestampTz('expira_em')->default(DB::raw("now() + interval '24 hours'"))->index();
        });

        DB::statement("ALTER TABLE requisicoes_idempotentes ADD CONSTRAINT requisicoes_status_valido
            CHECK (status IN ('PROCESSANDO', 'CONCLUIDO', 'FALHOU'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('requisicoes_idempotentes');
    }
};
