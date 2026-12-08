import { expect, open, test } from "nsh/test";

type App = Awaited<ReturnType<typeof open>>;

async function clipboardSettles(app: App, want: (text: string) => boolean): Promise<string> {
  let text = "";
  for (let tries = 0; tries < 50 && !want(text); tries++) {
    await new Promise((done) => setTimeout(done, 100));
    text = app.clipboard() ?? "";
  }
  return text;
}

test("every section shows its first scene, with the gap it cannot fix", async () => {
  const app = await open("../App.tsx", { width: 1400, height: 900 });
  const first = {
    android: "android-masks",
    apple: "ios-home",
    windows: "windows-taskbar",
    linux: "linux-dash",
    web: "web-tab",
    notifications: "notify-android-statusbar",
  };
  for (const [section, scene] of Object.entries(first)) {
    await app.press(`id:filter-${section}`);
    await app.waitFor(`id:scene-${scene}`);
  }
  await app.press("id:filter-apple");
  await app.waitFor("id:scene-macos-26-dock");
  await app.waitFor("text:iOS makes the dark, tinted and clear icons itself: NSH 0.8 ships one 1024 icon.");
});

test("an Android size past the safe circle is flagged, and a legal one clears it", async () => {
  const app = await open("../App.tsx", { width: 1400, height: 900 });
  await app.press("id:mark-square");
  await app.press("id:platform-android");
  await app.press("id:override-android");
  await app.clear("id:size-android");
  await app.type("id:size-android", "0.7");
  await app.waitFor("text:android-safe-zone");
  await app.clear("id:size-android");
  await app.type("id:size-android", "0.6");
  await app.waitUntil(() => !app.shows("text:android-safe-zone"));
  await app.press("id:copy-config");
  const text = await clipboardSettles(app, (t) => t.includes('"android"'));
  expect(text).toContain('"version": 1');
  expect(text).toContain('"size": 0.6');
});

test("a narrow window switches between the preview and the tweaker", async () => {
  const app = await open("../App.tsx", { width: 720, height: 900 });
  await app.waitFor("id:view-preview");
  await app.waitFor("id:scene-android-masks");
  await app.press("id:view-tweak");
  await app.waitFor("id:size-all");
  await app.press("id:view-preview");
  await app.waitFor("id:problems");
});
