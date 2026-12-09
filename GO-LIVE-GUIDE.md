# Our Table — the complete go-live guide

Written for someone who has never done this before. Follow it top to bottom; do not skip
a phase, and check the **“You should see”** line before moving on. Total time: about
40 minutes without AI, 60 with it.

Phone version of this page: **https://redzidvlp.github.io/Meal/guide.html**

---

## Before you start: the three places involved

| Place | What it is | What lives there |
|---|---|---|
| **Supabase** (supabase.com) | Your database in the cloud | The tables, your recipes, your plan, both logins. Also the AI functions and the AI key. |
| **GitHub** (github.com) | Where the code lives and where the site is built | The app code. Two **secrets** (how the site finds your database) and one **variable** (a switch that says “use the real database”). |
| **Your phone** | Just a browser | Nothing to install from a store. You open a link and add it to the home screen. |

Two ideas that make everything below make sense:

- **A “secret” in GitHub is not a password you type into the app.** It is a value the build
  reads once, at the moment it creates the website. If you change it, the website must be
  rebuilt (Phase 4 explains how).
- **The database key that goes into the website is public on purpose.** It only identifies
  the project; Supabase’s row-level security decides what each signed-in person may read.
  The key that must never be published is the `service_role` / secret key — we never use it
  in the website.

---

## What is still missing — the short list

The code, the site and the connection are already live. Only one thing is left before you
can plan meals for real:

| # | Missing | Where it goes | State |
|---|---|---|---|
| 1 | **The database has not been upgraded yet** — the site will sign you in and then say a table is missing | Supabase SQL editor, one paste | **Do Phase 2 now** |
| 2 | The site's Supabase URL | GitHub → **Secrets** → `VITE_SUPABASE_URL` | already set |
| 3 | The public database key | GitHub → **Secrets** → `VITE_SUPABASE_ANON_KEY` | already set |
| 4 | *(nothing else — the two secrets ARE the switch)* | — | — |
| 5 | A build that contains 2–3 | GitHub → Actions | done |
| 6 | *(optional)* AI provider key, for better recipes and photo reading | Supabase → **Edge Functions → Secrets** → `AI_API_KEY` | optional |
| 7 | The new build on each phone | Open the link → **Update now** | after Phase 2 |

How to tell 2–5 are really done: open **https://redzidvlp.github.io/Meal/** — it shows the
**Sign in / Create account** card and the line *“Your data lives in your private Supabase
household”*. In demo mode it would instead show a kitchen straight away with a yellow
**Local demo** banner. You are therefore not in demo mode.

Nothing else is required. In particular you do **not** need a new Supabase project, a new
database password, a new link, or a new account.

---

## Phase 1 — Find your existing Supabase project (2 min)

You are keeping the project that already holds your logins, so there is nothing to create.

1. Go to **https://supabase.com/dashboard/projects**. If you see several projects, open the one
   the old app was using — the one with tables named `plan`, `eaten`, `water`, `recipe_notes`,
   `meal_swaps` (check **Table Editor**).
2. Write down its **Project URL**: **Project Settings → API → Project URL**.

> **You should see:** a dashboard, and in Table Editor the old tables listed.

> **No such project?** Then you are starting fresh — skip to Phase 2 and use
> `schema.sql` + `seed.sql` instead of the upgrade file; everything else is identical.

The old app will stop working after Phase 2. That is expected: this app replaces it. Your
**email and password keep working**, because logins live in `auth.users`, which is untouched.

---

## Phase 2 — Upgrade the database in one paste (10 min)

One file does everything: it moves the old tables aside (nothing is deleted), creates the new
tables, loads the recipe library, and copies your household, both logins, the planned week,
water and notes into the new structure.

### 2a. Copy the file

Open this address — it is plain text, no buttons to hunt for:

`https://raw.githubusercontent.com/redzidvlp/Meal/main/supabase/upgrade-existing-project.sql`

`Ctrl+A` / `Cmd+A`, then `Ctrl+C` / `Cmd+C`.

“Running a file” always means **copy its text, paste it, press Run**. The SQL editor cannot
open files — that is exactly what your earlier `syntax error at or near "upgrade"` was: it ran
the *filename* as if it were SQL.

### 2b. Paste and run

1. Supabase → left sidebar **SQL Editor** → **New query**.
2. Paste. Press **Run** (`Ctrl+Enter`). It takes 10–30 seconds.
3. Scroll to the **last result table**.

> **You should see:** one table starting with `table | households | ok | —`. Every one of the
> 13 table rows must say **ok** and **—**. Below them: `row count` rows showing your household,
> your 2 profiles, 38 recipes, and the number of planned meals carried over (for a full week,
> 26–28). The very end shows `project | database | postgres` and your number of auth users.

What the result tells you:

| In the table | Meaning |
|---|---|
| `ok` and `—` everywhere | Done. Go to Phase 3. |
| `MISSING TABLE` on one row | The paste was cut short — run the same file again; it is safe. |
| `detail` lists columns | The paste was cut short or an old table survived; send me the row. |
| Red error | Stop; send me the text. Nothing was half-applied because the scripts are idempotent. |

### 2c. What happened to your old data

- Old tables are **moved**, not dropped, into a schema called `legacy`. You can look at them in
  Table Editor → schema dropdown `legacy`. Delete them later with
  `drop schema legacy cascade;` when you are sure.
- Carried over: household name and id, invite code (if the old project had one), both profiles
  and names, the variant chosen for each day (as the matching day menu), “eaten” ticks, water,
  and notes matched by dish name.
