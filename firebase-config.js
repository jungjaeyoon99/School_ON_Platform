// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyB9IQDwEXU1U3EyXs7fHopqawe7mCJoFqs",
  authDomain: "school-on-platform.firebaseapp.com",
  databaseURL: "https://school-on-platform-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "school-on-platform",
  storageBucket: "school-on-platform.firebasestorage.app",
  messagingSenderId: "226304131238",
  appId: "1:226304131238:web:73825109a21d93e334b467",
  measurementId: "G-F964VLJY90"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
