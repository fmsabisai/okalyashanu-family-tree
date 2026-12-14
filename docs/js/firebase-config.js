// Firebase web config (public by design — access is enforced by firestore.rules)
export const firebaseConfig = {
  apiKey: "AIzaSyBeu1kpzs00jU-noNPb7fvQXFA0cC1UgV4",
  authDomain: "okalyashanu-family-tree.firebaseapp.com",
  projectId: "okalyashanu-family-tree",
  storageBucket: "okalyashanu-family-tree.firebasestorage.app",
  messagingSenderId: "379668037002",
  appId: "1:379668037002:web:9173774ee8e365e00b9c73"
};

// Google Apps Script web app that stores photos privately in the admin's Google Drive.
// Set after deploying apps-script/Code.gs (Deploy > New deployment > Web app).
export const PHOTO_API = "https://script.google.com/macros/s/AKfycbz5pjizRpP-sOSu7CgyEvDTsX3kCqOpwFC15ACJCNHq8RPxcWcOgTjrpSYpaEm2kk-w/exec";