- Not carried over: custom swapped meals from the old app; those days show the menu dish.
- Re-running the file is safe and changes nothing that is already there.
- Re-run it after **every** app update that mentions the database — each release may add a
  table or a column. The app tells you when it needs one: a **🧱 Finish the upgrade** banner
  above the tabs, or a save that says the database is missing an update.

---

## Phase 3 — Get the two values the website needs (3 min)

1. Left sidebar → **Project Settings** (gear) → **API** (some dashboards call the page
   **API Keys**).
2. Copy these two things into a temporary note:
   - **Project URL** — looks like `https://abcdefghijkl.supabase.co`
   - **anon public** key — a long string starting with `eyJ…`
     (newer projects may show **Publishable key** starting with `sb_publishable_…` — use that
     one instead; either works.)
3. **Do not copy** `service_role` or **Secret key**. If you ever paste that into a website or
   a chat, rotate it immediately.

> **Security, in one line:** the anon/publishable key is designed to be visible in a browser;
> the service_role key bypasses all protections and stays inside Supabase only.

### 3b. Make sign-up painless for two people (recommended, 2 min)

Supabase’s free email sender allows only a couple of emails per hour, which is enough to
block your partner’s registration.

1. Left sidebar → **Authentication** → **Sign In / Providers** → **Email**.
2. Turn **Confirm email** **off**. Save.
3. Still in Authentication → **URL Configuration**:
   - **Site URL:** `https://redzidvlp.github.io/Meal/`
   - **Redirect URLs:** add `https://redzidvlp.github.io/Meal/`

Without this step, after pressing *Create account* you may see
“Account created. Confirm your email” and never receive the mail.

---

## Phase 4 — Teach GitHub where the database is (8 min)

The site is built by GitHub Actions from `.github/workflows/deploy.yml` — the only workflow
that publishes the phone link. It builds against Supabase whenever the two secrets below
exist, and falls back to the labelled demo household when they do not, so the link always
opens.

### 4a. The two secrets

1. Open your repo: `https://github.com/redzidvlp/Meal`
2. **Settings** (top bar of the repo, not your account) → left sidebar
   **Secrets and variables** → **Actions**.
3. Stay on the **Secrets** tab → **New repository secret**:
   - Name: `VITE_SUPABASE_URL` → Secret: the **Project URL** from Phase 3 → **Add secret**
   - **New repository secret** again: Name: `VITE_SUPABASE_ANON_KEY` → Secret: the
     **anon/publishable** key → **Add secret**

Names must match exactly, including the `VITE_` prefix and capitals.

### 4b. There is no switch any more

Two secrets are the whole configuration. If both exist, the deploy builds against Supabase;
if neither exists, it builds the safe demo. To go back to demo for a while, delete both
secrets — but never keep only one of them: the workflow stops with an error instead of
publishing a broken link.

### 4c. Build and publish

1. Repo → **Actions** tab → left column **Deploy to GitHub Pages**.
2. **Run workflow** (right side) → branch `main` → **Run workflow**.
   (If the button is missing, the workflow has not reached `main` yet — use the link instead.)
3. Wait ~1 minute for a green tick. Open the run: the step **Check the Supabase configuration**
   says either *“Building against Supabase at …”* or *“No Supabase secrets found — DEMO”*.

> **You should see:** the site at **https://redzidvlp.github.io/Meal/** opens with a sign-in
> screen and **no** yellow “Local demo” banner. If the banner is still there, open the run and
> read that check step — it names the reason.

---

## Phase 5 — Open the kitchen with your old login (5 min)

Because the migration kept your profiles, **do not create a new kitchen**.

1. Open the link → **Sign in** with the email and password you already used in the old app.
   - If you never created an account (the old app may have been opened only on one device),
     use **Create account** instead; you will be asked to create a kitchen.
2. The app should land straight on this week's plan, with the migrated meals, water and notes.
3. Open **⚙️ Settings** → the **invite code** is there.
   - Your partner also just signs in with her old password — she is already in the household.
   - If she is new, she creates an account and chooses **Join kitchen** with that code.
4. Mark a meal eaten on one phone; the other phone updates within a second or two (the
   realtime connection).

> **You should see:** the plan filled from the old week, both names in Settings, and no
> “Create kitchen” screen.
>
> **If “Create kitchen” appears:** the old `profiles` table was empty in that project, so
> there was no login to carry over. Create the kitchen once and invite your partner — the
> rest of this guide still applies.

> **You should see:** two people listed (e.g. *Regita*, *Ieva*), a shared week, and a
> shopping list already filled from the plan.

---

## Phase 6 — Put it on the home screen (2 min per phone)

It is a website that behaves like an app; no store, no install file.

- **iPhone (Safari):** open the link → **Share** → **Add to Home Screen** → Add.
- **Android (Chrome):** open the link → **⋮** menu → **Install app** / **Add to Home screen**.

From then on it opens without a browser bar. The first launch downloads ~0.4 MB and then
works from the phone’s cache; later launches are immediate.

---

## Phase 6b — The recipe book (2 min to learn, then it is just tapping)

The recipes the picker offers live in **one list**, and that list is now a tab of its own:
**📖 Recipes**, the second icon in the bar at the bottom.

