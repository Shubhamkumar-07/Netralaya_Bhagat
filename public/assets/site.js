"use strict";

const newAppointments = document.querySelector("[data-new-appointments]");
if (newAppointments) {
  const url = new URL(window.location.href);
  url.searchParams.delete("admin");
  history.replaceState(history.state, "", url);
  const dismiss = newAppointments.querySelector("button");
  dismiss.hidden = false;
  dismiss.addEventListener("click", () => newAppointments.remove());
}

const transitionMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
function openEyeTransition() {
  if (transitionMotion.matches) return;
  const eye = document.createElement("div");
  eye.className = "eye-transition";
  eye.setAttribute("aria-hidden", "true");
  eye.innerHTML = '<span class="eye-transition-opening"><i></i></span>';
  document.body.append(eye);
  eye.addEventListener("animationend", event => {
    if (event.target === eye) eye.remove();
  });
}
try {
  const previous = sessionStorage.getItem("eye-navigation");
  sessionStorage.removeItem("eye-navigation");
  if (previous && previous !== location.pathname) openEyeTransition();
  const prefetchedPages = new Set();
  function prefetchPage(link) {
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    const target = new URL(link.href);
    if (target.origin !== location.origin || target.pathname === location.pathname || prefetchedPages.has(target.pathname)) return;
    if (target.pathname.startsWith("/admin-controls") || target.pathname.startsWith("/gallery/media/")) return;
    prefetchedPages.add(target.pathname);
    const hint = document.createElement("link");
    hint.rel = "prefetch";
    hint.href = target.pathname;
    document.head.append(hint);
    if (!["/", "/gallery", "/gallery/"].includes(target.pathname)) {
      void fetch(target.pathname, { credentials: "same-origin" }).catch(() => {});
    }
  }
  document.addEventListener("pointerenter", event => {
    const link = event.target.closest?.("#site-nav a[href], .footer-nav a[href], .actions a[href], .text-link[href]");
    if (link) prefetchPage(link);
  }, { capture: true, passive: true });
  document.addEventListener("touchstart", event => {
    const link = event.target.closest?.("a[href]");
    if (link) prefetchPage(link);
  }, { capture: true, passive: true });
  document.addEventListener("click", event => {
    const link = event.target.closest("a[href]");
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey
        || event.altKey || event.shiftKey || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    const target = new URL(link.href);
    if (target.origin === location.origin && target.pathname !== location.pathname) {
      sessionStorage.setItem("eye-navigation", location.pathname);
    }
  }, { passive: true });
  window.addEventListener("pageshow", event => {
    if (event.persisted) openEyeTransition();
  });
} catch {
  // Navigation continues when session storage is unavailable.
}

const menuButton = document.querySelector(".menu-toggle");
const siteNav = document.querySelector("#site-nav");
const menuCloseButton = siteNav?.querySelector(".menu-close");
if (menuButton && siteNav) {
  function toggleMenu(open) {
    menuButton.setAttribute("aria-expanded", String(open));
    siteNav.classList.toggle("open", open);
  }
  menuButton.addEventListener("click", () => toggleMenu(!siteNav.classList.contains("open")));
  menuCloseButton?.addEventListener("click", () => {
    toggleMenu(false);
    menuButton.focus();
  });
  siteNav.addEventListener("click", (event) => {
    if (event.target.closest("a, button[data-patient-open]")) toggleMenu(false);
  });
  document.addEventListener("click", (event) => {
    if (siteNav.classList.contains("open") && !event.target.closest("#site-nav, .menu-toggle")) {
      toggleMenu(false);
    }
  }, { passive: true });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && siteNav.classList.contains("open")) {
      toggleMenu(false);
      menuButton.focus();
    }
  });
}

const surgeryEmbed = document.querySelector("[data-youtube-surgery]");
if (surgeryEmbed) {
  const initialize = () => new window.YT.Player(surgeryEmbed, {
    events: {
      onReady: ({ target }) => {
        target.mute();
        target.playVideo();
      },
    },
  });
  if (window.YT?.Player) initialize();
  else {
    window.onYouTubeIframeAPIReady = initialize;
    const api = document.createElement("script");
    api.src = "https://www.youtube.com/iframe_api";
    document.head.append(api);
  }
}

const pages = Array.from(document.querySelectorAll("[data-gallery-page]"));
const pageButtons = Array.from(document.querySelectorAll("[data-page]"));
const photos = Array.from(document.querySelectorAll("[data-photo]"));
pageButtons.forEach((button, index) => {
  button.addEventListener("click", () => {
    pages.forEach((page, pageIndex) => { page.hidden = pageIndex !== index; });
    pageButtons.forEach((pageButton, pageIndex) => {
      if (pageIndex === index) pageButton.setAttribute("aria-current", "page");
      else pageButton.removeAttribute("aria-current");
    });
    const start = index * 10 + 1;
    const end = start + pages[index].querySelectorAll("[data-photo]").length - 1;
    document.querySelector(".gallery-status").textContent = `Photos ${start}–${end} of ${photos.length}`;
  });
});

