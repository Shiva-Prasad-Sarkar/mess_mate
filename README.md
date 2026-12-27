# MessMate

Meals and money for a bachelor mess: who eats, who shops, and who owes whom. It runs in the phone's browser, installs like an app, and can be hosted for free.

## What it does

- **Set up once:** members, the meals you cook, cutoff times, foods and their meal value, the weekly menu and market days, the day counting starts and when you want the final calculation. Others join with a code or QR.
- **Every day:** switch your meals on or off for today, for chosen dates, or for the next 7, 10 or 30 days.
- **Market duty:** an admin sets who shops. That person chooses the day's menu, sees how many plates it needs and gets a notice in the morning.
- **Notices:** maid not coming, menu changes and menu votes, guest meals, requests and expenses, in the app and as phone notifications.
- **Money:** meal rate, every member's balance, who pays whom and payment records. Calculate up to any date, or only between two dates, and share it or download it as CSV.

## Dates and calculations

- **Start date:** any day from a year back to two months ahead. For days already past, meals are filled in from each member's usual meals and an admin can correct them.
- **Final calculation:** at the end of every month, or on a date you choose, then every month on that day. Change it any time under **More → Settings**.
- **Any date:** on the Money screen, **Choose dates** shows everything up to a date, with earlier balances, or only what the days between two dates cost on their own.
- Balances that are not paid carry into the next calculation. Paying an old bill shows on it as paid, so nobody pays twice.
- Bazar bought when no meal was counted moves to the next calculation.
- An admin can **close** a finished calculation so that nothing in it can change, and reopen it later.

## Rules to tell your members

- Each food counts as a number of meals, for example rice + egg 0.5 and rice + chicken 1.
- Your meals follow your **usual pattern** until you change them. If your mess would rather tick meals one by one, turn everyone's usual meals off.
- Before a meal's **cutoff** you change it yourself. After it you send a request, and an admin or that day's market person decides.
- Only that day's **market person changes that day's menu**. Everyone else, admins included, can ask for a change. It happens when more than half of the members agree, or when the market person accepts it. Voting ends at the meal's cutoff. If nobody has market that day, an admin can change it. After the cutoff only an admin can correct what was recorded.
- Only an **admin changes market duty**. Members cannot swap days themselves.
- If you did not get your meal, file a **complaint**. If an admin accepts it, that meal is not counted.
- **Meal rate** = meal expenses ÷ total meals. Guest meals count for the member who added them.
- **Common costs** (soap, gas) are split equally between everyone in the mess that day, or only the members you pick. A cost bought before the first meal day is shared by those there on day one.
- A locked meal keeps its menu and value even if the menu is edited later.
- Someone who leaves can only see their own balance. It can still change until that calculation ends.
- There is no email or SMS. For a **forgotten password**, an admin makes a reset link under Members. Keep two admins so one can always help the other.

## Run it on your computer

Needs Node.js 22 or newer. There is no database to install: data is kept in `.data/`.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Put it online for free (Vercel + Neon)

1. Create an empty repository on github.com, then push this folder to it:

   ```bash
   git add -A
   git commit -m "MessMate"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/messmate.git
   git push -u origin main
   ```

2. On vercel.com, sign in with GitHub, create a new project from that repository and deploy. This first build stops with **No DATABASE_URL found**. That is expected.
3. Add the database. In the Vercel sidebar open **Integrations → Browse Marketplace**, choose **Neon** and install it. Pick the free plan and the **Singapore** region, give it a name and create it.
4. On the database's page open **Projects → Connect Project** and choose your project. Leave **Connection Name** empty.
5. In the project, under **Settings → Environment Variables**, add `CRON_SECRET` with any long random text.
6. Open **Deployments** and redeploy the latest one. The app is now live at its `.vercel.app` address.

After this, every `git push` redeploys the app and updates the database by itself.

## After it is live

1. Open the address, create your account and set up the mess.
2. Share the invite code or QR from **More → Invite**.
3. On each phone, add it to the home screen. Android (Chrome): menu → *Add to Home screen*. iPhone (Safari): Share → *Add to Home Screen*.
4. Open **More → Notifications → Turn on notifications**. On iPhone this only works from the home-screen app.

## Settings

| Variable | Needed? | What it is |
| --- | --- | --- |
| `DATABASE_URL` | Online | Added by the Neon connection. |
| `DATABASE_URL_UNPOOLED` | No | Added by Neon, used for database updates. |
| `CRON_SECRET` | Recommended | Stops strangers from triggering the morning notice. |
| `VAPID_SUBJECT` | No | Contact given to push services, e.g. `mailto:you@example.com`. |

Notification keys are created on first use and stored in the database.

The morning notice is scheduled for 01:00 UTC, about 7 am in Dhaka, and Vercel may run it any time within that hour. The app's server is in Singapore. If your mess is far from there, change both in `vercel.json` and pick a Neon region near the new server.

## Free plan limits

- Vercel's Hobby plan is for [personal or non-commercial use](https://vercel.com/legal/terms) only.
- [Neon's free plan](https://neon.com/pricing) sleeps after a few minutes without use, so the first screen after a quiet spell loads a little slower. A single mess stays far below its storage and compute limits.

## Tests

```bash
npm test            # meal and money rules
npm run typecheck
npm run build
npm run e2e         # clicks through the app in Microsoft Edge
```

Set `BROWSER_CHANNEL=chrome` to use Chrome instead. `E2E_DEV=1` runs the browser tests against the development server.

## Code layout

- `src/lib`: dates, meal patterns and settlement maths
- `src/server/services`: what each action does and who may do it
- `src/app` and `src/components`: screens
- `src/db/schema.ts`: tables. After changing it, run `npm run db:generate`.
