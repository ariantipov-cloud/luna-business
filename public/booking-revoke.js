const form = document.getElementById("revoke-form");
const tokenInput = document.getElementById("revoke-token");
const submitButton = document.getElementById("revoke-submit");
const status = document.getElementById("revoke-status");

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
  setStatus("Withdrawing your request…");
  try {
    const response = await fetch("/api/public/booking-requests/revoke", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ revocationToken: token })
    });
    if (!response.ok) {
      setStatus(response.status === 404
        ? "The code is invalid or this request has already been withdrawn."
        : "Could not withdraw your request. Please try again.", "error");
      return;
    }
    tokenInput.value = "";
    form.hidden = true;
    setStatus("Your request was withdrawn. Your name and contact details were removed.", "success");
  } catch {
    setStatus("Could not withdraw your request. Please check your connection and try again.", "error");
  } finally {
    submitButton.disabled = false;
  }
});
