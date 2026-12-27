/**
 * Drives the built app in a real browser with two people: an admin who sets up the mess and a
 * member who joins. Needs `npm run build` first. Uses a throwaway database.
 *
 *   node scripts/e2e.mjs            (Microsoft Edge; set BROWSER_CHANNEL=chrome for Chrome)
 */
import { harness } from "./e2e-helpers.mjs";

const { BASE, note, assert, shot, toast, signup, run } = harness(3123);

await run(async (person) => {
  const admin = await person("admin");
  const member = await person("member");

  note("admin signs up");
  await admin.goto(BASE);
  await shot(admin, "01-landing");
  await admin.getByRole("link", { name: "Create an account" }).click();
  await signup(admin, "Rahim", "01711111111");
  await admin.waitForURL("**/start");

  note("setup wizard");
  await admin.getByRole("link", { name: "Create a mess" }).click();
  await admin.getByLabel("Mess name").fill("Green House");
  await shot(admin, "02-setup-mess");
  await admin.getByRole("button", { name: "Next", exact: true }).click();
  // Cutoffs late at night so that nothing is locked while this test runs.
  const cutoffs = admin.locator('input[type="time"]');
  for (let i = 0; i < 3; i++) await cutoffs.nth(i).fill("23:59");
  await shot(admin, "03-setup-times");
  await admin.getByRole("button", { name: "Next", exact: true }).click();
  await admin.getByLabel("Member 2").fill("Karim");
  await admin.getByLabel("Member 3").fill("Sumon");
  await admin.getByLabel("Member 4").fill("Tanvir");
  await shot(admin, "04-setup-members");
  await admin.getByRole("button", { name: "Next", exact: true }).click();
  await admin.getByRole("button", { name: "Next", exact: true }).click();
  const selects = admin.locator("select");
  await selects.nth(0).selectOption({ label: "Paratha + Egg (0.5)" });
  await selects.nth(1).selectOption({ label: "Rice + Chicken (1)" });
  await selects.nth(2).selectOption({ label: "Rice + Egg (0.5)" });
  await admin.getByRole("button", { name: "Copy Saturday to all days" }).click();
  await admin.getByRole("button", { name: "Next", exact: true }).click();
  await admin.getByRole("button", { name: "Take turns" }).click();
  await admin.getByRole("button", { name: "Next", exact: true }).click();
  // The defaults: count from today, final calculation at the end of every month.
  await admin.getByRole("heading", { name: "Dates" }).waitFor();
  await shot(admin, "05a-setup-dates");
  await admin.getByRole("button", { name: "Next", exact: true }).click();
  await shot(admin, "05-setup-review");
  await admin.getByRole("button", { name: "Create mess" }).click();
  await admin.waitForURL("**/invite?new=1");
  const code = (await admin.getByTestId("invite-code").innerText()).replace(/\s/g, "");
  assert(/^[A-Z0-9]{8}$/.test(code), `bad invite code ${code}`);
  await shot(admin, "06-invite");

  note("member joins with the link");
  await member.goto(`${BASE}/join/${code.toLowerCase()}`);
  await member.getByRole("link", { name: "Create an account to join" }).click();
  await signup(member, "Karim H", "karim@example.com");
  await member.waitForURL(`**/join/${code}`);
  await member.getByLabel("Karim", { exact: true }).check();
  await shot(member, "07-join");
  await member.getByRole("button", { name: "Join mess" }).click();
  await member.waitForURL("**/home");

  note("today screen and switching a meal");
  await admin.goto(`${BASE}/home`);
  await admin.getByRole("switch", { name: "Dinner on or off" }).click();
  await toast(admin, "Dinner turned OFF");
  await admin.getByRole("switch", { name: "Dinner on or off" }).and(admin.locator('[aria-checked="false"]')).waitFor();
  await shot(admin, "08-home-admin");

  note("member switches ten days off");
  await member.goto(`${BASE}/calendar`);
  await member.getByRole("button", { name: "Next 10 days" }).click();
  await member.getByRole("button", { name: "Turn OFF" }).click();
  await toast(member, "30 meals turned OFF");
  await shot(member, "09-calendar");
  await member.getByRole("button", { name: "Next 7 days" }).click();
  await member.getByRole("button", { name: "Turn ON" }).click();
  await toast(member, "21 meals turned ON");

  note("expenses");
  await member.goto(`${BASE}/home`);
  await member.getByRole("button", { name: /Add expense/ }).click();
  let dialog = member.getByRole("dialog");
  await dialog.getByLabel(/Amount/).fill("850");
  await dialog.getByLabel("What did you buy?").fill("Rice, chicken and vegetables");
  await shot(member, "10-expense-form");
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await toast(member, "Expense saved");

  await admin.goto(`${BASE}/money`);
  await admin.getByRole("button", { name: "Add expense", exact: true }).click();
  dialog = admin.getByRole("dialog");
  await dialog.getByRole("button", { name: /Common cost/ }).click();
  await dialog.getByLabel(/Amount/).fill("200");
  await dialog.getByLabel("What did you buy?").fill("Washing soap");
  await dialog.getByRole("button", { name: "Add expense" }).click();
  await toast(admin, "Expense saved");

  note("guest meal and maid notice");
  await member.goto(`${BASE}/home`);
  await member.getByRole("button", { name: /Guest meal/ }).click();
  await member.getByRole("dialog").getByRole("button", { name: "Add guest meal" }).click();
  await toast(member, "Guest meal added");
  await admin.goto(`${BASE}/home`);
  await admin.getByRole("button", { name: /Maid absent/ }).click();
  dialog = admin.getByRole("dialog");
  await dialog.getByLabel("Message (optional)").fill("Order from outside tonight");
  await dialog.getByRole("button", { name: "Notify everyone" }).click();
  await toast(admin, "Everyone has been told");

  note("after the cutoff: request and approval");
  await admin.goto(`${BASE}/settings`);
  const times = admin.locator('input[type="time"]');
  for (let i = 0; i < 3; i++) await times.nth(i).fill("00:00");
  await admin.getByRole("button", { name: "Save settings" }).click();
  await toast(admin, "Settings saved");
  await member.goto(`${BASE}/home`);
  await member.getByRole("button", { name: /Ask to turn/ }).first().click();
  dialog = member.getByRole("dialog");
  await dialog.getByLabel("Reason (optional)").fill("Coming home early");
  await dialog.getByRole("button", { name: "Send request" }).click();
  await toast(member, "Request sent");
  await shot(member, "11-home-locked");
  await admin.goto(`${BASE}/home`);
  await shot(admin, "12-home-pending");
  await admin.getByRole("button", { name: "Approve" }).first().click();
  await toast(admin, "Approved");

  note("complaint");
  await member.goto(`${BASE}/home`);
  await member.getByRole("button", { name: "I did not get it" }).first().click();
  dialog = member.getByRole("dialog");
  await dialog.getByLabel("What happened?").fill("Nothing was left for me");
  await dialog.getByRole("button", { name: "Send complaint" }).click();
  await toast(member, "Complaint sent");
  await admin.goto(`${BASE}/requests`);
  await shot(admin, "13-requests");
  await admin.getByRole("button", { name: /Accept/ }).click();
  await toast(admin, "Approved");

  note("money page and export");
  await admin.goto(`${BASE}/money`);
  await admin.getByRole("heading", { name: "Who pays whom" }).waitFor();
  await admin.locator("details summary").first().click();
  await shot(admin, "14-money");
  await admin.goto(`${BASE}/money?tab=expenses`);
  await admin.getByText("Washing soap").waitFor();
  await shot(admin, "15-expenses");
  const csv = await admin.request.get(`${BASE}/api/export`);
  assert(csv.ok() && (await csv.text()).includes('"Washing soap"'), "CSV export is wrong");
  const anonymous = await fetch(`${BASE}/api/export`);
  assert(anonymous.status === 401, `export without login returned ${anonymous.status}`);

  note("every other screen");
  for (const [name, url, heading] of [
    ["16-menu", "/menu", "Weekly food routine"],
    ["17-members", "/members", "Members (4)"],
    ["18-settings", "/settings", "Settings"],
    ["19-notifications", "/notifications", "Notifications"],
    ["20-activity", "/activity", "Activity"],
    ["21-more", "/more", null],
    ["22-account", "/account", "Rahim"],
  ]) {
    await admin.goto(`${BASE}${url}`);
    if (heading) await admin.getByRole("heading", { name: heading }).first().waitFor();
    await shot(admin, name);
  }
  await member.goto(`${BASE}/notifications`);
  await member.getByText(/Maid is not coming/).first().waitFor();
  await member.getByRole("button", { name: "Turn on notifications" }).and(member.locator(":enabled")).waitFor();
  const cron = await fetch(`${BASE}/api/cron`);
  assert(cron.ok && "sent" in (await cron.json()), "the morning reminder endpoint failed");

  note("no sideways scrolling on a phone");
  for (const url of ["/home", "/calendar", "/money", "/menu", "/members"]) {
    await member.goto(`${BASE}${url}`);
    const extra = await member.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert(extra <= 0, `${url} is ${extra}px wider than the screen`);
  }

  note("dark mode and logout");
  await member.emulateMedia({ colorScheme: "dark" });
  await member.goto(`${BASE}/home`);
  await shot(member, "23-home-dark");
  await member.goto(`${BASE}/account`);
  await member.getByRole("button", { name: "Log out" }).click();
  await member.waitForURL("**/login");
  await member.goto(`${BASE}/home`);
  await member.waitForURL("**/login");

  for (const file of ["/sw.js", "/manifest.webmanifest", "/icons/icon-192.png"]) {
    assert((await fetch(BASE + file)).ok, `${file} is not served`);
  }
});
