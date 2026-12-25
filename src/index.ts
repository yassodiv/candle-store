import { Hono } from "hono";
import { html } from "hono/html";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { admin } from "./admin.ts";
import { backup, resendAlerts } from "./services.ts";
import { shop } from "./shop.ts";
import type { Env } from "./types.ts";
import { shopPage } from "./ui.ts";

export const app = new Hono<{ Bindings: Env }>();

app.use((c, next) => secureHeaders({
  // "no-referrer" would send Origin: null with the dashboard's own forms, which the CSRF check refuses.
  referrerPolicy: "same-origin",
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", "https://challenges.cloudflare.com"],
    frameSrc: ["https://challenges.cloudflare.com"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", "data:"],
    objectSrc: ["'none'"], baseUri: ["'none'"], // An expired sign-in answers a form with a redirect to the team's login page.
    formAction: ["'self'", ...(c.env.ACCESS_TEAM_DOMAIN ? [`https://${c.env.ACCESS_TEAM_DOMAIN}`] : [])], frameAncestors: ["'none'"],
  },
})(c, next));
app.route("/admin", admin);
app.route("/", shop);

const message = (title: string, text: string) =>
  shopPage(title, html`<div class="wrap narrow"><h1>${title}</h1><p>${text}</p><a class="btn" href="/">ارجع للشموع</a></div>`);
app.notFound((c) => c.html(message("الصفحة مش موجودة", "ممكن اللينك قديم أو الشمعة مبقتش متاحة."), 404));
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.req.path.startsWith("/api/")
    ? c.json({ message: "حصلت مشكلة عندنا. جرّب تاني كمان شوية." }, 500)
    : c.html(message("حصلت مشكلة عندنا", "جرّب تاني كمان شوية."), 500);
});

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    if (event.cron === "0 1 * * *") await backup(env);
    else await resendAlerts(env);
  },
} satisfies ExportedHandler<Env>;
