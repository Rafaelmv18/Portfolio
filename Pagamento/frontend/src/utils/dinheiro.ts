/**
 * "159,90" → 15990. Aceita vírgula ou ponto nos centavos e ponto como separador de milhar.
 * Faz a conta com os DÍGITOS (e não com float), para 0,07 virar 7 e não 7.000000000000001.
 * Texto inválido → NaN: o frontend não valida, quem valida é o backend (422 com o erro do campo).
 */
export function reaisParaCentavos(texto: string): number {
  let normalizado = texto.trim()
  if (normalizado.includes(',')) {
    normalizado = normalizado.replaceAll('.', '').replace(',', '.') // 1.234,56 → 1234.56
  }

  const partes = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalizado)
  if (!partes) {
    return Number.NaN
  }

  const [, reais, centavos = '0'] = partes
  return Number(reais) * 100 + Number(centavos.padEnd(2, '0'))
}

/** 15990 → "R$ 159,90" */
export function centavosParaReais(centavos: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(centavos / 100)
    .replace(/\s/g, ' ') // o Intl usa um espaço "não separável"; aqui fica o espaço comum
}

/** Mantém os reais e troca os centavos: trocarCentavos("159,90", 2) → "159,02". */
export function trocarCentavos(texto: string, centavos: number): string {
  const atual = reaisParaCentavos(texto)
  const reais = Number.isNaN(atual) ? 100 : Math.floor(atual / 100)
  return `${reais},${String(centavos).padStart(2, '0')}`
}
