const appointmentMessages = {
  Requested: "Waiting for confirmation from the clinic.",
  Confirmed: "Your appointment has been confirmed.",
  Rejected: "The clinic declined your appointment request.",
  Cancelled: "Your appointment has been cancelled.",
  Completed: "Your appointment has been completed.",
};

const readableDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

export function setupAppointmentTracking() {
  const tracker = document.getElementById("booking-tracker");
  const history = document.getElementById("patient-history");
  if (!tracker && !history) return { setUser() {}, booked() {} };

  const historyStatus = history?.querySelector("[role=status]");
  const historyList = history?.querySelector("ul");
  let user;
  let latest;
  let records;
  let loaded = false;
  let controller;

  function showLatest(appointment) {
    latest = appointment;
    if (!tracker) return;
    tracker.hidden = !appointment;
    tracker.querySelector(".booking-hourglass").hidden = appointment?.status !== "Requested";
    const message = tracker.querySelector("[data-booking-message]");
    const text = appointment ? appointmentMessages[appointment.status] ?? appointment.status : "";
    if (message.textContent !== text) message.textContent = text;
    tracker.querySelector("[data-booking-reference]").textContent = appointment ? `Reference ${appointment.id}` : "";
  }

  function showHistory(appointments) {
    if (JSON.stringify(records) === JSON.stringify(appointments)) return;
    const updates = new Map(records?.map(record => [record.id, record.status]));
    const changed = appointments.find(record => updates.has(record.id) && updates.get(record.id) !== record.status);
    records = appointments;
    historyList.replaceChildren(...appointments.map(record => {
      const item = document.createElement("li");
      const title = document.createElement("h2");
      title.textContent = record.name;
      const slot = document.createElement("p");
      const date = new Date(`${record.date}T00:00:00Z`);
      slot.textContent = `${Number.isNaN(+date) ? record.date : readableDate.format(date)} · ${record.time} IST`;
      const status = document.createElement("p");
      status.className = "appointment-history-status";
      if (record.status === "Requested") {
        const timer = document.createElement("span");
        timer.className = "booking-hourglass";
        timer.setAttribute("aria-hidden", "true");
        timer.textContent = "⌛";
        status.append(timer);
      }
      status.append(appointmentMessages[record.status] ?? record.status);
      const reference = document.createElement("p");
      reference.className = "form-note";
      reference.textContent = `Reference ${record.id}`;
      item.append(title, slot, status, reference);
      return item;
    }));
    historyList.hidden = appointments.length === 0;
    historyStatus.textContent = changed ? appointmentMessages[changed.status] ?? changed.status
      : appointments.length ? "" : "You haven’t requested any appointments yet.";
  }

  async function refresh() {
    if (!user || controller) return;
    const current = new AbortController();
    controller = current;
    const timeout = window.setTimeout(() => current.abort(), 10000);
    try {
      const token = await user.getIdToken();
      const path = tracker && latest ? `/patients/appointments/${encodeURIComponent(latest.id)}` : "/patients/appointments";
      const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` }, signal: current.signal });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (controller !== current) return;
      loaded = true;
      if (history) showHistory(result);
      else showLatest(Array.isArray(result) ? result[0] : result);
    } catch {
      if (controller === current && history && !records) historyStatus.textContent = "Could not load your appointments. This page will retry shortly.";
    } finally {
      window.clearTimeout(timeout);
      if (controller === current) controller = undefined;
    }
  }

  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refresh(); });
  window.setInterval(() => {
    if (!document.hidden && (history || !loaded || latest?.status === "Requested")) void refresh();
  }, 15000);

  return {
    setUser(nextUser) {
      controller?.abort();
      controller = undefined;
      user = nextUser;
      records = undefined;
      loaded = false;
      showLatest(undefined);
      if (history) {
        historyList.replaceChildren();
        historyList.hidden = true;
        history.querySelector("[data-history-sign-in]").hidden = Boolean(user);
        history.querySelector("[data-history-account]").hidden = !user;
        historyStatus.textContent = user ? "Loading your appointments…" : "Log in to see your appointments.";
      }
      void refresh();
    },
    booked(appointment) {
      controller?.abort();
      controller = undefined;
      showLatest(appointment);
      void refresh();
    },
  };
}