**What is on the screen.** Every recipe the kitchen can cook, your own first and the shared
library ones after them. The badge at the top says how many are yours, e.g. *“3 of 41 are
yours”*. The search box finds a dish by name or by an ingredient, and the two rows of chips
narrow it by meal type (breakfast, lunch, snack, dinner) and by label (*Low-FODMAP*,
*Gluten-free*, your own labels). Every row says where it is used: **📅 planned 2× this week**.

**Add a recipe.** **＋ New** at the top right of the tab — the same sheet the picker opens.
Saved, it is in the book and in the picker immediately; there is no separate “publish” step.

**Have the recipe already written? Paste it once.** At the top of the editor there is
**📋 Paste a recipe**. Copy the whole thing — a cooking site, a message from a friend, the
answer an AI wrote — and drop it in the box: title, “Serves 2”, a list of ingredients, the
method and “420 kcal, 18 g protein…” all in one go. **Read it into the form** then fills the
name (both languages, when the text has both), prep time, every ingredient row with its
amount and unit, the method, and the four nutrition boxes. Nothing is saved until you press
**Save**, so the pasted draft is still yours to correct.

> **Where the numbers come from matters, and the app says so.** If the pasted text contains
> a nutrition line — *420 kcal · 18 g protein · 48 g carbs · 17 g fat*, in English or
> Lithuanian, written either way round, in kcal or kJ — those numbers are used exactly as
> written. If there is no nutrition line, the app works the calories out from the
> ingredients using the same food table the offline recipe generator uses, and the note tells
> you how many ingredients it recognised and **names the ones it could not count** (“olive
> oil, tofu; turmeric could not be counted”). Check those totals before saving rather than
> trusting a number that was a guess.

**Spoons: tsp and tbsp.** The recipe editor’s unit picker now offers **tsp (5 ml)** and
**tbsp (15 ml)** next to g, ml and vnt. You can write “2 tbsp olive oil” and keep it that way:
the recipe shows the spoon, while the shopping list and the pantry add it up in millilitres,
because that is what a bottle is sold in. Mark the dish eaten and the millilitres leave the
pantry; undo it and exactly the same millilitres come back. The pantry and shopping list
themselves stay in **g / ml / vnt** — a spoon is how a recipe is written, not how a shelf is
counted. A **cup**, a **handful**, a **pinch**, **cloves** and **slices** in a pasted recipe are
turned into the grams or millilitres they stand for (1 cup = 240 ml, a handful ≈ 30 g,
a pinch ≈ 0.5 g), so nothing on the shopping list is a mystery measure.

**Change a recipe.** **✏️** on its row. The editor opens with everything already filled in and
**Save** writes over the same recipe, so every meal already planned with it changes too — and
so does the shopping list, because it is built from the recipes in the plan.

**Bored of a recipe? Take it out of the pool.** Two buttons, two different promises.

**🚫 — the polite exit, on every row.** *“Never offer this dish again?”* It tells you what it
costs *before* you decide: *“‘Avocado toast’ will stop appearing in the picker and the
sous-chef, and leave the 1 planned meal(s) this week. You can put it back from 🚫 Removed at
any time.”* Confirm and it is gone from the picker, the sous-chef, the plan, the day menus
and the shopping list at once. For a **📚 library dish this is the only exit**, because the
recipe belongs to everyone: nothing is deleted, only *your kitchen* stops offering it. The
other household keeps cooking it, exactly as before.

**🗑 — the real delete, on your own recipes only.** Same warning, and then the recipe row
itself is deleted (plus its planned meals and notes). Its ingredients leave the shopping list
on the next visit. Your pantry numbers and every other recipe are untouched.

> **Nothing is deleted by accident.** Both buttons ask first, name the dish, and say how many
> planned meals this week they empty. If nothing is planned with it, the question says so
> instead of pretending the week changes.

**🚫 Removed — the way back.** The chip at the top of 📖 Recipes opens the list of everything
you took out, each row still showing the dish’s real name and emoji. **↺ Put back** makes it
offer itself again everywhere; the meals it used to fill stay empty, because a week you
already changed should not rearrange itself behind your back. A **deleted** own recipe is
rebuilt from a snapshot kept with the marker — same name, ingredients and method — so even
🗑 is recoverable.

**The 📚 library.** Recipes marked **📚 library** are shared by everyone using the app; they
are read-only on purpose, so nobody can delete a dish the other household still plans. They
show a 📚, never a 🗑 — use **🚫** to stop offering one. Tap **✏️** on one and the editor opens
with a green note: *“Library recipes are shared read-only. Saving creates your own editable
copy.”* **Save** makes your copy — the original stays in the list for everyone, and your copy
(no 📚) can be deleted like any other. That is the whole distinction: **📚 = shared, 🚫 = out
of your pool, no 📚 = yours, with a real 🗑**.

**From the picker.** When you are choosing a meal and realise a recipe needs fixing, the
**⚙️ Manage** button next to the search box jumps straight to 📖 Recipes — the picker closes
by itself, so there is no sheet left open behind you.

**Speed.** Choosing a meal now paints the day before the write finishes; the save happens in
the background and the screen reconciles a moment later. That is why the tab bar no longer
feels like it is thinking.

---

## Phase 7 — The AI agent (optional, 15 min)

The app works without this: suggestions, new recipe ideas and photo reading all have an
offline fallback. The AI simply writes nicer, more varied recipes and reads photos properly.

### 7a. Get an API key

Use an **OpenAI-compatible** provider. The simplest is OpenAI:

