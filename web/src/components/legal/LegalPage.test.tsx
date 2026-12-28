// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { COMPLAINTS_ADDRESS } from './contact';
import { LegalPage } from './LegalPage';

setupDom();

describe('LegalPage', () => {
  it('shows the terms and privacy pages as a draft, true to what the code does', () => {
    const { rerender } = render(<LegalPage page="terms" />);
    expect(screen.getByRole('heading', { name: 'Términos de uso' })).toBeTruthy();
    expect(screen.getByRole('note').textContent).toBe('Borrador para revisión legal. Este texto puede cambiar.');
    expect(document.body.textContent).toContain('Google');
    expect(document.body.textContent).toContain('20 paquetes nuevos por día');
    expect(screen.getByRole('link', { name: 'Privacidad' }).getAttribute('href')).toBe('#/legal/privacy');

    rerender(<LegalPage page="privacy" />);
    expect(screen.getByRole('heading', { name: 'Privacidad' })).toBeTruthy();
    const text = document.body.textContent;
    expect(text).toContain('Notion');
    expect(text).toContain('IndexedDB');
    expect(text).toContain('7 días');
    expect(text).toContain('Se van con ella tus diagramas, sesiones, tokens, conexiones y los paquetes que no son públicos');
    expect(text).toContain('dirección IP');
  });

  it('hides the complaints line while the constant is empty, and shows it when there is an address', () => {
    expect(COMPLAINTS_ADDRESS).toBe('');
    const { rerender } = render(<LegalPage page="terms" />);
    expect(screen.queryByText(/Para reclamos/)).toBeNull();
    rerender(<LegalPage page="terms" contact="buzón de reclamos" />);
    expect(screen.getByText('Para reclamos, escribe a buzón de reclamos.')).toBeTruthy();
  });
});
