import { cloudConfigFromEnv } from '../cloud-client.js';

/** Which tools an agent gets: each one is text that it pays for in every request. */
export interface ToolMode {
  /** The diagrams live in the editor of the person, not in files. */
  isOnline: boolean;
  /** One tool for each command of the editor, and also those that repeat another one. */
  hasAll: boolean;
}

export const FEW_TOOLS: ToolMode = { isOnline: false, hasAll: false };

export const toolModeFrom = (env: NodeJS.ProcessEnv): ToolMode => ({
  isOnline: cloudConfigFromEnv(env) !== undefined,
  hasAll: env.OAK_TOOLS?.trim().toLowerCase() === 'all',
});
