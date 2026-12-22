/**
 * Checks firestore.rules in the Firestore emulator. Not part of `npm test`
 * (needs Java and these tools). From an empty folder:
 *   npm i firebase-tools @firebase/rules-unit-testing firebase
 *   RULES=/path/to/firestore.rules npx firebase emulators:exec --only firestore --project demo-rules "node /path/to/firestore.rules.mjs"
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const req = createRequire(process.cwd() + '/');
const load = async name => import(pathToFileURL(req.resolve(name)).href);
const { initializeTestEnvironment, assertFails, assertSucceeds } = await load('@firebase/rules-unit-testing');
const { doc, collection, addDoc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, query, where, getCountFromServer, Timestamp } = await load('firebase/firestore');

const env = await initializeTestEnvironment({ projectId: 'demo-rules', firestore: { rules: readFileSync(process.env.RULES, 'utf8') } });
const guest = env.unauthenticatedContext().firestore();
const a = env.authenticatedContext('userA').firestore();
const b = env.authenticatedContext('userB').firestore();
const score = extra => ({ examType: 'SSC CGL', score: 8, total: 10, accuracy: 80, timestamp: Timestamp.now(), ...extra });

let failed = 0;
const check = async (name, run) => { try { await run(); console.log('ok   ', name); } catch (e) { failed++; console.log('FAIL ', name, '-', e.message); } };

await check('a signed-in student saves a score', () => assertSucceeds(addDoc(collection(a, 'scores'), score())));
await check('older app versions can still send their own user id', () => assertSucceeds(addDoc(collection(a, 'scores'), score({ userId: 'userA' }))));
await check('nobody can save a score as someone else', () => assertFails(addDoc(collection(a, 'scores'), score({ userId: 'userB' }))));
await check('no score without signing in', () => assertFails(addDoc(collection(guest, 'scores'), score())));
await check('no reading scores without signing in', () => assertFails(getDocs(collection(guest, 'scores'))));
await check('the percentile count still works signed in', () => assertSucceeds(getCountFromServer(query(collection(a, 'scores'), where('examType', '==', 'SSC CGL'), where('accuracy', '<=', 80)))));
for (const [what, bad] of [['above the total', { score: 11 }], ['negative', { score: -1 }], ['with a made-up accuracy', { accuracy: 5 }], ['with an extra field', { note: 'x' }], ['with a huge exam name', { examType: 'x'.repeat(500) }], ['with a text score', { score: '8' }], ['dated years ahead', { timestamp: Timestamp.fromMillis(Date.now() + 1e11) }]])
  await check(`no score ${what}`, () => assertFails(addDoc(collection(a, 'scores'), score(bad))));

await check('a student saves their own paper', () => assertSucceeds(setDoc(doc(a, 'exam_history/p1'), { userId: 'userA', score: 1 })));
await check('and can update it', () => assertSucceeds(updateDoc(doc(a, 'exam_history/p1'), { score: 2 })));
await check('but not hand it to someone else', () => assertFails(updateDoc(doc(a, 'exam_history/p1'), { userId: 'userB' })));
await check('others cannot read it', () => assertFails(getDoc(doc(b, 'exam_history/p1'))));
await check('others cannot delete it', () => assertFails(deleteDoc(doc(b, 'exam_history/p1'))));
await check('the owner lists their papers', () => assertSucceeds(getDocs(query(collection(a, 'exam_history'), where('userId', '==', 'userA')))));
await check('the owner deletes it', () => assertSucceeds(deleteDoc(doc(a, 'exam_history/p1'))));

await check('sync writes the student\'s own state', () => assertSucceeds(setDoc(doc(a, 'users/userA/sync/state'), { ownerUid: 'userA', slots: {}, notes: {} })));
await check('sync reads it back', () => assertSucceeds(getDoc(doc(a, 'users/userA/sync/state'))));
await check('sync cannot touch another account', () => assertFails(setDoc(doc(b, 'users/userA/sync/state'), { ownerUid: 'userB' })));
await check('sync cannot label data as another account\'s', () => assertFails(setDoc(doc(a, 'users/userA/papers/x'), { ownerUid: 'userB' })));
await check('no documents with hundreds of fields', () => assertFails(setDoc(doc(a, 'users/userA/papers/y'), Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`f${i}`, 1])))));

await env.cleanup();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