1. https://platform.openai.com → sign in → **API keys** → **Create new secret key**.
2. Copy it once (starts with `sk-…`), keep it private.
3. OpenAI requires a payment method with a few dollars of credit. Each recipe costs a
   fraction of a cent.

(OpenRouter works too: key from openrouter.ai, and later set `AI_BASE_URL` and `AI_MODEL`.)

### 7b. Put the key into Supabase (never GitHub, never the app)

1. Supabase → **Edge Functions** → **Secrets** (older dashboard: Project Settings →
   Edge Functions → Secrets).
2. **Add new secret**: Name `AI_API_KEY`, Value: your `sk-…` key. Save.

Optional extras, same screen: `AI_MODEL` = `gpt-4o-mini`, `AI_BASE_URL` =
`https://api.openai.com/v1`, `ALLOW_ORIGIN` = `https://redzidvlp.github.io`.

### 7c. Deploy the two functions

**Without installing anything (recommended):**

First, get the code onto your clipboard — this step is the same every time:

1. Open this address in the browser address bar:
   `https://raw.githubusercontent.com/redzidvlp/Meal/main/supabase/functions/recipe-ai/index.ts`
   It is a **plain page of code**, not a download and not a menu.
2. `Ctrl+A` / `Cmd+A` (select everything on that page), then `Ctrl+C` / `Cmd+C`.

> The address is **not** the code. Pasting the link into the Supabase editor gives
> you a function whose whole body is one URL — it deploys, and then fails every
> time. Always copy the *text of the page* the link opens.

Then, the first time:

3. Supabase → **Edge Functions** → **Deploy a new function** → **Via editor**.
4. Name it exactly `recipe-ai`, delete the sample code, paste → **Deploy**.
5. Then do the same for the second function: copy
   `https://raw.githubusercontent.com/redzidvlp/Meal/main/supabase/functions/nutrition-scan/index.ts`,
   **Deploy a new function** → **Via editor**, name it `nutrition-scan`, paste, **Deploy**.
6. Leave **Verify JWT** ON for both (the app sends the signed-in user’s token).

### 7c-bis. Keeping it fresh — updating a function you already deployed

Not a new function. Not a new name. You are replacing the code inside the one the
app already calls.

1. **Copy the code.** Open
   `https://raw.githubusercontent.com/redzidvlp/Meal/main/supabase/functions/recipe-ai/index.ts`
   → `Ctrl+A` / `Cmd+A` → `Ctrl+C` / `Cmd+C`. (The page itself is the code.)
2. **Open the function you have.** Supabase → **Edge Functions** → tap **`recipe-ai`**
   in the list. *Not* “Deploy a new function” — a second function with a different
   name is never called by the app.
3. **Select everything in the editor.** Click inside the code, `Ctrl+A` / `Cmd+A`.
   The blue selection must cover the whole file. If you paste without selecting
   first, you end up with two `Deno.serve` blocks and the deploy fails with a
   syntax error.
4. **Paste** (`Ctrl+V` / `Cmd+V`). The editor now shows the new file, starting with
   the comment `// Supabase Edge Function: recipe-ai`.
5. Press **Deploy** (the button may say **Deploy updates**). Wait for the green tick,
   about ten seconds.
6. Repeat 1–5 for `nutrition-scan` and
   `https://raw.githubusercontent.com/redzidvlp/Meal/main/supabase/functions/nutrition-scan/index.ts`.

Nothing else has to be redone: `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` and
`ALLOW_ORIGIN` are **secrets and settings**, stored beside the code rather than in
it, so they survive a redeploy untouched.

How to know it worked: open the app → **✨ Sous-chef** → **✨ Generate recipe**. If the
AI still cannot answer, the card now names the cause (“…rejected the key”, “…quota is
used up”, “…refused the request”) instead of the old shrug. The table in *If the AI
says it did not answer* (below) maps each message to its fix.

If the card still says only “did not answer”, the function stopped before it could
answer at all: Supabase → **Edge Functions** → `recipe-ai` → **Logs**, and read the
last line of the last invocation.

What the current version adds:

- the **“Anything you feel like?”** line is sent to the model and treated as a hard
  requirement — ask for curd and it must be in the ingredients;
- a **Ready in** budget is passed through as “ready in N minutes or less”;
- if the model ignores it, the function asks again once, and the app falls back to the
  built-in engine, which is now guaranteed to include the ingredient you named;
- rerolling also avoids the ingredients of the last few ideas, so you stop getting the
  same dish with one vegetable swapped.

Without the update the app still works: it notices the model ignored your wish and
answers with the offline engine instead — so you get your curd either way.

### 7c-sexies. Your own product, straight from the package

This is the one that makes the sous-chef cook with **your** vegan ham, not an
average one.

1. **⚙️ Sous-chef → ⭐ Must include → ＋ My product.**
2. Either **📷 Photograph the label** — frame the nutrition table, the AI reads
   it and fills the four numbers — or paste the table into **Paste the label**
   and press **🔍 Read the label**. Both pick out the product name, the pack
   size and the numbers a meal calculation needs.
3. Check them, press **Save product**. It is pinned to the current idea
   straight away, and it stays on the **🏷️ My products** shelf for every later
   meal.

The photo is a one-time input:

* The picture is downscaled on the phone, sent **once** to your own AI function,
  and the numbers are copied into the form.
* Then the picture is **deleted**. It is not saved on the phone, not uploaded to
  the database, not attached to the product and not attached to any recipe.
  The sheet says so when it is done.
