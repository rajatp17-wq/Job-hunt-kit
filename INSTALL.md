# Install Job kit on a Mac

You need a Gmail account and a Grok API key. Nothing is installed on your Mac.

## 1. Get a Grok key
In the [Grok console](https://console.x.ai), create a separate team, add a small prepaid balance (about $10), leave auto top-up off and keep invoiced billing at $0. Create an API key there.

## 2. Create the script
1. Sign in to the Gmail account that receives your LinkedIn job alerts. A private browser window avoids Google's multi-account errors.
2. Open [script.google.com](https://script.google.com) and click **New project**. Name it `Job kit`.
3. Replace everything in `Code.gs` with the contents of `dist/Code.gs`.
4. Open **Project Settings** (gear icon) and tick **Show "appsscript.json" manifest file in editor**. Back in the editor, replace `appsscript.json` with `dist/appsscript.json`.
5. Save, choose `setup` in the function menu, and click **Run**. Approve access. If Google warns the app is unverified, choose **Advanced**, then **Go to Job kit**. This is your own private script.

To copy a file, open Terminal in this folder and run `pbcopy < dist/Code.gs` (then `pbcopy < dist/appsscript.json`).

## 3. Open your settings page
Click **Deploy > New deployment**, choose **Web app**, set **Execute as: Me** and **Who has access: Only myself**, then **Deploy**. Open the web app URL and bookmark it.

## 4. Try it
On the settings page, save your key, paste the config your agent prepared (or a copy of `config.example.json` kept outside this folder), check the schedule, and click **Preview**, then **Send test email**, then **Go live**.

Shadow mode starts on. The kit reads your tracker to hide known roles and writes nothing to it. Turn shadow mode off on the settings page when you trust the results.

## 5. Connect your agent (optional)
Without this step the briefing arrives by email.
1. Add a second deployment: **Deploy > New deployment > Web app**, **Execute as: Me**, **Who has access: Anyone**. It only answers requests carrying your secret token.
2. Click **Create sync token** on the settings page.
3. In your agent's secret settings, save that token as `JOBKIT_TOKEN` and the second URL as `JOBKIT_URL`. Never paste either into chat.
4. Ask your agent to run `node dist/jobkit.mjs status` and to set one daily timer 90 minutes after your scheduled hour.

## Everyday use
- **Stop:** click **Stop everything** on the settings page.
- **Alerts in another inbox:** add a Gmail filter there that forwards mail from `jobalerts-noreply@linkedin.com`. For manual forwards, list that address under forwarding addresses.
- **Upgrade:** paste the new `Code.gs`, then **Deploy > Manage deployments > Edit > New version** for each deployment. Your data stays.
- **Remove:** stop the kit, delete the script project and the `Job kit (private settings)` sheet.

## Why there is no installer
The plan called for a local OAuth installer. That needs Node, a Google Cloud project and an OAuth client, and the Apps Script API cannot create triggers anyway. Pasting two files and using the settings page avoids all of that and leaves no Google credentials on your Mac.
