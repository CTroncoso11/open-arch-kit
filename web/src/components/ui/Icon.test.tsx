// @vitest-environment jsdom
import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { panelDataUrl, resetPanelDataCache } from '../../api/client';
import { useUi } from '../../store/ui';
import { notFound, setupDom, stubFetch } from '../../test/setup-dom';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { IconSprite } from './Icon';

setupDom();

beforeEach(() => {
  resetPanelDataCache();
  useUi.setState({ toast: undefined, toastTone: 'info' });
});

describe('IconSprite', () => {
  it('mounts the sprite from its static file', async () => {
    const calls = stubFetch(() => new Response('<svg><symbol id="a"/></svg>'));
    const { container } = render(<IconSprite />);
    await waitFor(() => expect(container.innerHTML).toContain('<symbol id="a"'));
    expect(calls.map((call) => call.url)).toEqual([panelDataUrl('sprite.svg')]);
  });

  it('shows the new version notice when the sprite file is gone', async () => {
    stubFetch(() => notFound());
    render(<IconSprite />);
    await waitFor(() => expect(useUi.getState().toast).toBe(panelTexts().preview.newVersion));
  });
});
