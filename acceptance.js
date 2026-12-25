"use strict";

let versions = null;
let busy = false;
let adultAlreadyDeclared = false;

function csrfToken() {
  const prefix = "__Host-cg_csrf=";
  const item = document.cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  return item ? decodeURIComponent(item.slice(prefix.length)) : "";
}

function setBusy(value) {
  busy = value;
  document.querySelectorAll("button,input").forEach((element) => { element.disabled = value || (element.id === "acceptance-submit" && !versions); });
}

function showMessage(text) {
  document.getElementById("message").textContent = text;
}

async function request(path, options = {}) {
  const response = await fetch(path, { credentials: "same-origin", ...options });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || "ไม่สามารถดำเนินการได้ กรุณาลองใหม่");
    error.status = response.status;
    throw error;
  }
  return body;
}

document.getElementById("acceptance-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy || !versions) return;
  setBusy(true);
  showMessage("");
  try {
    const result = await request("/api/auth/acceptance", {
      method: "POST",
      headers: { "content-type": "application/json", "x-csrf-token": csrfToken() },
      body: JSON.stringify({
        ...(adultAlreadyDeclared ? {} : { confirmedAdult: document.getElementById("adult-confirmation").checked }),
        acceptedTerms: document.getElementById("policy-confirmation").checked,
        acknowledgedPrivacy: document.getElementById("policy-confirmation").checked,
        adultNoticeVersion: versions.adultNotice,
        termsVersion: versions.terms,
        privacyVersion: versions.privacy,
      }),
    });
    location.replace(result.nextPath);
  } catch (error) {
    showMessage(error.message);
    setBusy(false);
  }
});

document.getElementById("decline").addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  showMessage("");
  try {
    const result = await request("/api/auth/acceptance/decline", {
      method: "POST",
      headers: { "x-csrf-token": csrfToken() },
    });
    location.replace(result.redirectUrl || "/");
  } catch (error) {
    showMessage(error.message);
    setBusy(false);
  }
});

request("/api/auth/acceptance")
  .then((status) => {
    if (status.accepted || status.nextPath !== "/acceptance") return location.replace(status.nextPath);
    if (![18, 21].includes(status.minimumAge) || !status.versions?.adultNotice || !status.versions?.terms || !status.versions?.privacy) {
      throw new Error("ไม่สามารถโหลดข้อกำหนดปัจจุบันได้ กรุณาโหลดหน้าใหม่");
    }
    versions = status.versions;
    adultAlreadyDeclared = status.adultAlreadyDeclared === true;
    document.getElementById("adult-confirmation-copy").textContent = `ข้าพเจ้าขอยืนยันว่ามีอายุ ${status.minimumAge} ปีบริบูรณ์ขึ้นไป`;
    if (adultAlreadyDeclared) {
      document.getElementById("adult-confirmation-row").hidden = true;
      document.getElementById("adult-confirmation").required = false;
      document.getElementById("acceptance-intro").textContent = "คุณยืนยันอายุแล้ว กรุณาอ่านและยอมรับข้อกำหนดและนโยบายความเป็นส่วนตัวก่อนเริ่มใช้งาน";
    } else {
      document.getElementById("adult-confirmation-row").hidden = false;
    }
    document.getElementById("acceptance-submit").disabled = false;
    return null;
  })
  .catch((error) => {
    if (error.status === 401) return location.replace("/signup.html");
    showMessage(error.message);
  });