* If the AI function is not deployed (Phase 7 skipped), the camera still works
  as a reminder of what to type: the sheet shows the type-in box instead.

**Where your products live.** In your own database, in a table called
`products`, one row per household member who added it. Nothing is sent to the
AI when you save one. They never appear in the week at random — a product only
enters a meal when you pin it. The shelf under **Must include** lists all of
them, with kcal and protein, so the ham and the bread you use are exactly what
gets cooked.

Lithuanian and English labels both work, kJ is converted, and a label printed
“per portion” or “per slice” is scaled to 100 g automatically.

What is read and what is not:

| On the label | Used? |
|---|---|
| Energinė vertė / Energy → kcal (or kJ) | **yes** — this is the calorie number |
| Baltymai / Protein | **yes** — this is what the protein target is fitted against |
| Angliavandeniai / Carbohydrate | **yes** |
| Riebalai / Fat | **yes** |
| Sočiosios riebalų rūgštys, Cukrūs, Druska (saturates, sugars, salt) | no — they do not change the calorie or protein fit |

So of the nine lines on your label, four are needed: **220 kcal, 24.3 g protein,
8.4 g carbs, 9.5 g fat**, all per 100 g. The pack size (80 g) is kept only to
remind you what one pack is.

If the printed energy disagrees with what the macros add up to by more than a
quarter, the app trusts the macros — that keeps every meal total self-consistent.

### The camera next to the day menu — what it is for

It photographs a **plate**, not a label. Use it when you ate something the app
has never heard of — a restaurant dish, a friend's soup, a bakery thing — and
you want the week to know roughly what it was.

1. **Plan → 📷.** The sheet opens on 🍽️ **Meal** (the label reader is the
   second tab, the one the product sheet uses).
2. Take the photo. The AI estimates kcal, protein, carbs and fat of what it can
   see — no barcode, no packaging, so the numbers are an estimate, and you get
   to correct every one of them.
3. Press **✓**, check the name and the portion, **Save**. The meal lands on the
   day you were looking at, and it is saved to your recipe book too, so the same
   dish is one tap away next time.
4. The picture is deleted as soon as the numbers arrive, exactly like a label.

The camera guesses the meal slot from the clock when it opens (before 11:00
breakfast, before 15:00 lunch, before 18:00 snack, otherwise dinner). If that
is wrong, change the slot in the draft before saving.

### How you use it — the one question that keeps ideas sensible

A pack of sliced ham is not the same ingredient as a block of tofu. Under
**🍽️ How you use it** in the same sheet, tap the dishes this product belongs in:

🥪 Sandwich · 🌯 Wrap · 🍕 Pizza · 🥗 Salad · 🍚 Bowl · 🍝 Pasta ·
🍲 Stew / soup · 🍳 Pan-fried · 🔥 Oven · 🥞 Breakfast · 🧊 Cold · 🍰 Sweet

Those answers decide the **shape** of every idea built with it:

- pick sandwich, wrap, pizza, salad → you get a toasted sandwich, a wrap, a
  flatbread pizza or a salad — at lunch *and* at dinner;
- it will never be dropped into a stew, curry, roast or pan-fry, even though
  those are perfectly good shapes for tofu;
- if the meal type you chose has no shape that fits (a slice at breakfast, with
  only breakfast shapes available), the card says *“No typical way to use this
  ingredient in this meal”* instead of pretending;
- leave it empty and the app behaves as before — any shape is allowed.

The pizza shape is new: a tortilla base, tomato sauce, your product and
vegetables, 12 minutes at 220 °C. It is offered at lunch and dinner.

Matching by hand: a product saved as “Vegan ham slices” is found by typing
`vegan ham`, `my vegan ham` or the full name in the wish box. It is also on the
**🏷️ My products** shelf under Must include, with its kcal and protein: tap it
there and it is pinned for the next idea, tap again and it lets go. That shelf
is where “the ham and the bread I actually buy” live — no typing, and no doubt
about which product the sous-chef used.

Nothing is picked at random: a saved product is only used when you ask for it.

**The shelf is one line.** However many products you save, they sit in a single
row that scrolls sideways, with the count next to the heading. Your card stays
the same size; nothing is pushed off the screen. Long packaging names are cut
with “…” inside their chip — tap one and it is still the whole product that is
pinned. **⚙️ Manage** opens the list, where every name is shown in full.

**Editing a product.** ⚙️ Sous-chef → **🏷️ My products** shelf → **⚙️ Manage** →
**✏️** on the row. The sheet fills with what is saved: name, the four numbers,
the pack size and the dishes it belongs in. Change anything — a typo in the
name, a wrong calorie, the uses — and press **Save changes**. It stays the
*same* product: if it was pinned, the pin is still there and still points at it.
Editing never creates a second copy.

**Removing a product.** ⚙️ Sous-chef → **🏷️ My products** shelf → **⚙️ Manage**
(or **＋ My product**, which opens the same sheet). The list of what you have
saved is the first thing on that sheet, with a ✕ on each row. Press ✕ and the
row asks **“Remove this product?”** — nothing is deleted until you press
**Remove**, so a stray tap cannot throw away a label you just typed in. If the
product was pinned, the pin disappears with it, so the next idea cannot be
built around something that no longer exists. Deleting a product never touches
a recipe you already saved.

