import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { ActionsProvider } from '../actions/catalog';

export const renderWithActions = (node: ReactElement): RenderResult => render(<ActionsProvider>{node}</ActionsProvider>);
