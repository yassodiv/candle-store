// Asks first, checks the sign-in is still valid, then sends the form once.
document.addEventListener("submit", async (e) => {
  const form = e.target;
  e.preventDefault();
  const button = form.querySelector("button");
  if (button.disabled || (form.dataset.confirm && !confirm(form.dataset.confirm))) return;
  button.disabled = true;
  let problem = "";
  try {
    const res = await fetch("/admin/ping", { redirect: "manual", cache: "no-store" });
    if (res.status !== 204) problem = "تسجيل الدخول انتهى. افتح اللوحة في تبويب جديد وسجّل دخولك، وارجع هنا ودوس تاني.";
  } catch {
    problem = "مفيش اتصال. اتأكد من النت ودوس تاني.";
  }
  if (!problem) return form.submit();
  alert(problem);
  button.disabled = false;
});
addEventListener("pageshow", (e) => { if (e.persisted) location.reload(); });
