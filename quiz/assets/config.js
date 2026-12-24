// "Where in the world?" quiz: public browser config. Nothing here is secret.
// Access is enforced by the Firestore rules and the `quiz` Cloud Function, which live
// in cs_stuff/nye_quiz (deploy with `firebase deploy --only firestore,functions:quiz`).
// The host password is a server secret (QUIZ_HOST_PASSWORD) and is never in this repo.

// Same Firebase project as /spotifywrapped and /reparations, but its own database ("quiz").
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCOQVLfUfTn3oAf7USBx6xPKUZymzUovDM',
  authDomain: 'guess-your-wrapped.firebaseapp.com',
  projectId: 'guess-your-wrapped',
  storageBucket: 'guess-your-wrapped.firebasestorage.app',
  messagingSenderId: '47254429244',
  appId: '1:47254429244:web:dc99c912fc6b48baed6d39',
};
export const DATABASE = 'quiz';
export const REGION = 'europe-west2';

// Google Maps browser key. Restricted in Google Cloud to anastasiaahani.com/quiz/* (and
// localhost for testing), to the Maps JavaScript API only, with a low daily quota.
export const MAPS_KEY = 'AIzaSyDpINRDaS3aFtjxtvWshDbkjSjzaD9vhPY';

const params = new URLSearchParams(location.search);
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
// On this computer, use the local Firebase emulators unless ?live is in the address.
export const USE_EMULATORS = LOCAL && !params.has('live');
// Test mode: stand-in maps with no Google calls (only on this computer).
export const FAKE_MAPS = LOCAL && (params.has('fakemaps') || !MAPS_KEY);
