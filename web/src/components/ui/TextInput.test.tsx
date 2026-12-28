// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { setupDom } from '../../test/setup-dom';
import { TextInput } from './TextInput';

setupDom();

let remote: (next: string) => void = () => undefined;

/** A store value that the field commits to live and that someone else can also change. */
function Shared({ mode }: { mode?: 'live' | 'blur' }) {
  const [value, setValue] = useState('Solicitud');
  remote = setValue;
  return (
    <>
      <TextInput aria-label="Texto" value={value} onCommit={setValue} mode={mode} />
      <output>{value}</output>
    </>
  );
}

describe('TextInput', () => {
  it('con foco y sin cambios propios, adopta el cambio de otra persona y el siguiente tecleo parte de él', async () => {
    const user = userEvent.setup();
    render(<Shared />);
    const field = screen.getByRole('textbox', { name: 'Texto' });
    await user.click(field);
    await user.type(field, ' A');
    expect(screen.getByRole('status').textContent).toBe('Solicitud A');
    await user.click(field);
    remote('Solicitud A de Beto');
    expect(await screen.findByDisplayValue('Solicitud A de Beto')).toBe(field);
    await user.type(field, 'X');
    expect(screen.getByRole('status').textContent).toBe('Solicitud A de BetoX');
  });

  it('en modo blur conserva lo que la persona escribió aunque el valor cambie', async () => {
    const user = userEvent.setup();
    render(<Shared mode="blur" />);
    const field = screen.getByRole('textbox', { name: 'Texto' });
    await user.click(field);
    await user.type(field, ' mía');
    remote('Otra');
    expect(field).toHaveProperty('value', 'Solicitud mía');
    await user.tab();
    expect(screen.getByRole('status').textContent).toBe('Solicitud mía');
  });

  it('en modo blur, Esc deshace lo escrito y no lo guarda', async () => {
    const user = userEvent.setup();
    render(<Shared mode="blur" />);
    const field = screen.getByRole('textbox', { name: 'Texto' });
    await user.click(field);
    await user.type(field, ' nueva{Escape}');
    expect(screen.getByRole('status').textContent).toBe('Solicitud');
    expect(field).toHaveProperty('value', 'Solicitud');
  });
});
