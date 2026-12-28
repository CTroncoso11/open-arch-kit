import { describe, expect, it } from 'vitest';
import { pasteText, pictureLine } from './sites';

describe('pasteText', () => {
  it('escapes the address and the title of the iframe for another site, keeping brackets and line breaks', () => {
    const title = 'Plan "A" <B> & [C]\nD';
    const url = 'https://oak.test/e/token?a=1&b="2"';
    expect(pasteText('web', url, title)).toBe(
      `<iframe src="https://oak.test/e/token?a=1&amp;b=&quot;2&quot;" title="Plan &quot;A&quot; &lt;B&gt; &amp; [C]\nD" width="100%" height="420" style="border:0" loading="lazy" allowfullscreen></iframe>`,
    );
  });

  it('leaves the address as it is for the places that only take a link', () => {
    const url = 'https://oak.test/e/token?a=1&b="2"';
    expect(pasteText('notion', url, 'Plan "A" <B> & [C]\nD')).toBe(url);
  });
});

describe('pictureLine', () => {
  it('escapes the brackets and flattens the line breaks of the alt text', () => {
    const title = 'Plan "A" <B> & [C]\nD';
    expect(pictureLine(title)).toBe('![Plan "A" <B> & \\[C\\] D](plan-a-b-c-d.svg)');
  });
});
