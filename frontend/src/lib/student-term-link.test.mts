import assert from 'node:assert/strict';
import test from 'node:test';

import { studentTermLink } from './student-term-link.ts';

const id = '12345678-1234-1234-abcd-123456789abc';
const path = `/student/packages/${id}/terms/${id}`;

test('accepts an exact student package term URL', () => {
  assert.equal(studentTermLink(path), path);
});

test('rejects external, incomplete and unrelated notification targets', () => {
  for (const value of [null, undefined, {}, '//example.org' + path, 'https://example.org' + path,
    path + '/..', path + '?next=/', path.replace(id, 'other'), path.replace('student', 'admin')]) {
    assert.equal(studentTermLink(value), null);
  }
});
