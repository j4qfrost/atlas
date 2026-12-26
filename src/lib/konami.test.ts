import { expect, it, vi } from 'vitest';
import { konami } from './konami';

const sequence = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a'
];

function setup() {
  const launch = vi.fn();
  const handle = konami(launch);
  const press = (key: string, init: KeyboardEventInit = {}, target = document.body) => {
    const event = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
    target.addEventListener('keydown', handle, { once: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  };
  return { launch, press };
}

it('launches once on completion, including overlapping prefixes and uppercase letters', () => {
  const { launch, press } = setup();
  press('ArrowUp');
  for (const key of sequence.slice(0, -2)) press(key);
  press('B');
  expect(launch).not.toHaveBeenCalled();
  press('A');
  press('a');
  expect(launch).toHaveBeenCalledTimes(1);
});

it('does not activate in fields, editable descendants, or on shortcuts or held keys', () => {
  const { launch, press } = setup();
  const editor = document.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  const span = editor.appendChild(document.createElement('span'));
  for (const target of [
    span,
    ...['input', 'textarea', 'select'].map((tag) => document.createElement(tag))
  ]) {
    for (const key of sequence) press(key, {}, target);
  }
  for (const init of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { isComposing: true },
    { repeat: true }
  ]) {
    for (const key of sequence.slice(0, -1)) press(key);
    press('a', init);
  }
  for (const key of [...sequence.slice(0, -1), 'x', 'a']) press(key);
  expect(launch).not.toHaveBeenCalled();
});
