import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const res = path.resolve("android/app/src/main/res");
const legacyDensityDirs = ["mipmap-mdpi", "mipmap-hdpi", "mipmap-xhdpi", "mipmap-xxhdpi", "mipmap-xxxhdpi"];
for (const dir of legacyDensityDirs) await rm(path.join(res, dir), { recursive: true, force: true });
const dirs = [
  "drawable",
  "mipmap-anydpi",
  "mipmap-anydpi-v26",
  "values"
];
for (const dir of dirs) await mkdir(path.join(res, dir), { recursive: true });

const foreground = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="#35A853" android:pathData="M17,37 C18,17 34,13 43,29 C52,9 70,15 69,36 C82,23 94,32 91,48 L82,62 L25,62 Z"/>
    <path android:fillColor="#F44336" android:pathData="M24,43 C24,30 35,25 45,31 C55,24 68,33 67,45 C66,59 45,70 45,70 C45,70 24,57 24,43 Z"/>
    <path android:fillColor="#FFC928" android:pathData="M62,37 C74,29 86,37 88,49 C90,61 78,70 67,64 C61,61 58,53 62,47 C65,43 69,43 73,44 C70,40 66,39 62,37 Z"/>
    <path android:fillColor="#FFFFFF" android:pathData="M12,49 L23,49 L31,78 C32,82 35,85 40,85 L82,85 C86,85 89,82 90,78 L96,55 L34,55 L32,48 L12,48 Z"/>
    <path android:fillColor="#FFFFFF" android:pathData="M41,90 A4,4 0 1,0 49,90 A4,4 0 1,0 41,90"/>
    <path android:fillColor="#FFFFFF" android:pathData="M76,90 A4,4 0 1,0 84,90 A4,4 0 1,0 76,90"/>
    <path android:fillColor="#F0444E" android:pathData="M61,57 C52,57 47,64 47,71 C47,81 61,94 61,94 C61,94 75,81 75,71 C75,64 70,57 61,57 Z"/>
    <path android:fillColor="#FFFFFF" android:pathData="M61,65 A5,5 0 1,0 61,75 A5,5 0 1,0 61,65"/>
</vector>`;

const legacy = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="48dp" android:height="48dp"
    android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="#5420B8" android:pathData="M0,0 L108,0 L108,108 L0,108 Z"/>
    <path android:fillColor="#35A853" android:pathData="M17,37 C18,17 34,13 43,29 C52,9 70,15 69,36 C82,23 94,32 91,48 L82,62 L25,62 Z"/>
    <path android:fillColor="#F44336" android:pathData="M24,43 C24,30 35,25 45,31 C55,24 68,33 67,45 C66,59 45,70 45,70 C45,70 24,57 24,43 Z"/>
    <path android:fillColor="#FFC928" android:pathData="M62,37 C74,29 86,37 88,49 C90,61 78,70 67,64 C61,61 58,53 62,47 C65,43 69,43 73,44 C70,40 66,39 62,37 Z"/>
    <path android:fillColor="#FFFFFF" android:pathData="M12,49 L23,49 L31,78 C32,82 35,85 40,85 L82,85 C86,85 89,82 90,78 L96,55 L34,55 L32,48 L12,48 Z"/>
    <path android:fillColor="#F0444E" android:pathData="M61,57 C52,57 47,64 47,71 C47,81 61,94 61,94 C61,94 75,81 75,71 C75,64 70,57 61,57 Z"/>
    <path android:fillColor="#FFFFFF" android:pathData="M57,68 A4,4 0 1,0 65,68 A4,4 0 1,0 57,68"/>
</vector>`;

const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_launcher_foreground"/>
</adaptive-icon>`;

await writeFile(path.join(res, "drawable/ic_launcher_foreground.xml"), foreground);
await writeFile(path.join(res, "mipmap-anydpi/ic_launcher.xml"), legacy);
await writeFile(path.join(res, "mipmap-anydpi-v26/ic_launcher.xml"), adaptive);
await writeFile(path.join(res, "values/ic_launcher_background.xml"),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources><color name="ic_launcher_background">#5420B8</color></resources>\n`);

console.log("CercaSV launcher icon resources prepared.");
