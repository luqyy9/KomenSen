import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyDoGhU9XZIBRYLr5RKLbEIVNxrjMS6J-F0',
  authDomain: 'selfduit.firebaseapp.com',
  projectId: 'selfduit',
  storageBucket: 'selfduit.firebasestorage.app',
  messagingSenderId: '72865758557',
  appId: '1:72865758557:web:617b37bcf320fe53ce7cb4',
  measurementId: 'G-RXCVGC41F1',
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export default app;
