// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { CONTACT_ADDRESS } from './contact';
import { LegalPage } from './LegalPage';

setupDom();

describe('LegalPage', () => {
  it('shows the terms and privacy pages true to what the code does', () => {
    const { rerender } = render(<LegalPage page="terms" />);
    expect(screen.getByRole('heading', { name: 'Términos de uso' })).toBeTruthy();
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

  it.each(['terms', 'privacy'] as const)('says since when the %s page is in force and where to write', (page) => {
    render(<LegalPage page={page} />);
    expect(screen.getByText('Vigente desde el 28 de diciembre de 2026.')).toBeTruthy();
    expect(screen.getByRole('link', { name: CONTACT_ADDRESS }).getAttribute('href')).toBe(`mailto:${CONTACT_ADDRESS}`);
    expect(document.body.textContent).not.toContain('orrador');
  });
});
