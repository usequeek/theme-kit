/**
 * Markdown the kit renders today, one string per shape the grammar knows (plus the edge cases its tests pin).
 * `markdown-emitters.test.ts` holds the React emitter to its recorded output for each, and the HTML emitter to the
 * React emitter's markup.
 */
export const MARKDOWN_CORPUS: string[] = [
  '',
  '   ',
  'Plain words.',
  'One line\nand a second line',
  '**Bold** and __bold__, *italic* and _italic_, `code`.',
  '# One\n\n## Two\n\n### Three',
  '### Our Offerings\n- Latest fashion apparel\n- Accessories',
  '## Our Story\nWe hand-pick every piece.',
  '#### Not a heading',
  '- a\n- b\n* c\n+ d',
  '1. first\n2. second\n10. tenth',
  '> quoted\n> and **bold**',
  '---',
  '***',
  '| Size | Chest |\n| --- | :-: |\n| S | 34 |\n| M | **36** |',
  '| not | a table |\nno separator',
  'Read [About](/about) or [Queek](https://usequeek.com/x).',
  'Mail [us](mailto:hi@store.com), call [us](tel:+2348000000000), jump [here](#faq).',
  'Protocol-relative [CDN](//cdn.example.com/a) and relative [page](about).',
  '![A shirt](https://media.usequeek.com/a.jpg)',
  'Escapes: <script>alert(1)</script> & "quotes" \'single\'',
  'Windows\r\nline\r\n\r\nendings',
  'Mixed **bold [link](/x)** stays literal inside',
  'Three\n\n\n\nblank lines',
];
