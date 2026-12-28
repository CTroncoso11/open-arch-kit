// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { Section } from './InspectorParts';

setupDom();
afterEach(() => useUi.setState({ closedSections: [] }));

const show = (): void => {
  render(
    <fieldset disabled>
      <Section title="Sombra">
        <p>dentro</p>
      </Section>
    </fieldset>,
  );
};

describe('a section of a panel', () => {
  it('closes with its title and stays closed for the next element, also in a file that is only to look at', () => {
    show();
    expect(screen.getByText('dentro')).toBeTruthy();
    fireEvent.click(screen.getByRole('heading', { name: 'Sombra' }));
    expect(screen.queryByText('dentro')).toBeNull();
    cleanup();
    show();
    expect(screen.queryByText('dentro')).toBeNull();
    fireEvent.click(screen.getByRole('heading', { name: 'Sombra' }));
    expect(screen.getByText('dentro')).toBeTruthy();
  });
});
