// Firebase web config. Same project as /spotifywrapped ("guess-your-wrapped"),
// its own collection. Not a secret: access is enforced by Firestore rules,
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

// One collection per cook-off. The rules name it too, so change both together.
export const COLLECTION = 'reparations2026';
export const DEFAULT_TITLE = 'The Great Reparations Cook-Off';
