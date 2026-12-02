import assert from 'node:assert/strict';
import test from 'node:test';
import { trackInputModality } from '../src/services/input-modality.ts';

test('pointer and keyboard input switch focus indicator modality', () => {
  const document = Object.assign(new EventTarget(), { documentElement: { dataset: {} as Record<string, string> } });
  trackInputModality(document as unknown as Document);

  document.dispatchEvent(new Event('pointerdown'));
  assert.equal(document.documentElement.dataset.inputModality, 'pointer');

  const modifiedKey = new Event('keydown');
  Object.assign(modifiedKey, { ctrlKey: true });
  document.dispatchEvent(modifiedKey);
  assert.equal(document.documentElement.dataset.inputModality, 'pointer');

  document.dispatchEvent(new Event('keydown'));
  assert.equal(document.documentElement.dataset.inputModality, 'keyboard');
});
