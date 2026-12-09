const form = document.getElementById("opt-out-form");
const tokenInput = document.getElementById("opt-out-token");
const submitButton = document.getElementById("opt-out-submit");
const status = document.getElementById("opt-out-status");

function setStatus(message, kind = "info") {
  status.textContent = message;
  status.dataset.kind = kind;
  status.hidden = false;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const token = tokenInput.value.trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    setStatus("Enter the private code exactly as it was shown.", "error");
    return;
  }
  submitButton.disabled = true;
  setStatus("Stopping follow-up reminders…");
  try {
    const response = await fetch("/api/public/booking-requests/follow-up-opt-out", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ revocationToken: token })
    });
    if (!response.ok) {
      setStatus(response.status === 404
        ? "The code is invalid or follow-up consent has already been stopped."
        : "Could not stop follow-up reminders. Please try again.", "error");
      return;
    }
    tokenInput.value = "";
    form.hidden = true;
    setStatus("Follow-up reminders have been stopped. Your booking remains active.", "success");
  } catch {
    setStatus("Could not stop follow-up reminders. Please check your connection and try again.", "error");
  } finally {
    submitButton.disabled = false;
  }
});
