<?php

use App\Http\Controllers\PagamentoController;
use App\Http\Middleware\GarantirIdempotencia;
use Illuminate\Support\Facades\Route;

// Rotas que ALTERAM dados passam pelo middleware de idempotência.
Route::middleware(GarantirIdempotencia::class)->group(function () {
    Route::post('/pagamentos', [PagamentoController::class, 'store']);
});
