#!/usr/bin/env node
import { speakUsually } from './i18n/request-lang.js';

// The names of the shapes are read when their module loads, and a bundle does not keep the order of its imports: so the rest loads after.
speakUsually('en');
await import('./mcp/serve.js');
