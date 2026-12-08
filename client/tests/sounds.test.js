// Suoni delle esclamazioni (parte senza browser): `npm test`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SOUND_CATEGORIES, mergeSoundLists, validateSoundFile, manifestFiles, MAX_SOUND_BYTES
} from '../src/managers/SoundStore.js';

const manifest = JSON.parse(readFileSync(new URL('../public/sounds/sounds.json', import.meta.url)));

test('senza modifiche si usano tutti i suoni originali', () => {
  const lists = mergeSoundLists(manifest);
  for (const category of SOUND_CATEGORIES) {
    const files = manifestFiles(manifest, category.id);
    assert.deepEqual(lists[category.id].map(e => e.file), files, category.id);
    for (const entry of lists[category.id]) {
      assert.equal(entry.source, 'default');
      assert.equal(entry.url, `/sounds/${category.folder}/${entry.file}`);
    }
  }
});

test('originali tolti e suoni del giocatore aggiunti in fondo', () => {
  const customs = [
    { id: 7, category: 'kill', name: 'urlo.mp3', updated: 2 },
    { id: 3, category: 'kill', name: 'aaah.wav', updated: 1 },
    { id: 4, category: 'frust', name: 'uffa.ogg', updated: 1 }
  ];
  const lists = mergeSoundLists(manifest, ['kill/NONNO.WAV', 'byte-low/CANNA.WAV'], customs);
  const kill = lists.kill.map(e => e.name);
  assert.ok(!kill.includes('NONNO.WAV'));
  assert.deepEqual(kill.slice(-2), ['aaah.wav', 'urlo.mp3']);
  assert.ok(!lists['byte-low'].some(e => e.name === 'CANNA.WAV'));
  assert.equal(lists.frust.at(-1).name, 'uffa.ogg');
  // Sostituire un file cambia la chiave: il suono nuovo non si confonde col vecchio
  const again = mergeSoundLists(manifest, [], [{ ...customs[0], updated: 99 }]);
  assert.notEqual(again.kill.at(-1).key, lists.kill.at(-1).key);
});

test('suoni di partenza: 3 varianti per preparazione, lancio e rimbalzo, 1 per passi, tic, tac e botti', () => {
  for (const id of ['poop-prep', 'poop-throw', 'bomb-prep', 'bomb-throw', 'bomb-bounce']) {
    assert.equal(manifestFiles(manifest, id).length, 3, id);
  }
  assert.equal(manifestFiles(manifest, 'walk').length, 1);
  assert.deepEqual(manifestFiles(manifest, 'jump'), ['BOING.WAV']);
  // Sparo del bazooka: i due suoni dati da Aldus, uno a caso
  assert.deepEqual(manifestFiles(manifest, 'bazooka-fire'), ['SPARO1.WAV', 'SPARO2.WAV']);
  assert.equal(manifestFiles(manifest, 'clock-tic').length, 1);
  assert.equal(manifestFiles(manifest, 'boom-bomb').length, 1);
  assert.equal(manifestFiles(manifest, 'boom-dynamite').length, 1);
  // Esplosione del razzo: il suono dato da Aldus
  assert.deepEqual(manifestFiles(manifest, 'boom-rocket'), ['RAZZO.WAV']);
  assert.equal(manifestFiles(manifest, 'boom-cluster').length, 1);
  assert.equal(manifestFiles(manifest, 'boom-bomblet').length, 3);
  assert.equal(manifestFiles(manifest, 'clock-tac').length, 1);
  assert.deepEqual(manifestFiles(manifest, 'gong'), ['GONG.WAV']);
});

test('una categoria può restare vuota', () => {
  const hidden = manifestFiles(manifest, 'frust').map(f => `frust/${f}`);
  assert.deepEqual(mergeSoundLists(manifest, hidden, []).frust, []);
});

test('controllo dei file caricati', () => {
  assert.equal(validateSoundFile({ name: 'ciao.WAV', size: 1000 }), null);
  assert.equal(validateSoundFile({ name: 'voce', size: 1000, type: 'audio/mpeg' }), null);
  assert.match(validateSoundFile({ name: 'foto.png', size: 1000, type: 'image/png' }), /non è un file audio/);
  assert.match(validateSoundFile({ name: 'vuoto.wav', size: 0 }), /vuoto/);
  assert.match(validateSoundFile({ name: 'enorme.mp3', size: MAX_SOUND_BYTES + 1 }), /troppo grande/);
});
