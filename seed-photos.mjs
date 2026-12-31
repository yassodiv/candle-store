// Adds seed-photos/<slug>.jpg to the demo pieces through the local dashboard: node seed-photos.mjs http://localhost:8787
import { existsSync, readFileSync } from "node:fs";
const base = process.argv[2] ?? "http://localhost:8787";
if (new URL(base).hostname !== "localhost") throw new Error("Local demo data only.");
const { products } = await (await fetch(`${base}/api/catalog`)).json();
for (const { id, slug, name } of products) {
  const file = `seed-photos/${slug}.jpg`;
  if (!existsSync(file)) continue;
  const page = await (await fetch(`${base}/admin/products/${id}`)).text();
  const f = new FormData();
  // Sends back what the form already holds, with the photo added.
  const plain = (s) => s.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
  for (const [tag] of page.matchAll(/<input[^>]*>/g)) {
    const at = (k) => tag.match(new RegExp(` ?${k}="([^"]*)"`))?.[1] ?? "";
    if (!at("name") || at("type") === "file" || (at("type") === "checkbox" && !/ checked/.test(tag))) continue;
    f.append(at("name"), plain(at("value")));
  }
  for (const [, key, body] of page.matchAll(/<select name="(\w+)"[^>]*>(.*?)<\/select>/gs)) f.append(key, plain(body.match(/<option selected>([^<]*)/)?.[1] ?? ""));
  f.append("description", plain(page.match(/<textarea name="description"[^>]*>(.*?)<\/textarea>/s)?.[1] ?? ""));
  f.append("image", new File([readFileSync(file)], `${slug}.jpg`, { type: "image/jpeg" }));
  const res = await fetch(`${base}/admin/products/${id}`, { method: "POST", body: f, headers: { origin: base }, redirect: "manual" });
  console.log(name, res.status === 303 ? "ok" : `failed (${res.status})`);
}