**Closing a sheet.** Every sheet that slides up from the bottom — a recipe, a
product, the day camera — can be pushed back down the way a phone sheet should:
put your thumb on the little grey bar at the top (or anywhere on the title bar)
and swipe down. Pull it about a fifth of the way, or give it a quick flick, and
it closes; a short pull springs back. Dragging inside the text itself scrolls
the recipe, as it should — and when the recipe is already scrolled to the top,
the same pull closes the sheet too. If a phone ever disagrees about that last
part, the bar and the title bar always do the job. The ✕ in the corner and
**Close** at the bottom work exactly as before.

> **First time only:** this adds one table and one column, so the upgrade SQL
> has to run once more. Supabase → SQL editor → paste
> `https://raw.githubusercontent.com/redzidvlp/Meal/main/supabase/upgrade-existing-project.sql`
> → Run. It is idempotent, keeps every login and every meal, and ends with the
> `doctor.sql` report where `products` must say `ok`. Then reload the app.
> Without it the sheet says *“This project has no products table yet”*.

### 7c-ter. How the sous-chef is laid out

The whole page is one card, read top to bottom:

1. **Anything you feel like?** — type a few ingredients, or a sentence.
2. **Ready in** — *Any time*, 15, 20 or 30 minutes.
3. **Meal type** — breakfast, lunch, snack or dinner.
4. **Course** — either, sweet or savoury.
5. **Rules** — high protein, low-FODMAP, prefer what is in the pantry, skip repeats.
6. **✨ Generate recipe**, with **Will make:** directly underneath.

Nothing on this page changes a recipe you already have. The result appears as its own card
below; **Review & save** is the only thing that puts it into your recipe book. The
**Start from a meal I already planned** line at the bottom is optional and starts closed —
it only copies calories and meal type, never the dish.

Under the Generate button, the “From your own recipe book” list is a separate thing: it
scores recipes you already own against the same targets, for the nights you would rather
reuse something.

### 7c-quinquies. “Make something with this ingredient”

Under the wish box there is a **⭐ Must include** row. It is the direct answer to
*“build me a meal around this product, but keep it in my calories and protein.”*

1. Tap the box (or the **▾** beside it): a list of ingredients opens with their
   calories and protein. Type anything and the list narrows as you type — one
   tap pins the ingredient. The same list works on a phone; it is drawn by the
   app, not by the browser, which is why it no longer matters what you open the
   page in. Something the list does not know (a brand, a spread) can still be
   typed and pressed **＋ Add** — it goes to the model as a hard requirement.
2. The pinned ingredient appears as a chip with a ✓, which means the app knows
   its nutrition and will do the maths with it. Up to five.
3. Set your calories and (under *More nutrition*) the protein you want, then press
   **✨ Generate recipe**. The calorie box can be emptied while you retype it:
   clear it, type `450`, and it stays 450 — not 0450. If you leave it empty, 500
   is used and the line under the button says so.

What the engine does with it, in this order:

- the named ingredient is **locked into the plate** — it is never quietly swapped out;
- the calorie ingredient (oil, seeds, grain) is scaled so the plate lands on your target;
- the protein ingredient — which is your pin when it is the protein — is grown until it
  meets the protein target, up to a sensible ceiling;
- if the plate still lands outside the range, it is rejected and another shape is tried.

The card then tells you exactly what happened, in one of four short lines:

| Line on the card | Meaning |
|---|---|
| ✓ **With** Vegan meat | It is in the dish, inside your range |
| ⚠ **Built without** … | A name the app does not know; only the AI function can cook with it |
| ⚠ **Slightly outside your calorie range** | The pin is dense (e.g. 150 g of it already fills the plate). It kept your ingredient instead of dropping it |
| ⚠ **Protein is 22 g of your 30 g target** | The pin is light in protein; adding more would break the calorie ceiling |

Names with no ✓ (like a brand-specific spread) are still accepted — they go to the
AI function as a hard requirement. Without a working AI function the card says
**Built without** instead of pretending.

The quick suggestions and the full list cover 25 protein ingredients, including
vegan meat, tempeh, seitan-style products, all common beans and peas, falafel,
skyr, ricotta, cheddar and mozzarella.

### 7c-quater. What the sous-chef can be asked for

Type into **“Anything you feel like?”** the way you would say it out loud:

- an ingredient — `curd`, `chickpeas`, `varškė` (it must end up in the recipe)
- something to leave out — `no mushrooms`, `be svogūnų`
- a kind of dish — `sweet`, `dessert` (builds a dessert, not a savoury plate)
- a modifier — `lactose free`, `quick`, `high protein`
- a product you saved from its own label — `vegan ham`, `my protein yoghurt`

“Vegan meat”, “plant-based steak” and “soy mince” are understood as vegetarian
products; plain “meat”, “chicken” or “steak” is still refused by the vegetarian guard.

The chips under the box show what it understood, and **Will make:** under the Generate
button says what will be cooked. If a chip is wrong, change a word — the app only acts on
what it recognised, it does not guess silently.

`lactose free curd` is the one combination worth knowing: curd is dairy, so the app keeps
your curd and asks for the lactose-free version of it rather than swapping it out.

### 7d. Prove it works

1. Open the app → **✨ Sous-chef** → press **✨ Generate recipe**.
2. The small badge on the idea card must read **🤖 AI recipe**.
   If it says **✨ Offline idea engine**, the card now says why, in one line:
   - *“The AI function is not set up…”* → step 7a–7c was skipped (no function, or no key).
   - *“The AI function did not answer…”* → the key is wrong, quota is empty, or the
     function was updated but not redeployed.
   - *“The model’s answer did not match what you asked for…”* → the function is running,
     but it produced something the app refused (missing your ingredient, or a savoury
     dish when you asked for sweet). Reroll; the offline engine is already giving you a
     correct recipe in the meantime.
