// Firebase web config for the "guess-your-wrapped" project (Firestore +
// anonymous auth). Set to null for local demo mode.
// The web config is not a secret: access is enforced by Firestore rules,
// which live in cs_stuff/spotify_wrapped/firestore.rules
// (deploy with `firebase deploy --only firestore:rules` from that folder).
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCOQVLfUfTn3oAf7USBx6xPKUZymzUovDM',
  authDomain: 'guess-your-wrapped.firebaseapp.com',
  projectId: 'guess-your-wrapped',
  storageBucket: 'guess-your-wrapped.firebasestorage.app',
  messagingSenderId: '47254429244',
  appId: '1:47254429244:web:dc99c912fc6b48baed6d39',
};

// One Firestore collection per year, so next year's game starts clean.
export const SEASON = 'wrapped2026';

// After this, no new players and no guess changes (results can still go in).
// Mon Nov 30, 2026, 9:00 pm PST. Also enforced in firestore.rules, so keep them in sync.
export const GUESS_DEADLINE = '2026-12-01T05:00:00Z';
