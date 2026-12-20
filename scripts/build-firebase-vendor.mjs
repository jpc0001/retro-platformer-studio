import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outFile = resolve(rootDir, 'src/vendor/firebase-sdk.js');

mkdirSync(dirname(outFile), { recursive: true });

await esbuild.build({
  stdin: {
    contents: `
      export { initializeApp, getApps } from 'firebase/app';
      export {
        getAuth,
        GoogleAuthProvider,
        signInWithPopup,
        signOut,
        onAuthStateChanged,
      } from 'firebase/auth';
      export {
        getFirestore,
        collection,
        doc,
        getDoc,
        getDocs,
        setDoc,
        deleteDoc,
        query,
        where,
        limit,
        serverTimestamp,
      } from 'firebase/firestore';
    `,
    resolveDir: rootDir,
    loader: 'js',
  },
  bundle: true,
  format: 'esm',
  minify: true,
  platform: 'browser',
  target: ['es2020'],
  outfile: outFile,
});

console.log(`Built Firebase Web SDK bundle -> ${outFile}`);
