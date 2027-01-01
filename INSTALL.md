# Install Job kit

You need a Gmail account, ideally the one that receives your LinkedIn job alerts, and a Grok API key. Nothing is installed on your computer.

## 1. Get a Grok key
In the [Grok console](https://console.x.ai), create a separate team, add a small prepaid balance (about $10), leave auto top-up off and keep invoiced billing at $0. Create an API key there.

## 2. Copy the spreadsheet
1. Open the copy link you were given and click **Make a copy**. It includes the script, which runs only in your account. No link yet? See [Maintainers](#maintainers-make-the-copy-link), or install by hand below.
2. In your copy, wait a few seconds for the **Job kit** menu, then choose **Job kit > Open Job kit**.
3. Approve access. If Google warns the app is unverified, choose **Advanced**, then continue. Open the menu again.

Signed in to several Google accounts? Use a private window with only this one, or permissions may fail.

## 3. Fill in the form
1. Paste your key. The kit checks it with Grok before saving.
2. Paste your CV and click **Draft from my CV**, or type at least your job titles and places. Check every field, including those under **More preferences**. The CV goes to Grok once and is not kept in the spreadsheet.
3. Pick the hour, click **Save and preview**, then **Start daily runs**.

Shadow mode starts on. The kit writes nothing to a tracker until you turn it off under all settings. Keep the spreadsheet private: it holds your profile and job history.

## Everyday use
Open the settings page from the **Job kit** menu, or from your web app bookmark if you installed by hand.
- **See what is happening:** **Status** at the top shows the last run, any problem and the next run. **Run now** starts one straight away. The spreadsheet's **Run log** tab keeps the history.
- **Read the daily email:** roles that fit come first. **Manual review required** lists jobs whose full posting could not be found, even by searching the web. **Dropped, and why** names the rule or score that ruled each job out. Jobs dropped only because the title doesn't match are counted, not listed.
- **Answer manual reviews:** open the **Manual review** tab (the email links to it). Pick **Interested** to send the job to your tracker, or **Not for me** to close it, with a reason if you like. Or paste the job description and the kit scores it: double-click the cell first, or the text spreads over several rows. The **Result** column shows what happened, within about 15 minutes.
- **See how a score was built:** in the **Jobs** tab, **reason** names what decided it and **points** shows every addition and deduction.
- **Change preferences:** open the **Settings** tab in the `Job kit (private settings)` spreadsheet (linked from the settings page) and edit column B. In a copied install, that is the tab in your copy. Changes apply within 15 minutes while the kit is live. Row 2 reports any mistake. Tick **Rescore now** to apply them to recent jobs. Keep this spreadsheet private.
- **Track applications from email:** set **Track applications from email** near the bottom of the Settings tab to `yes`. From then on, each daily run reads new application confirmation emails in the kit's Gmail and marks those roles Applied in your tracker. Unclear ones appear in your briefing. Try it in shadow mode first, where it only reports. Anyone who can edit that spreadsheet can flip this switch, but tracker writes still need shadow mode off on the settings page.
- **Rescore:** after an upgrade or rule change, click **Rescore recent jobs** to score the last week's unshown or shadow-mode jobs again. It uses your daily budget.
- **Stop and resume:** click **Stop everything** on the settings page. **Resume** restarts the schedule. The **Kit status** row at the bottom of the Settings tab shows whether the kit is live and when it last checked in.
- **Alerts in another inbox:** add a Gmail filter there that forwards mail from `jobalerts-noreply@linkedin.com`. For manual forwards, list that address under forwarding addresses.
- **Upgrade:** see below. Your data stays.
- **Remove:** stop the kit, then delete its spreadsheet (and the script project, if you installed it by hand).

## Upgrade
Replace `Code.gs` in the script editor with the [new one](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/Code.gs) and save. If you use a web app, also choose **Deploy > Manage deployments > Edit > New version** for each.

Get `Code.gs` and `appsscript.json` from the same place. A copied spreadsheet uses `appsscript.sheet.json`, which has one extra permission for showing the settings window.

## Connect your agent (optional)
Without this step the briefing arrives by email.
1. Add a second deployment: **Deploy > New deployment > Web app**, **Execute as: Me**, **Who has access: Anyone**. It only answers requests carrying your secret token.
2. Click **Create sync token** on the settings page.
3. In your agent's secret settings, save that token as `JOBKIT_TOKEN` and the second URL as `JOBKIT_URL`. Never paste either into chat.
4. Ask your agent to run `node dist/jobkit.mjs status` and to set one daily timer 90 minutes after your scheduled hour.


## Install by hand
Use this if you don't have a copy link, or want the settings page as a web app.

1. Sign in to the Gmail account that receives your LinkedIn job alerts. A private browser window avoids Google's multi-account errors.
2. Open [script.google.com](https://script.google.com) and click **New project**. Name it `Job kit`.
3. Replace everything in `Code.gs` with the kit's code. Copy it by running this in Terminal, then paste with Cmd+V:
   `curl -fsSL https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/Code.gs | pbcopy`
4. Open **Project Settings** (gear icon) and tick **Show "appsscript.json" manifest file in editor**. Back in the editor, replace `appsscript.json` the same way and save:
   `curl -fsSL https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/appsscript.json | pbcopy`

Prefer the browser? Open [Code.gs](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/Code.gs) or [appsscript.json](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/appsscript.json), press Cmd+A, then Cmd+C.


Then open your settings page. Click **Deploy > New deployment**, choose **Web app**, set **Execute as: Me** and **Who has access: Only myself**, then **Deploy** and approve access. If Google warns the app is unverified, choose **Advanced**, then **Go to Job kit**. This is your own private script. Open the web app URL and bookmark it.

If the page reports a missing permission, go back to the editor, choose `setup`, click **Run**, approve, and reload the page.


## Maintainers: make the copy link
Do this once, in about five minutes:
1. Create a blank Google Sheet named `Job kit`, then open **Extensions > Apps Script**.
2. Paste [Code.gs](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/Code.gs) over the code there. In **Project Settings**, tick **Show "appsscript.json" manifest file in editor**, then replace that file with [appsscript.sheet.json](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/appsscript.sheet.json) and save both.
3. Reload the sheet. It writes its **Start here** page and shows the **Job kit** menu. Don't open the kit here.
4. Share it as **Anyone with the link, Viewer**. The copy link is its address with `/edit...` replaced by `/copy`.

Never share your own kit's spreadsheet this way: copies carry everything in them. After a release, paste the new `Code.gs` into the template so new copies get it.
