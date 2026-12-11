# Staff Payroll

A standalone staff attendance, salary and advance tracker for a restaurant. It runs on GitHub Pages and uses a Google Sheet as its database.

It works on a phone (bottom tabs) and on a PC (sidebar). Until a Google Sheet is connected, everything stays on the device it was entered on.

## What it does

- **Staff:** name, role, phone, monthly salary, joining and leaving dates, UPI ID.
- **Attendance:** for each day, mark Present, Half Day, Paid Off or Absent. Absent needs a reason. "Mark the rest Present" does the whole team in one tap. A month grid shows days not marked yet.
- **Advances:**
  - Record advances given and advances paid back in cash or UPI.
  - The running balance is shown per employee.
  - Each month you choose how much to cut from salary: all of it, part of it, or nothing.
- **Payroll:**
  - Any month can be worked out.
  - Bonuses and other deductions can be added (food, damage and so on).
  - "Mark paid" records the date and how it was paid (cash, UPI or bank), freezes the figures and records the advance cut.
  - "Undo" reverses all of that.
  - If attendance is changed after a month was paid, the card warns you.
- **Payslip:** print or save it as a PDF, or send a summary on WhatsApp. It lists the days not worked, with reasons.
- **Backup:** download or restore a JSON file from Settings.

## Salary rule

```
Per day     = monthly salary ÷ 30   (in every month, including February and 31-day months)
Full month  = monthly salary − unpaid days × per day
Joined or left mid-month = per day × (days employed − unpaid days)
Unpaid days = Absent + ½ × Half Day
Net pay     = earned + bonuses − deductions − advance cut
```

- There is no weekly off. The owner chooses for each day off whether it is **Paid Off** (full pay) or **Absent** (no pay).
- Days not marked yet are **not** cut. The payroll card warns about them before you pay.
- The advance cut can never be more than the balance owed, or more than the pay.
- If deductions are bigger than the salary, net pay is ₹0 and the difference is added to the advance balance.

## Connect a Google Sheet

1. Create a new Google Sheet, for example "Staff Payroll".
2. Open **Extensions → Apps Script**. Delete what's there, paste in [`apps-script/Code.gs`](apps-script/Code.gs), and save.
3. Pick `setup` in the function list and click **Run**. Approve access when asked.
4. Open **Execution log** and copy the **Access token**. Keep it private.
5. Go to **Deploy → New deployment → Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Click Deploy and copy the **Web app URL** (it ends in `/exec`).
6. In the app, open **Settings → Google Sheet**, paste the URL and the token, and tap **Connect**.

Do step 6 on every phone that should share the data. Changes are saved on the phone first and uploaded within a couple of seconds. When a phone is offline, its changes wait in a queue and go up once it's back online. The badge at the top shows "Synced", "N to sync" or "Not synced".

**About "Anyone" access:** the web app URL is public, but every request must carry the token. If the token leaks, run `rotateToken` in Apps Script and enter the new token on each phone.

**Updating the script later:** paste the new `Code.gs`, then go to **Deploy → Manage deployments → Edit → New version**. That keeps the same URL. Don't delete the tabs.

### Or set it up from the command line (clasp)

Use this if you'd rather not paste code into the editor:

1. Turn on **Google Apps Script API** at https://script.google.com/home/usersettings.
2. Run `npm i -g @google/clasp` and then `clasp login`.
3. In a folder outside this repo, add:
   - `Code.gs`, copied from `apps-script/`;
   - `Config.gs`, containing `var STAFF_API_TOKEN_CONFIG = '<random 48-char hex>';` (keep it private and out of git);
   - an `appsscript.json` with `"oauthScopes": ["https://www.googleapis.com/auth/spreadsheets.currentonly"]` and `"webapp": {"executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS"}`.
4. Run `clasp create-script --type sheets --title "Staff Payroll" --rootDir .`. This replaces `appsscript.json`, so put your version back. Then run `clasp push --force` and `clasp create-deployment`.
5. Open the script editor, pick `authorize` and click **Run**, then allow access. Don't run `setup`: it would make a different token.
6. To update the script later: `clasp push --force && clasp create-deployment --deploymentId <id>`. Using the same deployment id keeps the same URL.

### How the sheet is laid out

There is one tab each for Employees, Attendance, Advances, Adjustments, Payroll and Settings, with one row per record.

- Rows are never cleared. A row is replaced only by a newer edit, so two phones editing at the same time don't wipe each other's work.
- Deleting something sets `deleted` to TRUE.
- You can add your own columns at the end of a tab. The app keeps them.

## Development

```
npm install
npm run dev      # http://localhost:5173
npm test         # salary maths + sheet script tests (no real sheet needed)
npm run build
```

Pushing to `main` deploys to GitHub Pages through `.github/workflows/deploy.yml`. In the repo, go to **Settings → Pages** and set **Source** to **GitHub Actions** once.
