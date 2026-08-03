# Setup guide

Everything below is done in a web browser. No terminal, no Node, no npm, no
credit card. Budget about 15 minutes for the first run.

---

## Part 1 — Create the Firebase project

### 1. Make the project

Go to <https://console.firebase.google.com> and sign in with any Google
account.

- **Add project** → name it (e.g. `sargam-fest`) → Continue
- Google Analytics: **turn it off**. You do not need it and it adds a step.
- Create project → wait about 30 seconds → Continue

You stay on the free **Spark** plan throughout. If Firebase ever asks you to
upgrade to Blaze, you have wandered into Cloud Functions or Storage — neither
is used here. Back out.

### 2. Turn on Firestore

- Left sidebar → **Build → Firestore Database** → Create database
- Location: pick the one closest to you (`asia-south1` for India,
  `europe-west1` for Europe). **This cannot be changed later.**
- Start in **production mode**. Rules get replaced in step 5 anyway.
- Enable

### 3. Turn on Authentication

- Left sidebar → **Build → Authentication** → Get started
- **Email/Password** → toggle **Enable** → Save

Leave "Email link (passwordless)" off. Nobody in this app has a real email
address — accounts use internal addresses like `judge-3@festlogin.local` that
never receive mail.

### 4. Copy your config into `config.js`

- Click **Project Overview** in the left sidebar, then the **+ Add app**
  button just under your project name
- Choose the web icon `</>`
- App nickname: anything. Leave "Also set up Firebase Hosting" unticked —
  you are deploying elsewhere in Part 2 → **Register app**
- You now see a code block containing `const firebaseConfig = { … }`
- Copy the six values into `config.js` in this folder, replacing every
  `PASTE_…` placeholder.

Already registered an app and need the values again? **Settings** in the left
sidebar → **Project settings** → scroll to **Your apps** → **SDK setup and
configuration** → **Config**.

Save the file. This is the only file you edit.

> These values are public. Anyone can read them by viewing your page source,
> and that is fine — they identify your project, they do not grant access to
> it. All access control lives in the rules you paste in the next step.

### 5. Paste the security rules

This step is what makes the app safe. Do not skip it.

- **Firestore Database → Rules** tab
- Delete everything in the editor
- Open `firestore.rules` from this folder, copy the whole file, paste it in
- **Publish**

### 6. Add the two database indexes

Firestore needs an index for two queries the app runs.

- **Firestore Database → Indexes** tab → **Composite** → Create index
- If you are asked to choose an index type, pick **Structured**. (Vector
  indexes are for AI embedding similarity search and are not used here.)

Index 1:
| | |
|---|---|
| Collection ID | `registrations` |
| Field 1 | `eventId` — Ascending |
| Field 2 | `houseId` — Ascending |
| Query scope | Collection |

Index 2:
| | |
|---|---|
| Collection ID | `scores` |
| Field 1 | `eventId` — Ascending |
| Field 2 | `judgeUid` — Ascending |
| Query scope | Collection |

Each takes a minute or two to build. If you skip this, the app will tell you
which index is missing and give you a link that creates it in one click.

---

## Part 2 — Put the app online

Pick one. All three are free and need no card.

### Option A — Netlify Drop (fastest, about 60 seconds)

1. Go to <https://app.netlify.com/drop>
2. Drag this entire folder onto the page
3. You get a live URL immediately

To update later, drag the folder again. Create a free account if you want to
keep the same URL and set a custom name.

### Option B — GitHub Pages

1. Create a free GitHub account and a new **public** repository
2. **Add file → Upload files**
3. **Important:** open the project folder on your computer, select
   **everything inside it** — `index.html`, `config.js`, the `css` and `js`
   folders, and so on — and drag *those* in. Do **not** drag the outer
   folder itself.
4. Commit
5. **Settings → Pages** → Source: `Deploy from a branch` → Branch: `main`,
   folder `/ (root)` → Save
6. Wait a minute; your URL appears at the top of that page

**Getting a 404?** Open your repository page. You should see `index.html`
listed directly in the file list. If instead you see a single folder you
have to click into first, that is the problem — the files went in one level
too deep. Delete them and re-upload following step 3 exactly.

### Option C — Cloudflare Pages

1. <https://pages.cloudflare.com> → Create a project → Direct Upload
2. Drag the folder → Deploy

### Testing on your own machine first

Opening `index.html` by double-clicking will **not** work — browsers block ES
modules loaded from `file://`. Use any of the three options above, or if you
happen to have Python installed, run `python3 -m http.server` in this folder
and open <http://localhost:8000>.

---

## Part 3 — First run

1. Open your live URL. It redirects to **Set up your fest**.
2. Enter the fest name and choose an Admin password (at least 6 characters).
3. **Write that password down.** There is no "forgot password" email. If it
   is lost, reset it in Firebase console → Authentication → the `admin@…`
   user → three-dot menu → Reset password.

You are now signed in as Admin.

### Recommended configuration order

Work through these in order — later screens depend on earlier ones.

