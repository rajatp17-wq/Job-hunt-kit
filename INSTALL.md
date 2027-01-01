# Set up Job kit

Job kit finds jobs every day, scores them with AI and emails you the best ones. It is one Google Sheet with a script inside, in your own account. Nothing is installed on your computer.

## The easy way: let an AI chat do it
Open an AI chat that is connected to your Gmail and Google Drive, such as Grok, and send it this:

> Help me set up Job kit. Follow https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/AI-SETUP.md

It finds the right Gmail, makes the sheet, drafts your settings from your CV, and asks only what it cannot work out. It then walks you through the three steps no chat can do: [add the script, approve access and paste your AI key](#the-three-steps-only-you-can-do).

## Without a chat
1. Download [Job kit.xlsx](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/template/Job%20kit.xlsx). In the Google account that gets your LinkedIn job alerts, open [a blank Google Sheet](https://sheets.new), choose **File > Import > Upload**, pick the file and choose **Replace spreadsheet**.
2. Fill in column B of the **Settings** tab. Only **Job titles** is required.
3. Do the three steps below.

You can also start from a blank Google Sheet and do the three steps first. The script then adds the tabs itself.

Signed in to several Google accounts? Use a private window with only this one, or Google may refuse the permissions.

## The three steps only you can do
About five minutes, once, on a computer.
1. **Add the script.** An Excel file cannot carry one.
   - In the sheet, open **Extensions > Apps Script**. Copy all of [Code.gs](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/Code.gs), paste it over the code there and save.
   - Click the gear (**Project Settings**) and tick **Show "appsscript.json" manifest file in editor**. Back in the editor, paste [appsscript.sheet.json](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/appsscript.sheet.json) over everything in `appsscript.json` and save. This is the list of permissions. The kit can read your Gmail, but not change or delete mail.
2. **Approve access.** Reload the sheet and choose **Job kit > Open Job kit** (right of Help). If Google says the app is not verified, choose **Advanced**, then continue. The script is your own copy and runs only in your account. Then open the menu again.
3. **Paste your AI key** on the page that opens. It is tested by scoring a made-up job, and a key that is rejected is not saved.

Then the kit tests six things by itself: the key, LinkedIn alerts, company job pages, the tracker, a test email and the timer. Once the key, the email and the timer pass, daily runs start and the first full run begins. Problems with the other three are shown, but do not hold it back.

## Getting an AI key
The page links to the right place for each company. Put in about $10 and leave automatic top-up off.

| Company | Default model | Good to know |
|---|---|---|
| Grok | `grok-4.20-0309-non-reasoning` | Reports its real cost. The others are estimates. |
| Claude | `claude-haiku-5-5` | Costs are estimates. |
| OpenAI | `gpt-6-luna` | Costs are estimates. A ChatGPT plan does not include API use. |
| Gemini | `gemini-3.5-flash-lite` | Costs are estimates. Turn on billing: on the free plan Google uses what you send, including your profile, to improve its products. |
| DeepSeek | `deepseek-flash` | Costs are estimates at the peak price. A company in China, and your profile is sent to it with each job. |
| OpenRouter | OpenRouter picks | One key for many companies. Its Auto Router chooses a model for each job within the kit's price limit, and the **Jobs** tab shows which one answered. Only companies that do not collect user data are allowed. |
| Other AI | You type it | Any AI that accepts the OpenAI chat format, such as Mistral. You need its web address, the model name and, if you know them, its prices. |

**AI mode.** One setting decides how your models share the work. The page shows a rough price next to each option.

| Mode | What happens |
| --- | --- |
| Save money | Cheap models score every job. |
| Balanced (default) | Cheap models score every job. A strong model scores the close calls again, and its score counts. |
| Best quality | Strong models score every job. Cheap ones are only the last resort. |

A close call is within 5 points of your line, or held back by one requirement. One key covers all models of that company, and both its cheap and its strong model are tested when you add it. If your account cannot use the strong one, the kit uses another company's strong model. If you have none, the first score stands and the job is marked "Not double-checked". Double-checks stop at $10 a month unless you change it under **Change limits**.

**Test how well the AI scores** scores up to 15 recent jobs with the old questions, the new ones and your strong model, and writes them side by side in the **Scoring test** tab. It changes no results.

**Which model is used.** For each key you have three choices, for first scores and for double-checks separately:
- **Kit picks** (default). The kit uses the company's low-cost model for first scores and its strong one for double-checks, and keeps both up to date. Once a week it asks the company which models it has. A newer model of the same family takes over only after it judges three made-up jobs correctly. The email tells you, and the page has an **Undo**. A model that costs over 1.5 times as much waits for your yes. A model that is being retired is replaced the same way.
- **A model you pick**, with its thinking level. It is tested first and then left alone until the company ends it.
- **Do not use.** For example, keep a Claude key for double-checks only. At least one key has to score every job.

To stop automatic updates, turn off **Keep the models the kit picks up to date** under **Advanced**. Prices that a company does not publish come from OpenRouter's public list and are estimates. Web searches cost extra: up to a few cents each, or less than a tenth of a cent with DeepSeek.

Never put a key in the sheet or in a chat. A key typed into the sheet is removed and not used.

**Primary and secondary.** You can save up to four keys and choose the order with **Make primary**. When the primary fails, the secondary takes over in the same run, for everything: scoring jobs and searching the web for postings. It also steps in for a single job that the primary cannot find or score, before that job goes to the **To do** tab. Each key is tested on both when you add it, and the page shows what it can do. **Other AI** keys can only score, so another key does the searching. The email says so, and the **Jobs** tab names the AI and model that reviewed each job. Failed keys are checked again every day, so the primary takes over by itself once it works. One spending limit covers all of them. The first 10 jobs are also scored by the secondary, so the page can show how often the two agree.

## Where things are
| Place | What it is for |
|---|---|
| **Settings** tab | What you are looking for. Edit column B, or ask your AI chat. Changes apply within 15 minutes, and **Status** names any mistake. |
| **Job kit** page (the menu) | AI keys, the spending limit, checks, and turning daily runs on or off. |
| **Applications** tab | Your tracker, unless you link your own. |
| **To do** tab | Everything that waits for you: matches to apply for or skip, jobs to review, and close calls. |
| **Learning** tab | What the kit learned from your answers. |
| **Jobs** and **Run log** tabs | Every job with its reason, points and reviewer, and every run. |

Keep the sheet private. It holds your profile and job history.

## Every day
- **The email** lists the jobs that fit, those that need your answer, and up to three close calls. Other dropped jobs are only counted, with a link to the **Jobs** tab.
- **To do** holds every job that waits for you: matches, jobs whose full posting could not be found, and close calls. Pick **Interested** to keep it and add it to your tracker, **Applied** once you have applied, **Not for me** to close it with a reason if you like, or **Later** to see it again in 2 days (or the number of days you type as the reason). For a job without a posting you can also double-click the cell and paste the job description, and the kit scores it. **Result** shows what happened within about 15 minutes. Matches without an answer leave the tab after 21 days.
- **Daily follow-up in your AI chat.** On the Job kit page, pick the AI tool that should message you, such as Grok, Claude Duet or ChatGPT, and paste the prompt it gives you there once. For Grok, that is a new automation at grok.com/automations, set to Daily. After that it needs nothing from you: every day, 30 minutes after the run, that tool reads the **To do** tab, sends you a task list and writes your answers back to the sheet. If it cannot edit sheets, you answer in the tab.
- **Learning.** Your answers go to the AI as examples in the next run. Once a week the kit looks for patterns. Small score changes apply by themselves and can be undone in the **Learning** tab. Anything that would hide jobs waits for your yes.
- **Is it running?** The page and the **Kit status** and **Next step** rows say when the next run is and what needs you. **Run now** starts one straight away.

## Your own tracker
Put its link in **Tracker link**. It keeps its format: the kit matches your columns and statuses, shows the match in **Matched columns** and **Matched statuses** where you can correct it, adds rows, and leaves other columns alone. If it cannot edit the sheet, jobs go to the **Applications** tab until it can.

To use the kit's format without losing history, put the link in **Copy an old tracker**. Every row and column is copied and the old sheet is not changed.

**Track applications from email** (off at first) reads new application confirmations in this Gmail and marks those jobs Applied.

## Alerts in another inbox
The kit reads only the Gmail of the account that owns the sheet. In the other mailbox, add a rule that forwards mail from `jobalerts-noreply@linkedin.com`. If you forward by hand, add your address to **Forwarding addresses**.

## Upgrade
Your settings, keys and history stay.
1. Open the script: in the sheet, **Extensions > Apps Script**. An older install opens at [script.google.com](https://script.google.com).
2. Replace all of `Code.gs` with the [new one](https://raw.githubusercontent.com/rajatp17-wq/Job-hunt-kit/main/dist/Code.gs) and save.
3. If you use a web app, choose **Deploy > Manage deployments > Edit > New version** for each. Then open the Job kit page once, so the timer starts using the new code.

## Remove
Choose **Turn off daily runs** on the page, then delete the sheet (and the script project, if it is separate).

## Connect an agent (optional)
Without this, the briefing arrives by email.
1. In the script, choose **Deploy > New deployment > Web app**, **Execute as: Me**, **Who has access: Anyone**. It only answers requests that carry your secret token.
2. On the Job kit page, under **Advanced**, click **Create agent sync token**.
3. In your agent's secret settings, save the token as `JOBKIT_TOKEN` and the web app URL as `JOBKIT_URL`. Never paste either into a chat.
4. Ask your agent to run `node dist/jobkit.mjs status` and to set one daily timer 90 minutes after your run time.