const viewer = document.querySelector(".photo-viewer");
if (viewer) {
  let current = 0;
  const image = viewer.querySelector("img");
  const counter = viewer.querySelector("output");
  function showPhoto(index) {
    current = (index + photos.length) % photos.length;
    image.src = photos[current].href;
    image.alt = photos[current].querySelector("img").alt;
    counter.textContent = `${current + 1} of ${photos.length}`;
  }
  photos.forEach((photo, index) => {
    photo.addEventListener("click", (event) => {
      event.preventDefault();
      showPhoto(index);
      viewer.showModal();
    });
  });
  viewer.querySelector(".photo-close").addEventListener("click", () => viewer.close());
  viewer.querySelectorAll("[data-photo-step]").forEach((button) => {
    button.addEventListener("click", () => showPhoto(current + Number(button.dataset.photoStep)));
  });
  viewer.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft") showPhoto(current - 1);
    if (event.key === "ArrowRight") showPhoto(current + 1);
  });
  viewer.addEventListener("click", (event) => {
    if (event.target === viewer) viewer.close();
  });
}

const appointment = document.querySelector("#appointment-form");
const bookingTotal = document.querySelector("[data-booking-total]");
const formatTotal = new Intl.NumberFormat("en-IN");
let animationStarted = false;
let latestTotal = 50000;
async function refreshBookingTotal() {
  if (!bookingTotal) return;
  try {
    const response = await fetch("/appointments/total");
    if (!response.ok) return;
    const { total } = await response.json();
    if (!Number.isSafeInteger(total) || total < 50000) return;
    latestTotal = Math.max(latestTotal, total);
    if (!animationStarted || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      bookingTotal.textContent = formatTotal.format(latestTotal);
    }
  } catch { /* Keep the most recently displayed total. */ }
}
if (bookingTotal) {
  void refreshBookingTotal();
  window.addEventListener("focus", () => void refreshBookingTotal());
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    animationStarted = true;
    const started = performance.now();
    function frame(now) {
      const progress = Math.min(1, (now - started) / 1150);
      const formatted = formatTotal.format(Math.round(latestTotal * (1 - (1 - progress) ** 3)));
      if (bookingTotal.textContent !== formatted) bookingTotal.textContent = formatted;
      if (progress < 1) requestAnimationFrame(frame);
      else animationStarted = false;
    }
    bookingTotal.textContent = "0";
    requestAnimationFrame(frame);
  }, { threshold: 0.35 });
  observer.observe(bookingTotal);
}

