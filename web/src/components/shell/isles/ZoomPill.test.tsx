// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCanvas } from '../../../store/canvas';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { ActionMenu } from '../../ui/ActionMenu';
import { ActionsProvider, useActions } from '../actions/catalog';
import { ZoomPill } from './ZoomPill';

setupDom();

const { requestZoom, requestFit } = useCanvas.getState();

afterEach(() => useCanvas.setState({ zoom: 1, requestZoom, requestFit }));

const show = (width: number) => {
  useUi.setState({ viewport: width, viewportHeight: 900 });
  return render(
    <ActionsProvider>
      <ZoomPill />
    </ActionsProvider>,
  );
};

const names = (): (string | null)[] => screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'));

describe('ZoomPill', () => {
  it('has find, out, the number, in and fit on a desktop', () => {
    show(1440);
    expect(names()).toEqual(['Buscar en el diagrama', 'Alejar', 'Tamaño real (1)', 'Acercar', 'Ajustar a la vista (F)']);
  });

  it('keeps the number and fit on a phone', () => {
    show(390);
    expect(names()).toEqual(['Tamaño real (1)', 'Ajustar a la vista (F)']);
  });

  it('shows the zoom now and goes back to the real size', async () => {
    const zoomTo = vi.fn();
    const fit = vi.fn();
    useCanvas.setState({ requestZoom: zoomTo, requestFit: fit });
    show(1440);
    act(() => useCanvas.setState({ zoom: 0.5 }));
    const number = screen.getByRole('button', { name: 'Tamaño real (1)' });
    expect(number.textContent).toBe('50%');
    await userEvent.click(number);
    expect(zoomTo).toHaveBeenLastCalledWith(2);
    await userEvent.click(screen.getByRole('button', { name: 'Alejar' }));
    expect(zoomTo).toHaveBeenLastCalledWith(0.8);
    await userEvent.click(screen.getByRole('button', { name: 'Acercar' }));
    expect(zoomTo).toHaveBeenLastCalledWith(1.25);
    await userEvent.click(screen.getByRole('button', { name: 'Ajustar a la vista (F)' }));
    expect(fit).toHaveBeenCalled();
  });
});

function PageViewMenu() {
  return <ActionMenu label="view" origin="bottom" entries={[useActions().pageview]} onClose={() => undefined} />;
}

describe('the page view', () => {
  it('switches the free canvas and the page', async () => {
    useUi.setState({ pageView: false });
    render(
      <ActionsProvider>
        <PageViewMenu />
      </ActionsProvider>,
    );
    const item = screen.getByRole('menuitemcheckbox');
    expect(item.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(item);
    expect(useUi.getState().pageView).toBe(true);
    expect(item.getAttribute('aria-checked')).toBe('true');
  });
});
