// Tests de l'interpreteur bf.js : le processus est lance tel qu'un utilisateur
// le lance (node bf.js <fichier>), on compare octets de sortie et code retour.
// Usage : node --test test/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const bfjs = path.join(root, 'bf.js');

function runFile(file, input = '') {
  return spawnSync(process.execPath, [bfjs, file], { input: Buffer.from(input), timeout: 15000 });
}

// Execute un programme donne en texte : on l'ecrit dans un dossier temporaire.
function runCode(code, input = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-test-'));
  const file = path.join(dir, 'prog.bf');
  try {
    fs.writeFileSync(file, code);
    return runFile(file, input);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const bytes = (...b) => Buffer.from(b);

// ---------------------------------------------------------------
// Exemples fournis : sortie exacte attendue, entree standard comprise
// ---------------------------------------------------------------
const examples = [
  ['hello.bf', '', Buffer.from('Hello World!\n')],
  ['bocalotaku.bf', '', Buffer.from('bocalotaku\n')],
  ['jeremy.bf', '', Buffer.from('J\u00e9r\u00e9my', 'utf8')],
  ['ex01_chiffre7.bf', '', Buffer.from('7')],
  ['ex02_ok.bf', '', Buffer.from('OK')],
  ['ex03_double.bf', 'Z', Buffer.from('ZZ')],
  ['ex03_double.bf', 'a', Buffer.from('aa')],
  ['ex04_somme.bf', '34', Buffer.from('7')],
  ['ex04_somme.bf', '00', Buffer.from('0')],
  ['ex04_somme.bf', '81', Buffer.from('9')],
  ['ex05_pascal.bf', '', Buffer.from('Pascal')],
];
for (const [file, input, expected] of examples) {
  test(`exemple ${file} avec entree ${JSON.stringify(input)}`, () => {
    const res = runFile(path.join(root, file), input);
    assert.equal(res.status, 0, res.stderr.toString());
    assert.deepEqual(res.stdout, expected);
  });
}

// ---------------------------------------------------------------
// Semantique de l'interpreteur
// ---------------------------------------------------------------
test('les caracteres hors des 8 instructions sont des commentaires', () => {
  const res = runCode('Du texte libre : 1 2 3 ; (ceci) {cela} * ne fait rien\n+++.');
  assert.deepEqual(res.stdout, bytes(3));
});

test('boucles imbriquees : 2 * 3 * 2 = 12', () => {
  const res = runCode('++[>+++[>++<-]<-]>>.');
  assert.equal(res.status, 0);
  assert.deepEqual(res.stdout, bytes(12));
});

test('une boucle sur une cellule nulle est sautee', () => {
  const res = runCode('[.]+.');
  assert.deepEqual(res.stdout, bytes(1));
});

test('boucle interne sautee dans une boucle externe', () => {
  // cellule 1 reste a 0 : la boucle interne ne s'execute jamais
  const res = runCode('+++[>[+++++]<-]>.');
  assert.deepEqual(res.stdout, bytes(0));
});

test('debordement de cellule vers le haut : 256 + reviennent a 0', () => {
  const res = runCode('+'.repeat(256) + '.');
  assert.deepEqual(res.stdout, bytes(0));
  assert.deepEqual(runCode('+'.repeat(257) + '.').stdout, bytes(1));
});

test('debordement de cellule vers le bas : 0 - 1 donne 255', () => {
  assert.deepEqual(runCode('-.').stdout, bytes(255));
  assert.deepEqual(runCode('--.').stdout, bytes(254));
});

test('la tete de lecture boucle a gauche de la bande', () => {
  // < depuis la case 0 arrive a la case 29999 ; > revient a la case 0
  const res = runCode('<+.>.');
  assert.deepEqual(res.stdout, bytes(1, 0));
});

test('la tete de lecture boucle a droite de la bande (30000 cases)', () => {
  const res = runCode('+' + '>'.repeat(30000) + '.');
  assert.deepEqual(res.stdout, bytes(1));
  // 29999 deplacements : on est sur la derniere case, encore vierge
  assert.deepEqual(runCode('+' + '>'.repeat(29999) + '.').stdout, bytes(0));
});

test('echo : ,[.,] recopie l\'entree jusqu\'a la fin', () => {
  const res = runCode(',[.,]', 'abc');
  assert.deepEqual(res.stdout, Buffer.from('abc'));
});

test('les octets non ASCII traversent sans alteration', () => {
  const input = Buffer.from('h\u00e9llo \u20ac', 'utf8');
  assert.deepEqual(runCode(',[.,]', input).stdout, input);
});

test('entree vide : la lecture donne 0 et le programme se termine', () => {
  const res = runCode('+++,.', '');
  assert.equal(res.status, 0);
  assert.deepEqual(res.stdout, bytes(0));
});

test('fin d\'entree apres des donnees : lectures suivantes donnent 0', () => {
  const res = runCode(',.,.', 'A');
  assert.deepEqual(res.stdout, bytes(0x41, 0));
});

test('programme vide : aucune sortie, code retour 0', () => {
  const res = runCode('');
  assert.equal(res.status, 0);
  assert.equal(res.stdout.length, 0);
});

// ---------------------------------------------------------------
// Erreurs
// ---------------------------------------------------------------
test('] sans [ : erreur, code retour 1, rien execute', () => {
  const res = runCode('+.]');
  assert.equal(res.status, 1);
  assert.equal(res.stdout.length, 0);
  assert.match(res.stderr.toString(), /\]/);
});

test('[ sans ] : erreur, code retour 1, rien execute', () => {
  const res = runCode('+.[+');
  assert.equal(res.status, 1);
  assert.equal(res.stdout.length, 0);
  assert.match(res.stderr.toString(), /\[/);
});

test('crochets en trop imbriques : [[]', () => {
  assert.equal(runCode('[[]').status, 1);
  assert.equal(runCode('[]]').status, 1);
});

test('sans argument : usage et code retour 1', () => {
  const res = spawnSync(process.execPath, [bfjs], {});
  assert.equal(res.status, 1);
  assert.match(res.stderr.toString(), /Usage/);
});

test('fichier inexistant : code retour non nul', () => {
  const res = runFile(path.join(os.tmpdir(), 'bf-inexistant-xyz.bf'));
  assert.notEqual(res.status, 0);
});