3. Press **🎲 Reroll** — a different dish must appear.
4. Plan tab → **📷** (next to the day menu) → photograph the plate → the AI
   estimates calories and protein for what is in the photo → press **✓** →
   check the draft → **Save**. The meal appears on that day, with its numbers.

---

### If the AI says it did not answer

The card under the idea now names the cause, so the fix is usually one line:

| What the card says | What it means | What to do |
|---|---|---|
| **…rejected the key (HTTP 401/403)** | The provider refused `AI_API_KEY` | Supabase → Edge Functions → Secrets → `AI_API_KEY`; paste a fresh key, redeploy `recipe-ai` |
| **…quota or rate limit is used up (HTTP 429)** | The key works, the account is empty or throttled | Wait, or check the plan on the provider's dashboard |
| **…refused the request (HTTP 400/404)** | Usually the model name | Leave `AI_MODEL` unset (the default is `gpt-4o-mini`), or set a model your key can use |
| **…could not be reached at all** | No function, no network, or an origin the function does not allow | Check that `recipe-ai` is deployed; open the app from its own address |
| **…answer could not be read** | It replied with something that was not the JSON asked for | Press ✨ again — the function asks a second time by itself |
| **The AI function is not set up** | No `AI_API_KEY` at all | Phase 7b |

The reason only appears in full after you redeploy both functions once — the
older deployment could only say “did not answer”. The redeploy is the copy-and-paste
recipe in **7c-bis**: open the link, select all, copy, select all inside the
function’s editor, paste, Deploy.