let patientBooking;
if (document.querySelector(".patient-dialog")) {
  patientBooking = Promise.all([
    fetch("/patients/config").then(response => {
      if (!response.ok) throw new Error();
      return response.json();
    }),
    import("/assets/patient.js"),
  ]).then(([config, module]) => module.setupPatientBooking(config, appointment));
  patientBooking.catch(() => {
    const notice = document.querySelector("[data-booking-auth-status], #patient-history [role=status]");
    if (notice) notice.textContent = "Patient sign-in is temporarily unavailable.";
  });
  document.addEventListener("click", event => {
    const trigger = event.target.closest("[data-patient-open]");
    if (!trigger) return;
    const dialog = document.getElementById("patient-" + trigger.dataset.patientOpen);
    const scroll = window.scrollY;
    for (const open of document.querySelectorAll(".patient-dialog[open]")) {
      if (open !== dialog) open.close();
    }
    if (!dialog.open) dialog.showModal();
    window.scrollTo({ top: scroll, behavior: "instant" });
    const status = dialog.querySelector("[role=status]");
    if (status && !status.textContent) status.textContent = "Loading…";
    void patientBooking.then(() => dialog.dispatchEvent(new Event("patient-open")), () => {
      if (status) status.textContent = "Patient sign-in is temporarily unavailable.";
    });
  });
}
if (appointment) {
  const calendar = appointment.elements.date;
  const report = document.querySelector("#appointment-review");
  const preview = report.querySelector("textarea");
  const status = report.querySelector("[role='status']");
  const phone = appointment.elements.phone;
  const send = document.querySelector("#send-appointment");
  const captcha = report.querySelector("[name=captchaAnswer]");
  const closeReview = document.querySelector("#close-appointment-review");
  const captchaPrompt = document.querySelector("#appointment-captcha-prompt");
  const captchaImage = document.querySelector("#appointment-captcha-image");
  let captchaId;
  let requestId;
  let captchaSequence = 0;
  let sending = false;
  async function loadCaptcha(id) {
    const sequence = ++captchaSequence;
    captchaId = undefined;
    captcha.value = "";
    captcha.disabled = true;
    send.disabled = true;
    captchaImage.hidden = true;
    captchaPrompt.textContent = "Loading CAPTCHA…";
    try {
      const response = await fetch("/appointments/captcha", { method: "POST" });
      if (!response.ok) throw new Error();
      const challenge = await response.json();
      if (requestId !== id || sequence !== captchaSequence || !report.open) return;
      captchaId = challenge.id;
      captchaImage.src = challenge.image;
      captchaImage.hidden = false;
      captchaPrompt.textContent = "Enter the five digits in the image";
      captcha.disabled = false;
      send.disabled = false;
    } catch {
      if (requestId !== id || sequence !== captchaSequence || !report.open) return;
      captchaPrompt.textContent = "CAPTCHA unavailable";
      status.textContent = "Could not load the CAPTCHA. Close this review and open it again to retry.";
    }
  }
  const calendarFormat = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const labelFormat = new Intl.DateTimeFormat("en-IN", {
    timeZone: "UTC", weekday: "short", day: "numeric", month: "short", year: "numeric",
  });
  function refreshCalendar() {
    const parts = Object.fromEntries(calendarFormat.formatToParts(new Date()).map(({type, value}) => [type, value]));
    const today = `${parts.year}-${parts.month}-${parts.day}`;
    if (calendar.dataset.today === today) return;
    const previousValue = calendar.value;
    calendar.length = 1;
    const day = new Date(`${today}T00:00:00Z`);
    for (let offset = 0; offset < 7; offset += 1) {
      const sunday = day.getUTCDay() === 0 ? " · by appointment only" : "";
      calendar.add(new Option(labelFormat.format(day) + sunday, day.toISOString().slice(0, 10)));
      day.setUTCDate(day.getUTCDate() + 1);
    }
    calendar.value = Array.from(calendar.options).some((option) => option.value === previousValue) ? previousValue : "";
    calendar.dataset.today = today;
  }
  refreshCalendar();
  calendar.addEventListener("focus", refreshCalendar);
  phone.addEventListener("input", () => phone.setCustomValidity(""));
  appointment.addEventListener("submit", (event) => {
    event.preventDefault();
    refreshCalendar();
    if (!appointment.reportValidity()) return;
    const values = new FormData(appointment);
    if (!/^\+?[0-9 ().-]+$/.test(phone.value) || !/^\d{10,15}$/.test(phone.value.replace(/\D/g, ""))) {
      phone.setCustomValidity("Enter a phone number with 10 to 15 digits.");
      phone.reportValidity();
      return;
    }
    const concern = values.get("concern").trim();
    requestId ??= crypto.randomUUID();
    const dateLabel = labelFormat.format(new Date(`${values.get("date")}T00:00:00Z`));
    preview.value = [
      "Hello Bhagat Netralaya, I would like to request an appointment.",
      `Patient: ${values.get("name").trim()}`,
      `Age: ${values.get("age")}`,
      `Gender: ${values.get("gender")}`,
      `Phone: ${values.get("phone").trim()}`,
      `Preferred date: ${dateLabel}`,
      `Preferred time (IST): ${values.get("time")}`,
      ...(concern ? [`Main concern: ${concern}`] : []),
    ].join("\n");
    status.textContent = "";
    report.showModal();
    void loadCaptcha(requestId);
  });
  appointment.addEventListener("input", () => { requestId = undefined; });
  appointment.addEventListener("reset", () => { requestId = undefined; });
  closeReview.addEventListener("click", () => report.close());
  report.addEventListener("cancel", event => {
    if (sending) event.preventDefault();
  });
  report.addEventListener("close", () => {
    captchaSequence += 1;
    captchaId = undefined;
    captcha.value = "";
    captcha.disabled = true;
    preview.value = "";
  });
  captcha.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) send.click();
  });
  send.addEventListener("click", async () => {
    const id = requestId;
    if (sending || !id || !captchaId || !captcha.reportValidity()) return;
    const fields = new FormData(appointment);
    const body = new URLSearchParams({ id, captchaId, captchaAnswer: captcha.value });
    for (const key of ["name", "age", "gender", "phone", "date", "time", "concern"]) body.set(key, fields.get(key));
    sending = true;
    send.disabled = true;
    closeReview.disabled = true;
    status.textContent = "Sending your request…";
    try {
      await (await patientBooking)(body);
      void refreshBookingTotal();
      if (requestId === id) {
        requestId = undefined;
        appointment.reset();
        report.close();
      }
    } catch (error) {
      if (requestId === id) {
        status.textContent = error.message || "Unable to send your request. Please try again.";
        await loadCaptcha(id);
      }
    } finally {
      sending = false;
      closeReview.disabled = false;
    }
  });
  document.querySelector("#copy-request").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(preview.value);
      status.textContent = "Request copied.";
    } catch {
      preview.focus();
      preview.select();
      status.textContent = "The request is selected. Use your device’s Copy command.";
    }
  });
}

document.querySelectorAll(".message-form").forEach((form) => {
  form.querySelector("[type=submit]").disabled = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const body = `Name: ${values.get("name").trim()}\nEmail: ${values.get("email").trim()}\n\n${values.get("message").trim()}`;
    const subject = encodeURIComponent("Message for Bhagat Netralaya");
    const draft = `mailto:bhagatnetralaya@gmail.com?subject=${subject}&body=${encodeURIComponent(body)}`;
    form.querySelector("[role='status']").textContent = "If your email app opens, review the draft and send it there.";
    window.location.href = draft;
  });
});
