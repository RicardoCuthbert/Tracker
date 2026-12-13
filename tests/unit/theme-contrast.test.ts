import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';

// E2: WCAG 2.2 contrast of the token pairs that carry amounts, text and charts, in both themes, read from the CSS itself.
const css = await readFile(new URL('../../src/app/globals.css', import.meta.url), 'utf8');
const block = (start: string) => { const i = css.indexOf(start); return css.slice(i, css.indexOf('}', css.indexOf('{', i))); };
const tokens = (text: string) => Object.fromEntries([...text.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(m => [m[1], m[2]]));
const light = tokens(block(':root {'));
const dark = { ...light, ...tokens(block('@media (prefers-color-scheme: dark)').slice(css.slice(css.indexOf('@media (prefers-color-scheme: dark)')).indexOf(':root'))) };
const luminance = (hex: string) => [0, 2, 4].map(i => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
  .map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

for (const [name, theme] of [['light', light], ['dark', dark]] as const) {
  test(`${name} theme: amounts, text and charts meet WCAG AA`, () => {
    assert.notEqual(theme.surface, undefined);
    if (name === 'dark') assert.notEqual(dark.surface, light.surface, 'dark tokens were parsed');
    const backgrounds = ['canvas', 'surface', 'surface-sunken', 'surface-raised'];
    // Text and exact amounts: 4.5:1 on every surface they can sit on.
    for (const fg of ['ink', 'ink-muted', 'ink-subtle', 'sky', 'money-in', 'danger', 'warning-ink'])
      for (const bg of backgrounds) assert.ok(ratio(theme[fg], theme[bg]) >= 4.5, `${name} --${fg} on --${bg}: ${ratio(theme[fg], theme[bg]).toFixed(2)}`);
    // Category hues label swatches, icons and chart slices; held to the text level so no colour depends on a legend alone.
    for (let i = 1; i <= 8; i++) assert.ok(ratio(theme[`chart-${i}`], theme.surface) >= 4.5, `${name} --chart-${i}: ${ratio(theme[`chart-${i}`], theme.surface).toFixed(2)}`);
    // White text on filled buttons and the dark hero panel.
    for (const bg of ['action', 'danger-strong', 'inverse']) assert.ok(ratio('#ffffff', theme[bg]) >= 4.5, `${name} white on --${bg}`);
    assert.ok(ratio(theme.danger, theme['danger-soft']) >= 4.5 && ratio(theme['warning-ink'], theme['warning-soft']) >= 4.5, `${name} badges`);
    // Lines and graphics (trend lines, input borders, progress): 3:1.
    for (const fg of ['action', 'money-in', 'sky', 'line-strong']) assert.ok(ratio(theme[fg], theme.surface) >= 3, `${name} --${fg} graphic on --surface`);
  });
}
