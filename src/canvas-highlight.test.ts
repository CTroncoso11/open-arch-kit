import { describe, expect, it } from 'vitest';
import { highlightHtml } from './canvas.js';

const PAGE = '<html><head></head><body><svg><g data-id="api"></g><g data-path="steps.3"></g></svg></body></html>';

describe('highlightHtml', () => {
  it('outlines elements by data-id and by data-path', () => {
    const html = highlightHtml(PAGE, ['api', 'steps.3'], false);
    expect(html).toContain('[data-id="api"],[data-path="api"]');
    expect(html).toContain('[data-id="steps.3"],[data-path="steps.3"]');
    expect(html).not.toContain('oak-crop');
  });

  it('escapes quotes in references', () => {
    expect(highlightHtml(PAGE, ['a"b'], false)).toContain('[data-id="a\\"b"]');
  });

  it('never lets an id close the style or the script', () => {
    const html = highlightHtml(PAGE, ['</style><script>alert(1)</script>'], true);
    expect(html.match(/<\/style>/g)).toHaveLength(1);
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
  });

  it('keeps the $ of an id, as in the classes of Java', () => {
    const html = highlightHtml(PAGE, ['Order$$Lambda', "a$'b"], true);
    expect(html).toContain('[data-id="Order$$Lambda"]');
    expect(html).toContain(`[data-id="a$'b"]`);
    expect(html).toContain(JSON.stringify(['Order$$Lambda', "a$'b"]));
  });

  it('adds the crop script only when asked', () => {
    const html = highlightHtml(PAGE, ['api'], true);
    expect(html).toContain('oak-crop');
    expect(html).toContain('[data-path="');
  });

  it('leaves the page alone without a selection', () => {
    expect(highlightHtml(PAGE, [], false)).toBe(PAGE);
  });
});
