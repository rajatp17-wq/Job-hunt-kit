# Install Job kit on a Mac

You need a Gmail account and a Grok API key. Nothing is installed on your Mac.

## 1. Get a Grok key
In the [Grok console](https://console.x.ai), create a separate team, add a small prepaid balance (about $10), leave auto top-up off and keep invoiced billing at $0. Create an API key there.

## 2. Create the script
1. Sign in to the Gmail account that receives your LinkedIn job alerts. A private browser window avoids Google's multi-account errors.
2. Open [script.google.com](https://script.google.com) and click **New project**. Name it `Job kit`.
3. Replace everything in `Code.gs` with the kit's code. Copy it by running this in Terminal, then paste with Cmd+V:
   `curl -fsSL https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/Code.gs | pbcopy`
4. Open **Project Settings** (gear icon) and tick **Show "appsscript.json" manifest file in editor**. Back in the editor, replace `appsscript.json` the same way and save:
   `curl -fsSL https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/appsscript.json | pbcopy`

Prefer the browser? Open [Code.gs](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/Code.gs) or [appsscript.json](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/appsscript.json), press Cmd+A, then Cmd+C.

## 3. Open your settings page
Click **Deploy > New deployment**, choose **Web app**, set **Execute as: Me** and **Who has access: Only myself**, then **Deploy** and approve access. If Google warns the app is unverified, choose **Advanced**, then **Go to Job kit**. This is your own private script. Open the web app URL and bookmark it.

If the page reports a missing permission, go back to the editor, choose `setup`, click **Run**, approve, and reload the page.

## 4. Try it
On the settings page, save your key, paste the config your agent prepared (or a copy of `config.example.json` kept outside this folder), check the schedule and save it, then click **Preview**, then **Send test email**, then **Go live**.

Shadow mode starts on. The kit reads your tracker to hide known roles and writes nothing to it. Turn shadow mode off on the settings page when you trust the results.

## 5. Connect your agent (optional)
Without this step the briefing arrives by email.
1. Add a second deployment: **Deploy > New deployment > Web app**, **Execute as: Me**, **Who has access: Anyone**. It only answers requests carrying your secret token.
2. Click **Create sync token** on the settings page.
3. In your agent's secret settings, save that token as `JOBKIT_TOKEN` and the second URL as `JOBKIT_URL`. Never paste either into chat.
4. Ask your agent to run `node dist/jobkit.mjs status` and to set one daily timer 90 minutes after your scheduled hour.

## Everyday use
- **Change preferences:** open the **Settings** tab in the `Job kit (private settings)` spreadsheet (linked from the settings page) and edit column B. Changes apply within 15 minutes while the kit is live. Row 2 reports any mistake. Tick **Rescore now** to apply them to recent jobs. Keep this spreadsheet private.
- **Track applications from email:** set **Track applications from email** near the bottom of the Settings tab to `yes`. From then on, each daily run reads new application confirmation emails in the kit's Gmail and marks those roles Applied in your tracker. Unclear ones appear in your briefing. Try it in shadow mode first, where it only reports. Anyone who can edit that spreadsheet can flip this switch, but tracker writes still need shadow mode off on the settings page.
- **Rescore:** after an upgrade or rule change, click **Rescore recent jobs** to score the last week's unshown or shadow-mode jobs again. It uses your daily budget.
- **Stop and resume:** click **Stop everything** on the settings page. **Resume** restarts the schedule. The **Kit status** row at the bottom of the Settings tab shows whether the kit is live and when it last checked in.
- **Alerts in another inbox:** add a Gmail filter there that forwards mail from `jobalerts-noreply@linkedin.com`. For manual forwards, list that address under forwarding addresses.
- **Upgrade:** paste the new `Code.gs` (step 2.3), then **Deploy > Manage deployments > Edit > New version** for each deployment. Your data stays.
- **Remove:** stop the kit, delete the script project and the `Job kit (private settings)` sheet.

## Why there is no installer
The plan called for a local OAuth installer. That needs Node, a Google Cloud project and an OAuth client, and the Apps Script API cannot create triggers anyway. Pasting two files and using the settings page avoids all of that and leaves no Google credentials on your Mac.