| # | Screen | What to do |
|---|---|---|
| 1 | Settings → Fest details | Grade thresholds, max judge score, registration window |
| 2 | Settings → Categories | Sub-Junior, Junior, Senior, and so on |
| 3 | Settings → Points & grades | Rank ladder for each of the four event classes, plus the shared grade points |
| 4 | Settings → Participant limits | Optional caps on how many events one participant may enter |
| 5 | Settings → Leaderboard | Which point pools count towards the Student Talent board |
| 6 | Accounts | Create Houses, Judges and Co-Admins. Each gets a password you hand over directly |
| 7 | Events | Add competition items, or import a CSV |
| 8 | Participants | Add students, or import a CSV |
| 9 | Schedule | Venues and timings. Leave "visible to public" off until you are ready |
| 10 | — | Give House Managers their passwords; registration is open |

---

## Part 4 — Running the fest

### Before the fest

- House Managers log in and register their participants for events.
- Maximum caps block registration outright, with a message naming the cap.
  Minimums never block — run **Downloads → Compliance report** after the
  deadline to find who is short.
- Admin or Co-Admin adds entries directly too, for latecomers.

### On the day

1. **Registrations** → pick the event → **Assign code letters**. This
   shuffles the entries and gives each a letter. Do this once registration
   for that event is settled — assigning letters locks House Managers out of
   withdrawing.
2. **Registrations** → **Assign judges** for the event.
3. Judges log in on their phones and score. Scores save as they type. If an
   entry does not turn up, either the judge or Admin marks it **Absent** —
   never leave the score blank and never enter zero for a no-show, because
   zero is a real score that earns a grade.
4. **Judging** → Admin can fill in for a missing judge or correct any
   submitted score. The original value is kept for audit.
5. **Judging** → **Finalize event**. This averages, ranks and grades. It
   refuses if any entry has neither a score nor an absence mark.
6. **Results** → tick the events to release → **Preview impact** to see what
   it does to house standings → **Publish**.

Only an Admin can publish. A Co-Admin can do everything up to that point.

### What the public sees

| Page | Shows |
|---|---|
| `/#/results` | House rankings, Student Talent board, per-event tables |
| `/#/lookup` | Search by chest number or name |
| `/#/schedule` | The programme, once you switch it visible |
| `/#/slideshow` | Auto-rotating display for a projector |

Nothing appears until it is published.

---

## Part 5 — Everyday questions

**Someone's score was wrong.**
Fix it in Judging, then Finalize again. If the event was already published,
the public page updates automatically.

**A judge did not show up.**
Admin types their scores in the Judging screen. It counts exactly as if the
judge had entered them.

**An event has no judges at all.**
Fine. The Judging screen gives Admin a single column to fill in.

**We need to undo a publish.**
Results → Unpublish. It disappears from the public pages immediately.

**How do I add points manually for a house?**
Accounts → Houses → Edit → Adjustment points. Negatives deduct.

**Someone forgot their password.**
Accounts → find them → **Password** → set a new one and tell them directly.
Their name, record and data all stay the same.

Behind the scenes this issues a fresh login rather than editing the old one,
because a browser is not allowed to change another user's password — that
needs a server. The side effect is a leftover entry in Firebase console →
Authentication, which is inert and can be ignored or tidied up later.

**How do I print certificates?**
Certificates → Participation certificates. One page per participant listing
every event they entered and how they placed. Winner posters, house rosters
and ID cards are on the same screen. All build from **published** results, so
publish first.

**How do I wipe everything and start again?**
Settings → Danger zone. Type the fest name, enter your password, confirm.
This deletes all data and returns you to the first-run setup screen.

**Can I run two fests in one project?**
No. Create a second Firebase project and deploy a second copy of the folder.

**How do I reset everything for next year?**
Firebase console → Firestore → delete each collection. Then reload the app;
it will offer first-run setup again.

---

## Part 6 — Staying inside the free tier

The free Spark plan allows 50,000 document reads, 20,000 writes and 20,000
deletes per day, and 1 GiB stored. A 600-participant fest uses a small
fraction of that:

| Activity | Rough daily cost |
|---|---|
| Registration day, 600 participants × 4 events | ~6,000 writes |
| Fest day: 100 events, 3 judges | ~11,000 writes |
| 500 spectators checking results all day | ~3,000 reads |

Public pages are cheap because they read one pre-built document per event
instead of every result row. That design is what keeps the numbers this low.

**Watch out for:** leaving the slideshow open on many screens for days
(it refreshes every two minutes), and repeatedly deleting large collections
(20,000 deletes per day).

Check usage any time under Firestore → Usage.

---

## Troubleshooting

**"Could not start" on a white page.**
`config.js` still has placeholder values, or Firestore is not enabled.

**"Missing or insufficient permissions."**
The rules were not pasted, or were pasted incompletely. Redo step 5.

**"The database needs an index for this query."**
Do step 6, or click the link in the browser console — it creates the exact
index needed.

**The login dropdown is empty.**
No accounts of that type exist yet. Admin creates them under Accounts.

**Creating a judge signed me out.**
It should not — the app uses a separate connection for account creation. If
it happens, sign back in; the judge was still created.

**A participant photo shows as a broken image.**
The Drive file is not shared. In Drive: Share → General access → "Anyone with
the link" → Viewer.
