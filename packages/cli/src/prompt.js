// Terminal pickers for the installer, like create-next-app's: the options come with what reins found already selected,
// so Enter accepts them and the arrow keys change them. No prompts library: Node's readline is enough.
import { emitKeypressEvents } from 'node:readline';

/**
 * @typedef {{ value: string, label: string, hint?: string, selected?: boolean }} Choice
 * @typedef {(question: string, choices: Choice[], options?: { multiple?: boolean }) => Promise<string | string[] | null>} Choose
 *   One value, or the selected values with `multiple`; null when the person cancels (Ctrl+C or Esc).
 */

const useColor = !process.env.NO_COLOR;
const paint = (code) => (text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);
const cyan = paint(36);
const dim = paint(2);
const green = paint(32);
const bold = paint(1);
/** reins' green (the site's), for the banner; a terminal without true color shows the nearest one. */
const brand = paint('1;38;2;63;185;132');

/**
 * A rounded box with centered lines, the installer's header. Each line is [text, style]; widths count the plain
 * text, so color never breaks the border.
 * @param {Array<[string, (text: string) => string]>} lines
 */
export function box(lines) {
  const inner = Math.max(...lines.map(([text]) => text.length)) + 8;
  const border = (text) => dim(text);
  const row = ([text, style]) => {
    const left = Math.floor((inner - text.length) / 2);
    return `  ${border('│')}${' '.repeat(left)}${style(text)}${' '.repeat(inner - text.length - left)}${border('│')}`;
  };
  return [
    '',
    `  ${border(`╭${'─'.repeat(inner)}╮`)}`,
    row(['', (text) => text]),
    ...lines.map(row),
    row(['', (text) => text]),
    `  ${border(`╰${'─'.repeat(inner)}╯`)}`,
    '',
  ].join('\n');
}

/** The styles setup's messages use, so every screen of the installer looks the same. */
export const style = { cyan, dim, green, bold, brand };

/** The header `reins setup` shows before its questions. */
export function setupBanner(version) {
  return box([
    ['reins setup', brand],
    ['Hold the reins of your coding agents.', bold],
    [`v${version} · Enter accepts what reins found`, dim],
  ]);
}

/** What each key does to the picker's state; keys not listed are ignored. */
const KEY_ACTIONS = {
  up: (state) => ({ ...state, cursor: (state.cursor - 1 + state.choices.length) % state.choices.length }),
  down: (state) => ({ ...state, cursor: (state.cursor + 1) % state.choices.length }),
  k: (state) => KEY_ACTIONS.up(state),
  j: (state) => KEY_ACTIONS.down(state),
  space: (state) => {
    if (!state.multiple) return state;
    const selected = new Set(state.selected);
    const value = state.choices[state.cursor].value;
    if (selected.has(value)) selected.delete(value);
    else selected.add(value);
    return { ...state, selected, warning: '' };
  },
};

/** The picker's lines for the current state. */
function render(question, state) {
  const width = Math.max(...state.choices.map((choice) => choice.label.length));
  const help = state.multiple ? '↑↓ move · space select · enter confirm' : '↑↓ move · enter confirm';
  const lines = [`${cyan('?')} ${question} ${dim(`(${help})`)}`];
  state.choices.forEach((choice, index) => {
    const pointer = index === state.cursor ? cyan('❯') : ' ';
    const mark = state.multiple ? (state.selected.has(choice.value) ? green('◉') : '◯') + ' ' : '';
    const label = index === state.cursor ? cyan(choice.label) : choice.label;
    lines.push(`${pointer} ${mark}${label}${choice.hint ? `  ${' '.repeat(width - choice.label.length)}${dim(choice.hint)}` : ''}`);
  });
  if (state.warning) lines.push(paint(33)(state.warning));
  return lines;
}

/** @type {Choose} */
export function terminalChoose(question, choices, { multiple = false } = {}) {
  const { stdin, stdout } = process;
  const firstSelected = choices.findIndex((choice) => choice.selected);
  let state = {
    choices,
    multiple,
    cursor: Math.max(firstSelected, 0),
    selected: new Set(choices.filter((choice) => choice.selected).map((choice) => choice.value)),
    warning: '',
  };
  let drawn = 0;
  const draw = (lines) => {
    if (drawn) stdout.write(`\x1b[${drawn}A\x1b[0J`);
    stdout.write(`${lines.join('\n')}\n`);
    drawn = lines.length;
  };

  return new Promise((resolve) => {
    emitKeypressEvents(stdin);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdout.write('\x1b[?25l');
    const finish = (answer, summary) => {
      stdin.off('keypress', onKey);
      stdin.setRawMode(wasRaw);
      stdin.pause();
      draw([`${summary === null ? dim('✖') : green('✔')} ${question} ${summary === null ? dim('cancelled') : dim('›')} ${summary ?? ''}`.trimEnd()]);
      stdout.write('\x1b[?25h');
      resolve(answer);
    };
    const onKey = (_text, key = {}) => {
      if ((key.ctrl && key.name === 'c') || key.name === 'escape') return finish(null, null);
      if (key.name === 'return') {
        if (!multiple) {
          const choice = state.choices[state.cursor];
          return finish(choice.value, choice.label);
        }
        const values = state.choices.filter((choice) => state.selected.has(choice.value));
        if (!values.length) {
          state = { ...state, warning: 'Select at least one (space).' };
          return draw(render(question, state));
        }
        return finish(values.map((choice) => choice.value), values.map((choice) => choice.label).join(', '));
      }
      const action = KEY_ACTIONS[key.name];
      if (!action) return;
      state = action(state);
      draw(render(question, state));
    };
    stdin.on('keypress', onKey);
    draw(render(question, state));
  });
}
