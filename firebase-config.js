
/*
  HEMA Z HUB - Firebase Configuration
  Firebase COMPAT SDK
  Keep this as a classic JavaScript file.
*/

(function () {

  // Check whether Firebase SDK is loaded
  if (!window.firebase) {
    console.error(
      "Firebase SDK did not load. Check your script tags."
    );
    throw new Error("Firebase SDK is unavailable.");
  }

  // Your Firebase Web App Configuration
  const firebaseConfig = {
    apiKey: "AIzaSyDICX6D2GnHvhTKm5fQNYwyT4fcTgtYRF0",
    authDomain: "hemazhubregister.firebaseapp.com",
    projectId: "hemazhubregister",
    storageBucket: "hemazhubregister.firebasestorage.app",
    messagingSenderId: "818988362735",
    appId: "1:818988362735:web:8327a7abe5665723f8641a"
  };

  // Initialize Firebase only once
  if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }

  // Firebase Authentication
  window.hhAuth = firebase.auth();

  // Cloud Firestore Database
  window.hhDb = firebase.firestore();

  // Indian Standard Time
  window.hhIstOffset = "+05:30";

  console.log("HEMA Z HUB Firebase initialized successfully.");

})();
