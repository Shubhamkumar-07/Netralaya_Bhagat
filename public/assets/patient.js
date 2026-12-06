import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { setupAppointmentTracking } from "./appointment-tracking.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, signOut,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const app = initializeApp({
  apiKey: "AIzaSyCIZbl7PJYbuDnmma3fcnglxTf4ijdFC5g",
  authDomain: "bhagat-netralya.firebaseapp.com",
  projectId: "bhagat-netralya",
  storageBucket: "bhagat-netralya.firebasestorage.app",
  messagingSenderId: "97034449810",
  appId: "1:97034449810:web:8c8691a66aafc66941074b",
  measurementId: "G-K23LGGHQ3M",
});
const auth = getAuth(app);
let firestoreModulePromise;
async function loadFirestore() {
  firestoreModulePromise ??= import("https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js")
    .then(mod => ({ ...mod, db: mod.getFirestore(app) }));
  return firestoreModulePromise;
}

async function writeCustomerToFirestore(user, profile) {
  try {
    const { db, doc, setDoc, serverTimestamp } = await loadFirestore();
    const { name, age, gender, phone, area } = profile;
    await setDoc(doc(db, "customers", user.uid), {
      name: name || user.displayName || "",
      age: Number(age) || age || "",
      gender: gender || "",
      phone: phone || user.phoneNumber || "",
      email: user.email || "",
      ...(area && { area }),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }, { merge: true });
    console.log("Customer recorded in Firestore customers collection:", user.uid);
  } catch (e) {
    console.warn("Client Firestore write warning:", e);
  }
}

