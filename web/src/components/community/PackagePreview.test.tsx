// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { setupDom } from '../../test/setup-dom';
import { PackagePreview } from './PackagePreview';
import type { PreviewLook } from './preview-render';

const preview = vi.hoisted(() => vi.fn<(copy: PackageCopy, name: string, look: PreviewLook, signal?: AbortSignal) => Promise<string>>());

vi.mock('./preview-render', () => ({ renderPackagePreview: preview }));

setupDom();

const COPY: PackageCopy = { version: 1, order: 1, styles: { '.a': { order: 1, fill: '#fff' } } };

beforeEach(() => {
  preview.mockReset();
  preview.mockResolvedValue('data:image/svg+xml,%3Csvg/%3E');
});

describe('PackagePreview', () => {
  it('draws what the package renderer returns, still or moving as asked', async () => {
    const { rerender } = render(<PackagePreview copy={COPY} name="oak/brand" animated={false} label="Vista previa de Brand" />);
    const image = screen.getByRole('img', { name: 'Vista previa de Brand' });
    expect(image.getAttribute('aria-busy')).toBe('true');
    await waitFor(() => expect(image.querySelector('img')?.getAttribute('src')).toBe('data:image/svg+xml,%3Csvg/%3E'));
    expect(preview).toHaveBeenCalledWith(COPY, 'oak/brand', { animated: false, dark: false }, expect.any(AbortSignal));
    rerender(<PackagePreview copy={COPY} name="oak/brand" animated label="Vista previa de Brand" />);
    await waitFor(() => expect(preview).toHaveBeenCalledWith(COPY, 'oak/brand', { animated: true, dark: false }, expect.any(AbortSignal)));
  });

  it('shows a small error when the drawing fails, without breaking the card', async () => {
    preview.mockRejectedValue(new Error('bad package'));
    render(<PackagePreview copy={COPY} name="oak/brand" animated={false} />);
    expect(await screen.findByText('No se pudo dibujar la vista previa.')).toBeTruthy();
  });
});
