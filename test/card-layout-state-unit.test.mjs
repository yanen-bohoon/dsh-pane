import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CardLayoutState } from '../client-src/model/card-layout-state.js';

test('CardLayoutState: starts empty and untouched', () => {
  const layout = new CardLayoutState();

  assert.equal(layout.expandedId, null);
  assert.equal(layout.touched, false);
  assert.equal(layout.isExpanded('card-1'), false);
});

test('CardLayoutState: requestExpand always wins and marks the state touched', () => {
  const layout = new CardLayoutState();

  layout.requestExpand('card-1');

  assert.equal(layout.expandedId, 'card-1');
  assert.equal(layout.touched, true);
  assert.equal(layout.isExpanded('card-1'), true);
});

test('CardLayoutState: automatic selection stops once the user has chosen', () => {
  const layout = new CardLayoutState();

  assert.equal(layout.requestDefault('card-1'), true);
  assert.equal(layout.expandedId, 'card-1');
  assert.equal(layout.touched, false);

  layout.requestExpand('card-2');
  assert.equal(layout.requestDefault('card-3'), false);
  assert.equal(layout.expandedId, 'card-2');
});

test('CardLayoutState: collapsing everything keeps the state touched', () => {
  const layout = new CardLayoutState();
  layout.requestExpand('card-1');

  layout.expandedId = null;

  assert.equal(layout.expandedId, null);
  assert.equal(layout.touched, true);
  assert.equal(layout.requestDefault('card-2'), false, 'the default must not come back after a collapse');
});

test('CardLayoutState: releaseIfExpanded only reacts to the card that is expanded', () => {
  const layout = new CardLayoutState();
  layout.requestExpand('card-1');

  assert.equal(layout.releaseIfExpanded('card-2', 'fallback'), false);
  assert.equal(layout.expandedId, 'card-1');

  assert.equal(layout.releaseIfExpanded('card-1', 'fallback'), true);
  assert.equal(layout.expandedId, 'fallback');
  assert.equal(layout.touched, true);
});

test('CardLayoutState: releasing the last card leaves the state untouched', () => {
  const layout = new CardLayoutState();
  layout.requestExpand('card-1');

  assert.equal(layout.releaseIfExpanded('card-1', null), true);
  assert.equal(layout.expandedId, null);
  assert.equal(layout.touched, false);
});

test('CardLayoutState: empty and non-string ids normalize to null', () => {
  const layout = new CardLayoutState();

  layout.expandedId = '';
  assert.equal(layout.expandedId, null);
  layout.expandedId = 42;
  assert.equal(layout.expandedId, null);
  layout.expandedId = 'card-1';
  assert.equal(layout.expandedId, 'card-1');
  layout.touched = 'yes';
  assert.equal(layout.touched, false);
});
