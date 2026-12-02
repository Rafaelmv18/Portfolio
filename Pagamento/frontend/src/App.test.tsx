import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('mostra o título da demonstração', () => {
    render(<App />)

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pagamentos com idempotência' }),
    ).toBeInTheDocument()
  })
})