async function writeAppointmentToFirestore(id, user, fields) {
  try {
    const { db, doc, setDoc, serverTimestamp } = await loadFirestore();
    const data = typeof fields.entries === "function" ? Object.fromEntries(fields.entries()) : { ...fields };
    delete data.captchaId;
    delete data.captchaAnswer;
    await setDoc(doc(db, "appointments", id), {
      ...data,
      age: Number(data.age) || data.age || "",
      uid: user?.uid || "",
      status: "Requested",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }, { merge: true });
    console.log("Appointment recorded in Firestore appointments collection:", id);
  } catch (e) {
    console.warn("Client Firestore appointment write warning:", e);
  }
}
async function post(path, fields, user) {
  const headers = user ? { Authorization: "Bearer " + await user.getIdToken() } : {};
  const response = await fetch(path, { method: "POST", headers, body: new URLSearchParams(fields) });
  if (!response.ok) {
    const error = new Error(await response.text());
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

export function setupPatientBooking(config, appointment) {
  if (config.analytics) {
    void import("https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js")
      .then(async ({ getAnalytics, isSupported }) => { if (await isSupported()) getAnalytics(app); })
      .catch(() => {});
  }
  const dialogs = Array.from(document.querySelectorAll(".patient-dialog"));
  const signInPrompt = document.querySelector("#booking-sign-in");
  const bookingStatus = document.querySelector("[data-booking-auth-status], #patient-history [role=status]");
  const details = document.querySelector("#patient-details");
  const signOutButton = document.querySelector("[data-patient-signout]");
  const openButtons = document.querySelectorAll("[data-patient-open]");
  const appointmentLinks = document.querySelectorAll("[data-patient-appointments]");
  const tracking = setupAppointmentTracking();
  let profileComplete = false;
  let authenticatedUser = null;
  let busy = false;
  let signupDraft;

  function showBooking() {
    for (const button of openButtons) {
      if (button.closest("dialog")) continue;
      button.hidden = button.dataset.patientOpen === "details"
        ? !authenticatedUser || profileComplete : Boolean(authenticatedUser);
    }
    if (signOutButton) signOutButton.hidden = !authenticatedUser;
    for (const link of appointmentLinks) link.hidden = !authenticatedUser;
    if (!appointment) return;
    const ready = Boolean(authenticatedUser && profileComplete);
    signInPrompt.hidden = Boolean(authenticatedUser);
    appointment.hidden = !ready;
    appointment.querySelector("[type=submit]").disabled = !ready;
    const review = document.querySelector("#appointment-review");
    if (!ready && review.open) review.close();
  }

  function openPatientDialog(dialog) {
    for (const other of dialogs) {
      if (other !== dialog && other.open) other.close();
    }
    const scroll = window.scrollY;
    if (!dialog.open) dialog.showModal();
    window.scrollTo({ top: scroll, behavior: "instant" });
  }

  for (const dialog of dialogs) {
    const form = dialog.querySelector("form");
    const message = dialog.querySelector("[role=status]");
    const image = form.querySelector("[data-captcha-image]");
    const answer = form.elements.captchaAnswer;
    const mode = form.dataset.mode;
    let googleVerifiedUntil = 0;
    let challenge;
    let loadSequence = 0;

    async function refreshChallenge() {
      const sequence = ++loadSequence;
      challenge = null;
      googleVerifiedUntil = 0;
      answer.value = "";
      image.hidden = true;
      const next = await post("/appointments/captcha", {});
      if (sequence !== loadSequence || !dialog.open) return;
      challenge = next.id;
      image.src = next.image;
      image.hidden = false;
    }

    function captchaFields() {
      if (!answer.reportValidity() || !challenge) throw new Error("Answer the CAPTCHA to continue.");
      return { captchaId: challenge, captchaAnswer: answer.value };
    }

    async function run(action) {
      if (busy) return;
      busy = true;
      message.textContent = "";
      try { await action(); }
      catch (error) {
        if (error.code === "auth/popup-blocked") {
          message.textContent = "Allow pop-ups for this website, then click Continue with Google again.";
          return;
        }
        if (error.code) {
          const messages = {
            "auth/unauthorized-domain": "This domain must be authorized in Firebase Authentication.",
            "auth/operation-not-allowed": "This sign-in method is disabled in Firebase.",
            "auth/email-already-in-use": "This email already has an account. Log in instead.",
            "auth/account-exists-with-different-credential": "Log in using the method you originally used for this email.",
            "auth/popup-closed-by-user": "Google sign-in was closed. Try again when you’re ready.",
          };
          message.textContent = messages[error.code] ?? "Sign-in failed. Check your details and try again.";
        } else {
          message.textContent = error.message;
        }
        if (dialog.open) await refreshChallenge().catch(() => {});
      } finally { busy = false; }
    }

    dialog.addEventListener("patient-open", () => {
      message.textContent = "";
      void refreshChallenge().catch(error => { message.textContent = error.message; });
    });
    dialog.addEventListener("close", () => {
      loadSequence += 1;
      challenge = null;
      googleVerifiedUntil = 0;
      form.reset();
    });
    dialog.querySelector("[data-patient-close]").addEventListener("click", () => dialog.close());
    form.querySelector("[data-refresh-captcha]").addEventListener("click", () => void run(refreshChallenge));
    form.querySelector("[data-google-signin]")?.addEventListener("click", () => void run(async () => {
      if (Date.now() >= googleVerifiedUntil) {
        await post("/patients/captcha", captchaFields());
        if (!dialog.open) return;
        googleVerifiedUntil = Date.now() + 5 * 60 * 1000;
        if (navigator.userActivation && !navigator.userActivation.isActive) {
          message.textContent = "CAPTCHA verified. Click Continue with Google again to open sign-in.";
          return;
        }
      }
      await signInWithPopup(auth, new GoogleAuthProvider());
    }));
    form.addEventListener("submit", event => {
      event.preventDefault();
      void run(async () => {
        const proof = captchaFields();
        const fields = Object.fromEntries(new FormData(form));
        const phone = fields.phone?.trim().replace(/[\s()-]/g, "");
        if (phone && !/^(?:\d{10}|\+[1-9]\d{7,14})$/.test(phone)) {
          throw new Error("Enter a 10-digit Indian phone number or include your country code.");
        }
        if (!mode) {
          const user = auth.currentUser;
          if (!user) throw new Error("Log in again to save your profile.");
          await post("/patients/profile", { ...fields, ...proof }, user);
          void writeCustomerToFirestore(user, fields);
          if (user !== auth.currentUser) return;
          profileComplete = true;
          showBooking();
          dialog.close();
          if (appointment) bookingStatus.textContent = "Profile saved. You can now request an appointment.";
          return;
        }
        const { email, password, name, age, gender } = fields;
        if (mode === "signup") {
          const { receipt } = await post("/patients/captcha", { ...proof, signupEmail: email });
          if (!dialog.open) return;
          signupDraft = { email: email.trim().toLowerCase(), name, age, gender, phone, signupReceipt: receipt };
          try { await createUserWithEmailAndPassword(auth, email, password); }
          catch (error) { signupDraft = undefined; throw error; }
        } else {
          await post("/patients/captcha", proof);
          if (dialog.open) await signInWithEmailAndPassword(auth, email, password);
        }
      });
    });

  }

  onAuthStateChanged(auth, async user => {
    const signedInHere = dialogs.some(dialog => dialog.open && dialog !== details);
    authenticatedUser = null;
    profileComplete = false;
    tracking.setUser(null);
    if (appointment) {
      appointment.reset();
      bookingStatus.textContent = "";
    }
    showBooking();
    if (!user) return;
    try {
      const token = await user.getIdTokenResult();
      if (auth.currentUser !== user) return;
      if (!["password", "google.com"].includes(token.signInProvider)) {
        await signOut(auth);
        if (bookingStatus) bookingStatus.textContent = "Log in with Google or your email and password to continue.";
        return;
      }
      authenticatedUser = user;
      tracking.setUser(user);
      const draft = signupDraft?.email === user.email?.toLowerCase() ? signupDraft : undefined;
      signupDraft = undefined;
      let saveError;
      if (draft) {
        try {
          await post("/patients/profile", draft, user);
          void writeCustomerToFirestore(user, draft);
        } catch (error) { saveError = error; }
      }
      const profile = draft && !saveError ? { complete: true } : await post("/patients/profile", {}, user);
      if (auth.currentUser !== user) return;
      profileComplete = profile.complete;
      showBooking();
      if (!profileComplete) {
        const fields = details.querySelector("form").elements;
        fields.name.value = draft?.name ?? user.displayName ?? "";
        fields.phone.value = draft?.phone ?? user.phoneNumber ?? "";
        fields.age.value = draft?.age ?? "";
        fields.gender.value = draft?.gender ?? "";
        openPatientDialog(details);
        details.dispatchEvent(new Event("patient-open"));
        if (saveError) {
          details.querySelector("[role=status]").textContent = saveError.status >= 500
            ? saveError.message
            : "Your account was created. Verify the new CAPTCHA to save your profile.";
        }
      } else if (signedInHere) {
        for (const dialog of dialogs) dialog.close();
      }
    } catch (error) {
      const currentDialog = dialogs.find(dialog => dialog.open);
      const target = currentDialog?.querySelector("[role=status]") ?? bookingStatus;
      if (target) target.textContent = error.message;
    }
  });
  signOutButton?.addEventListener("click", () => {
    void signOut(auth).catch(() => { bookingStatus.textContent = "Could not sign out. Please try again."; });
  });
  return async fields => {
    const user = auth.currentUser;
    if (!user || !profileComplete) throw new Error("Sign in to request an appointment.");
    const receipt = await post("/appointments/request", fields, user);
    void writeAppointmentToFirestore(receipt?.id || fields.get("id"), user, fields);
    if (auth.currentUser === user) tracking.booked({ ...receipt, status: receipt.status ?? "Requested" });
    return receipt;
  };
}
