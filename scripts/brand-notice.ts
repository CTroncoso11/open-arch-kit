import type { SimpleIcon } from 'simple-icons';
import { brandMap } from 'oak-format/engine/platform/node-icons.js';

/** Read at the source on 2026-12-25: Simple Icons still names an older licence, or another one, for these two. */
const CORRECTED: Readonly<Record<string, SimpleIcon['license']>> = {
  misskey: { type: 'CC-BY-SA-4.0', url: 'https://misskey-hub.net/en/brand-assets/' },
  robotframework: { type: 'CC-BY-SA-4.0', url: 'https://github.com/robotframework/visual-identity/blob/fadf8cda9f79ea31987a214f0047cca9626327b7/README.rst' },
};
/** The page that Simple Icons names does not answer. */
const MOVED: Readonly<Record<string, string>> = { webpack: 'https://trademark-policy.openjsf.org/' };
/** Read at the source on 2026-12-25: their owners do not want other colours for the logo. */
const ONLY_THEIR_COLOURS = ['fedora', 'flux', 'harbor', 'kedro', 'keycloak', 'webpack'];

type OwnLicence = SimpleIcon & Required<Pick<SimpleIcon, 'license'>>;
const hasOwnLicence = (icon: SimpleIcon): icon is OwnLicence => icon.license !== undefined && icon.license.type !== 'CC0-1.0';

const row = ({ slug, title, source, license }: OwnLicence): string =>
  `| \`si:${slug}\` | ${title} | [${license.type === 'custom' ? 'terms of its owner' : license.type}](${MOVED[slug] ?? ('url' in license ? license.url : `https://spdx.org/licenses/${license.type}`)}) | <${source}> |`;

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const BSD = `Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following
conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
   disclaimer.
2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided with the distribution.
3. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products
   derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF
USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED
OF THE POSSIBILITY OF SUCH DAMAGE.`;

const quoted = (text: string): string => text.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n');

/** What `notices/icons/si.md` says of the brand icons that Oak carries. */
export function brandNotice(version: string): string {
  const icons = [...brandMap().values()].map((icon): SimpleIcon => Object.assign({}, icon, CORRECTED[icon.slug] && { license: CORRECTED[icon.slug] }));
  const own = icons.filter(hasOwnLicence).sort((a, b) => a.slug.localeCompare(b.slug, 'en'));
  return `# Brand icons

The ${icons.length} icons that begin with \`si:\`. They come from [Simple Icons](https://github.com/simple-icons/simple-icons) ${version}.

The project is CC0-1.0, but that does not cover every icon. For ${own.length} of them it names another licence, and they are all below.
For an icon that is not below it names none, or CC0-1.0. That does not mean that its owner has no terms: Simple Icons is still
adding this information. The names and the logos are trademarks of their owners.

These are not the original files: Simple Icons drew each logo again in one colour, in a square of 24 by 24, and Oak can change
that colour. Some of them also have a version in the colours of the brand, from [Logos](https://github.com/gilbarbara/logos),
and the list below counts for that version too.

If you publish a diagram with one of the icons below, its licence is also for you: most of them ask you to name the brand and
the licence. The owners of ${ONLY_THEIR_COLOURS.map((slug) => `\`si:${slug}\``).join(', ')} do not want their logo in other colours: use
\`iconColor brand\` with them, and read their terms before you use them to sell something.

## Icons with a licence of their own

| Icon | Brand | Licence | Where it comes from |
|---|---|---|---|
${own.map(row).join('\n')}

## The text of two of these licences

The owner of the copyright of each icon is the project of its row.

MIT:

${quoted(MIT)}

BSD-3-Clause:

${quoted(BSD)}
`;
}