Two other things the function now does by itself: it retries without
`response_format` when a provider refuses that field (some OpenAI-compatible
providers do), and it unwraps an answer that came back inside a ``` fence.
Either of those used to be a silent “did not answer”.

---

## Phase 8 — Prove the update button works (2 min)

This matters to you: your partner must never see changes without pressing a button.

After any future deploy, her phone shows a full-screen card **“A fresh version is ready”**
with **Update now** / **Later**. If she presses Later, the old version keeps running and her
week, pantry and shopping list stay exactly as they are.

To see it once deliberately: make a tiny change (or ask me to), let the workflow go green,
then open the app on a phone that already has it installed. Settings shows the running
**build id** (short commit hash) so you can compare phones.

---

## Phase 9 — Optional: let Supabase read the repository itself

Your screenshot (Supabase → Integrations → GitHub) is a *different* feature from Phase 4:

| It does | It does not |
|---|---|
| Apply `supabase/migrations/*.sql` to your database when commits reach the production branch | Provide `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` to the website |
| Deploy Edge Functions declared in `supabase/config.toml` | Store your AI key |

So it never replaces Phase 4 or 7b. It is only worth enabling once you stop wanting to paste
SQL by hand — and it only does something when `main` contains a `supabase/migrations/` folder
(the working branch has one prepared; `main` does not yet).

---

## If something goes wrong

The app names the failure instead of saying “refresh to retry”. Match the title on screen:

| On screen | Real cause | Fix |
|---|---|---|
| **The database is missing tables** (lists a table) | Phase 2 skipped or partially run | Run `upgrade-existing-project.sql` again, then `doctor.sql` |
| **This build has the wrong Supabase key** | Secret pasted wrong / belongs to another project | Re-do 4a with the URL and anon key of the *same* project, then 4c |
| **Your sign-in expired** | Account from a different project, or session invalid | Sign out, sign in; if it repeats, check that the secrets are from this project |
| **The Supabase project is paused or unreachable** | Free projects pause after ~a week idle | Supabase dashboard → Restore project |
| **No answer from Supabase** | Wi-Fi, VPN, ad-blocker, or the project URL is wrong | Try mobile data; re-check 4a |
| **The database said no** | Row-level security blocked the account | Confirm the account joined a kitchen; re-run `schema.sql` |
| **“This project has no products table yet”** | the newer upgrade SQL has not been run | paste `upgrade-existing-project.sql` again (Phase 2), then reload |
| **“This change cannot be saved yet: the database is missing an update ({table})”** | the project is one paste behind — a table or a column this feature needs is not there. Reads still work, which is why the kitchen opens; the write is the first thing to notice | paste `upgrade-existing-project.sql` again (Phase 2), then retry. A **🧱 Finish the upgrade** banner appears above the tabs at the same time; it goes away by itself once the paste has run and the page is reloaded |
| Can’t scroll a recipe to the bottom, or the plan moves behind it | fixed in this release — reopen the app so the new build is used | close the app fully and reopen; if it persists, the phone is on an older build |
| Yellow **Local demo** banner after going live | the deploy built without the Supabase secrets (check the **Check the Supabase configuration** step) | Do 4a, then 4c again |
| Your phone shows demo data but the site works on a laptop | the installed app kept an older demo build in its cache | close the app fully and reopen it; if the yellow banner stays, remove the home-screen icon and add it again |
| `syntax error at or near "upgrade"` | The *filename* was run instead of the file’s text | Open the `raw.githubusercontent.com` link → select all → paste |
| `MISSING TABLE` in Phase 2’s last table | Paste cut short, or an older run stopped halfway | Run the same file again — it is idempotent |
| “Account created. Confirm your email.” and no email | Confirmation is on / free email limit | Phase 3b: turn Confirm email off, sign in again |
| Generate shows **Offline idea engine** | AI key or function missing | Phase 7b and 7c; redeploy both functions after changing secrets |
| I cannot delete a 📚 recipe | it is shared — the other household may still cook it | use **🚫** instead: it leaves *your* pool and is restorable from **🚫 Removed** (Phase 6b) |
| A dish I took out is not offered any more | that is the point — it is in **🚫 Removed** | open **🚫 Removed** in 📖 Recipes and tap **↺ Put back** |
| A menu card says “🚫 1 removed” | the menu points at a dish your kitchen hid | apply it anyway (that slot stays empty), or put the dish back first (Phase 6b) |
| A tap still feels slow on mobile data | the write is waiting for the network, not the screen | the screen is already updated; if it takes longer than ~2 s the connection is the cause — nothing is lost, the save retries on the next visit |

When asking for help, send: the connection screen with **Details** open, the result of
`doctor.sql`, and the failed step from the **Actions** tab.

---

## Where each value lives — one-page cheat sheet

| Value | Correct home | Where you find it later |
|---|---|---|
| Database URL | GitHub → Settings → Secrets and variables → Actions → **Secrets** (`VITE_SUPABASE_URL`) | Supabase → Project Settings → API |
| Database anon key | GitHub → same **Secrets** (`VITE_SUPABASE_ANON_KEY`) | Supabase → Project Settings → API |
| “Use the real database” switch | none — the two **Secrets** are the switch | — |
| AI provider key | Supabase → **Edge Functions → Secrets** (`AI_API_KEY`) | OpenAI / OpenRouter dashboard |
| Database password | Your password manager only | Not needed day to day |
| Invite code | Inside the app: Settings (visible to both partners) | — |
| `service_role` / secret key | **Nowhere.** Never in GitHub, never in chat | — |

---

## Appendix A — From zero, with no old project

Only if Phase 1 found nothing. Everything else in this guide is unchanged.

1. **Create the project** at https://supabase.com/dashboard/projects → **New project**.
   Region: the one closest to you (e.g. *Frankfurt*). Save the database password in your
   password manager; you will not need it again.
2. **SQL Editor → New query**, paste **`supabase/schema.sql`** → Run
   (`Success. No rows returned`).
3. New query, paste **`supabase/seed.sql`** → Run. This adds the 38 recipes and 10 menus.
4. New query, paste **`supabase/doctor.sql`** → Run. Thirteen `ok` rows, then row counts of 0.
5. Continue at Phase 3 with the URL and anon key of this new project.

> Do **not** run `upgrade-from-legacy.sql` on an empty project. It is only for a project that
> still holds the old `plan` / `eaten` / `water` tables, and the one-paste file already
> includes it.

---

## Appendix B — What the upgrade did to each old table

| Old table | New home |
|---|---|
| `households` | `households` (same id; old invite code kept, otherwise a new 6-character one) |
| `profiles` | `profiles` (same auth user ids — same email and password) |
| `plan` (`variant_id` 1–3 per day) | the matching reusable day menu, expanded into `meal_assignments` |
| `eaten` | `eaten`, now pointing at the actual recipe |
| `water` | `water` (ml clamped to 0–5000) |
| `recipe_notes` | `recipe_notes`, matched by the English dish name |
| `meal_swaps` | **not migrated** — the old rows store no recipe ids; those slots show the menu dish |

Nothing is deleted. Every old table is renamed into the `legacy` schema and stays readable in
**Table Editor → schema `legacy`**. When you are confident, remove them with
`drop schema legacy cascade;`.

---

## Phase 10 — A minute a day, once it is set up

Nothing here is required on day one. This is the loop the app is built around, in the order
that costs the fewest taps:

1. **Morning.** Open the app on **🗓️ Plan**. The day is already there. If a meal is wrong,
   tap **Change** on that meal and pick another — the day repaints before the save finishes.
2. **While cooking or eating.** **🍴 Mark eaten** on the meal. The ingredients come out of
   **🥫 Pantry** at the same moment, so the pantry stays true without a second trip.
3. **Before shopping.** **🛒 Shopping** builds itself from the week: every ingredient, minus
   what the pantry already holds. Tick as you buy — ticking restocks the pantry.
   **🥫 Pantry → ＋** to add something you bought outside the list.
4. **Once a week.** **📖 Recipes** — the moment a dish stops being one you want, 🗑 it out of
   the pool; the picker and the sous-chef stop offering it at once. Add the new thing you
   cooked with **＋ New**.
5. **When something changes.** Your partner sees it within a second or two on her phone
   without pressing anything; both phones read the same household.

The two things that are **not** in this loop on purpose: nothing needs to be “saved” before
closing the app, and nothing needs a reload. If you ever want to start a fresh week, **⚙️
Settings → Clear the current week** keeps the recipes and the pantry and empties the plan.

---

## This page on your phone

The same guide, formatted for a phone screen:

**https://redzidvlp.github.io/Meal/guide.html**

Keep it in a second tab while you work through the phases — the SQL link and the Supabase
and GitHub screens are much easier to follow on a big screen, so doing Phase 2 on a computer
and the rest on the phone is the comfortable way.

Everything below is already live on `main`:

- the app and its build id — https://redzidvlp.github.io/Meal/
- the one-paste upgrade — `supabase/upgrade-existing-project.sql`
- the database migration and its tests — `supabase/migrate-legacy-data.sql`, `npm run test:db`
- this guide — `GO-LIVE-GUIDE.md`
