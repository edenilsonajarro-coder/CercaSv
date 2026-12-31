import { cp, mkdir, rm, access } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.join(root, "www");

const files = [
  "index.html",
  "style.css",
  "brand.css",
  "rider-workspace.css",
  "admin-review-modal.css",
  "workspace-state.js",
  "seller-access.js",
  "seller-catalog.js",
  "seller-inventory.js",
  "seller-orders.js",
  "order-tracking.js",
  "buyer-orders.js",
  "checkout.js",
  "cart.js",
  "buyer-addresses.js",
  "app.js",
  "rider-workspace.js",
  "admin-coverage.js",
  "seller-coverage.js"
];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

for (const file of files) {
  const source = path.join(root, file);
  await access(source, constants.R_OK);
  await cp(source, path.join(output, file));
}

await cp(path.join(root, "assets"), path.join(output, "assets"), { recursive: true });

console.log(`CercaSV web bundle created: ${output}`);
console.log(`Copied ${files.length} root files and assets/.`);
