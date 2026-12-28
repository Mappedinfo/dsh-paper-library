import test from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { chooseDefaultLibrary } from '../src/bridge.mjs';

const home = resolve('synthetic-home');
const legacy = join(home, '.local', 'share', 'dsh-paper-library');
const dshHome = join(home, '.dsh-home');
const profileDir = join(dshHome, 'profiles', 'web');

test('Windows default library uses DSH home only when the historical library is absent', () => {
  assert.equal(chooseDefaultLibrary({ platform: 'win32', env: { DSH_HOME: dshHome }, home, legacyExists: false }), join(dshHome, 'paper-library'));
  assert.equal(chooseDefaultLibrary({ platform: 'win32', env: { DSH_PROFILE_DIR: profileDir }, home, legacyExists: false }), join(dshHome, 'paper-library'));
  assert.equal(chooseDefaultLibrary({ platform: 'win32', env: { DSH_HOME: dshHome }, home, legacyExists: true }), legacy);
  assert.equal(chooseDefaultLibrary({ platform: 'win32', env: {}, home, legacyExists: false }), legacy);
});

test('non-Windows default library remains the historical path', () => {
  assert.equal(chooseDefaultLibrary({ platform: 'linux', env: { DSH_HOME: dshHome }, home, legacyExists: false }), legacy);
  assert.equal(chooseDefaultLibrary({ platform: 'darwin', env: { DSH_HOME: dshHome }, home, legacyExists: false }), legacy);
});
