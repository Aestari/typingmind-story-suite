# TypingMind Story Suite — Plain-English Setup & Revert Guide

Welcome to your reorganized **TypingMind Story Suite**! Everything you used before is still here—just faster, lighter, conflict-free, and controlled by one **🧩 Extensions** menu right inside TypingMind.

---

## 1. What's Inside This Folder

* **`tm-core-hub.js`** — The **only link** you paste into TypingMind. It adds the **🧩** Control Hub button, coordinates all tools, and loads only what you switch ON.
* **`modules/`** — Your 7 modular tools (loaded automatically by the Hub):
  * `tm-reading-nav.js` — Reader Typography, Chapter Navigator, and Turn Folder (now with a visible **📖 Read** button).
  * `tm-side-dock.js` — Side Writer Dock (split-screen drafting + Latest Output box).
  * `tm-model-ledger.js` — Page Model Ledger (fixed so opening old chats never mislabels earlier replies).
  * `tm-style-linter.js` — Style Linter & Auto-Patcher (now shows `🤖 Model` tags on offences).
  * `tm-style-studio.js` — Style Studio, Thread Miner & new **📤 Guidelines Update Builder** *(loads on demand only when you open the Linter panel)*.
  * `tm-branch-patcher.js` — Prompt Branch Patcher (surgical splicing, option switching & undo).
  * `tm-docx-exporter.js` — Word (`.docx`) Exporter *(loads on demand only when you click `📄 .docx`)*.
* **`originals/`** — Untouched backup copies of all 9 of your original GitHub Gist scripts.

---

## 2. How to Host & Install (One-Time Setup — ~3 Minutes)

You only need **1 free GitHub Repository** (instead of 9 separate Gists):

### Step A: Upload the Files to GitHub
1. Go to [github.com/new](https://github.com/new) and create a new **Public** repository (for example: `typingmind-story-suite`).
2. Click **"uploading an existing file"**.
3. Drag and drop `tm-core-hub.js` and the `modules` folder (so GitHub has `tm-core-hub.js` at the top level and `modules/tm-*.js` inside the `modules` folder).
4. Click **Commit changes**.

### Step B: Paste Just ONE URL Into TypingMind
Replace `YOUR_GITHUB_USERNAME` and `YOUR_REPO_NAME` in the link below (using jsDelivr, a fast global CDN for GitHub files):

```text
https://cdn.jsdelivr.net/gh/YOUR_GITHUB_USERNAME/YOUR_REPO_NAME@main/tm-core-hub.js
```

*(Example for your username: `https://cdn.jsdelivr.net/gh/Aestari/typingmind-story-suite@main/tm-core-hub.js`)*

1. Open TypingMind → **Settings → Extensions**.
2. **Save a copy of your old 9 Gist URLs** in a notepad file (just so you have them handy if you ever want to switch back).
3. Remove the old 9 Gist URLs and paste your **single new URL** above.
4. Refresh TypingMind!

> **Using GitHub Pages instead?** If you turn on GitHub Pages in your repository's **Settings → Pages → Branch: `main`**, you can use `https://YOUR_GITHUB_USERNAME.github.io/YOUR_REPO_NAME/tm-core-hub.js` instead—updates go live within ~1 minute without waiting for CDN caches!

---

## 3. Daily Use: Controlling Your Extensions Inside TypingMind

Click the **🧩** button in the top-right dock to open the **Story Suite Hub**:

* **1-Click Workflow Modes:**
  * **✍️ Drafting** — Side Writer Dock, Chapters, Model Ledger, Typography & Turn Folder.
  * **🧹 Polishing** — Style Linter, Studio, Branch Patcher, Turn Folder & Model Ledger.
  * **📖 Reading** — Typography, Chapters & Turn Folder with **Read Mode ON** (auto-hides patch clutter).
  * **🛡️ Safe Mode** — Pauses every module immediately (leaving only the `🧩` button).
* **Desktop vs. Mobile Profiles:** Your switches on desktop and phone are saved separately automatically.
* **Testing Future Updates Safely:** In the Hub, expand **⚙️ Channel & Hosting Settings** and switch between **Stable** (`@main`) and **Test / Beta** (`@test` branch on GitHub).

---

## 4. Using the New "Guidelines Update Builder"

To feed flagged AI offences back into your TypingMind Agent's System Instructions or Guidelines:
1. Click **🧹 Linter** in the top dock.
2. Click the **📤 Guidelines** tab.
3. Optionally filter by **✨ Showing New Only** (skips rules already in your current Guidelines) or filter by a specific **🤖 AI Model**.
4. Check the rules you want to keep—each automatically includes your real *"Avoid"* and *"Acceptable exception"* examples.
5. Click **📋 Copy Markdown Block** to paste directly into your Agent's System Instructions, or **🤖 Draft Merged Update in Chat** to have an AI cleanly weave them into your existing Guidelines.

---

## 5. How to Revert Anytime (10 Seconds, Zero Data Loss)

Because your existing threads are never modified and every saved setting uses the exact same browser storage names:
1. Open TypingMind → **Settings → Extensions**.
2. Remove the 1 `tm-core-hub.js` URL and paste your original 9 GitHub Gist URLs back in.
3. Refresh TypingMind.

**Emergency Instant Pause:** At any time, adding `?tm_safe=1` to the end of TypingMind's web address temporarily disables every extension on that tab until you remove it.
