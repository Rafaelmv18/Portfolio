<?php

use App\Http\Controllers\PagamentoController;
use App\Http\Controllers\RequisicaoController;
use App\Http\Middleware\GarantirIdempotencia;
use Illuminate\Support\Facades\Route;

// Rotas que ALTERAM dados passam pelo middleware de idempotência.
Route::middleware(GarantirIdempotencia::class)->group(function () {
    Route::post('/pagamentos', [PagamentoController::class, 'store']);
});

// Rotas de LEITURA ficam FORA: GET já é idempotente por natureza (ler não muda nada).
Route::get('/pagamentos', [PagamentoController::class, 'index']); // ?pedido_id=...
// whereUuid: um id que não é UUID nem chega ao banco (o PostgreSQL daria erro → 500); vira 404.
Route::get('/pagamentos/{pagamento}', [PagamentoController::class, 'show'])->whereUuid('pagamento');
Route::get('/requisicoes/{requisicao}', [RequisicaoController::class, 'show'])->whereUuid('requisicao');
