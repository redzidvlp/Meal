// Runs the real SQL against a real Postgres engine (PGlite, WASM) with the
// pieces Supabase provides stubbed: auth.users, auth.uid(), anon/authenticated.
//
//   npm run test:db
//
// Covers the three paths that matter:
//   1. fresh project        → schema + seed, twice
//   2. old project          → one-paste upgrade, twice
//   3. old project without a households table, and with display names + invite code
// A failing assertion here means someone's database would break, not just the UI.

import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readSql = file => readFileSync(join(root, "supabase", file), "utf8").replace(/create\s+extension[^;]+;/gi, "");

const HOUSEHOLD = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const REGITA = "11111111-1111-1111-1111-111111111111";
const IEVA = "22222222-2222-2222-2222-222222222222";

async function freshDatabase() {
  const db = await new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    grant usage on schema auth to anon, authenticated;
  `);
  return db;
}

async function seedOldApp(db, { withHouseholds = true, withNames = true, withInvite = true } = {}) {
  await db.exec(`
    insert into auth.users (id, email) values
      ('${REGITA}', 'regita@example.com'),
      ('${IEVA}', 'ieva@example.com');
  `);
  if (withHouseholds) {
    await db.exec(
      withInvite
        ? `create table public.households (id uuid primary key default gen_random_uuid(), name text, invite_code text, created_at timestamptz default now());`
        : `create table public.households (id uuid primary key default gen_random_uuid(), name text, created_at timestamptz default now());`,
    );
    const code = withInvite ? "'OLD123'" : "null";
    await db.exec(`insert into public.households (id, name${withInvite ? ", invite_code" : ""}) values ('${HOUSEHOLD}', 'Mūsų virtuvė'${withInvite ? `, ${code}` : ""});`);
  }
  await db.exec(
    withNames
      ? `create table public.profiles (id uuid primary key, household_id uuid, person_key text, display_name text);`
      : `create table public.profiles (id uuid primary key, household_id uuid, person_key text);`,
  );
  await db.exec(`
    create table public.plan (household_id uuid, day_index int, variant_id int, updated_by uuid, primary key (household_id, day_index));
    create table public.eaten (household_id uuid, day_index int, slot text, person_key text, eaten boolean, primary key (household_id, day_index, slot, person_key));
    create table public.water (household_id uuid, day_index int, person_key text, ml int, primary key (household_id, day_index, person_key));
    create table public.recipe_notes (household_id uuid, meal_name_en text, person_key text, note text, updated_by uuid, primary key (household_id, meal_name_en, person_key));
    create table public.meal_swaps (household_id uuid, day_index int, slot text, person_key text, meal_json text, primary key (household_id, day_index, slot, person_key));
  `);
  await db.exec(
    withNames
      ? `insert into public.profiles (id, household_id, person_key, display_name) values
           ('${REGITA}', '${HOUSEHOLD}', 'R', 'Regita'),
           ('${IEVA}', '${HOUSEHOLD}', 'I', 'Ieva');`
      : `insert into public.profiles (id, household_id, person_key) values
           ('${REGITA}', '${HOUSEHOLD}', 'R'),
           ('${IEVA}', '${HOUSEHOLD}', 'I');`,
  );
  await db.exec(`
    insert into public.plan (household_id, day_index, variant_id) values
      ('${HOUSEHOLD}', 0, 1), ('${HOUSEHOLD}', 1, 2), ('${HOUSEHOLD}', 2, 3);
    insert into public.eaten (household_id, day_index, slot, person_key, eaten) values
      ('${HOUSEHOLD}', 0, 'breakfast', 'R', true),
      ('${HOUSEHOLD}', 0, 'breakfast', 'I', true),
      ('${HOUSEHOLD}', 1, 'lunch', 'both', true);
    insert into public.water (household_id, day_index, person_key, ml) values
      ('${HOUSEHOLD}', 0, 'R', 750), ('${HOUSEHOLD}', 0, 'I', 500);
    insert into public.recipe_notes (household_id, meal_name_en, person_key, note) values
      ('${HOUSEHOLD}', 'Avocado toast with boiled eggs', 'R', 'add chili'),
      ('${HOUSEHOLD}', 'Rice bowl with Edamame & Tahini', 'I', 'swap rice for quinoa');
  `);
}

const one = async (db, text) => (await db.query(text)).rows[0];
const doctorRows = async db =>
  (await db.query(readSql("doctor.sql"))).rows.filter(row => row.section === "table");

// Every table reachable through the public API must have RLS on. Supabase's
// linter warns about this at paste time, but a fresh install has no linter.
const expectRlsEverywhere = async (db, label) => {
  const rows = (await db.query(`
    select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename
  `)).rows;
  assert.ok(rows.length >= 12, `${label}: public tables present`);
  const open = rows.filter(row => !row.rowsecurity).map(row => row.tablename);
  assert.deepEqual(open, [], `${label}: tables without RLS`);
};
const count = async (db, table) => Number((await one(db, `select count(*)::int as n from public.${table}`)).n);

async function expectUpgraded(db, label) {
  const household = await one(db, `select id, name, invite_code from public.households`);
  assert.equal(household.id, HOUSEHOLD, `${label}: household id preserved`);
  assert.ok(household.name && household.name.length > 0, `${label}: household name`);
  assert.match(household.invite_code, /^[A-Z0-9]{6}$/, `${label}: invite code is usable`);

  const profiles = (await db.query(`select id, person_key, display_name from public.profiles`)).rows;
  assert.equal(profiles.length, 2, `${label}: both logins kept their profile`);
  const byKey = Object.fromEntries(profiles.map(p => [p.person_key, p]));
  assert.equal(byKey.R?.id, REGITA, `${label}: Regita keeps her auth id`);
  assert.equal(byKey.I?.id, IEVA, `${label}: Ieva keeps her auth id`);
  assert.ok(byKey.R?.display_name && byKey.I?.display_name, `${label}: display names filled`);

  // Day 0 was Variant I (two breakfasts), days 1 and 2 four shared meals each.
  assert.equal(await count(db, "meal_assignments"), 13, `${label}: the week was recreated`);
  const day0 = (await db.query(`select recipe_id from public.meal_assignments where day_index = 0 order by slot, person_key`)).rows;
  assert.equal(day0.length, 5, `${label}: split breakfast is still split`);

  assert.equal(await count(db, "eaten"), 3, `${label}: eaten ticks`);
  const eaten = (await db.query(`select recipe_id from public.eaten where day_index = 1 and slot = 'lunch'`)).rows[0];
  assert.equal(eaten.recipe_id, "baked-tofu-with-lentils-sun-dried-tomatoes", `${label}: eaten points at the real dish`);
  assert.equal(await count(db, "water"), 2, `${label}: water`);
  assert.equal(await count(db, "recipe_notes"), 2, `${label}: notes matched by dish name`);

  // Every expected table/column must report ok.
  const doctor = await doctorRows(db);
  assert.ok(doctor.length >= 12, `${label}: doctor lists every table`);
  assert.ok(doctor.every(row => row.status === "ok"), `${label}: doctor says ok`);
  assert.ok(doctor.every(row => row.detail === "—"), `${label}: no missing columns`);
}

const results = [];
async function scenario(name, fn) {
  try {
    await fn();
    results.push(`✓ ${name}`);
  } catch (error) {
    results.push(`✗ ${name}\n   ${error.message}`);
    process.exitCode = 1;
  }
}

await scenario("fresh project: schema + seed, run twice", async () => {
  const db = await freshDatabase();
  const schema = readSql("schema.sql");
  const seed = readSql("seed.sql");
  await db.exec(schema);
  await db.exec(seed);
  await db.exec(schema);
  await db.exec(seed);
  await expectRlsEverywhere(db, "fresh install");
  const doctor = await doctorRows(db);
  assert.ok(doctor.every(row => row.status === "ok" && row.detail === "—"));
  assert.equal(Number((await one(db, `select count(*)::int as n from public.recipes where household_id is null`)).n), 38);
  assert.equal(Number((await one(db, `select count(*)::int as n from public.menus where household_id is null`)).n), 10);
  await db.close();
});

await scenario("old project: one-paste upgrade keeps logins and the week", async () => {
  const db = await freshDatabase();
  await seedOldApp(db);
  await db.exec(readSql("upgrade-existing-project.sql"));
  await expectUpgraded(db, "first run");
  await expectRlsEverywhere(db, "upgrade");
  await db.exec(readSql("upgrade-existing-project.sql"));
  await expectUpgraded(db, "second run (idempotent)");
  const legacy = await one(db, `select count(*)::int as n from legacy.plan`);
  assert.equal(Number(legacy.n), 3, "old rows stay readable in the legacy schema");
  await db.close();
});

await scenario("a household can remove a library recipe without touching anyone else's", async () => {
  const db = await freshDatabase();
  await db.exec(readSql("schema.sql"));
  await db.exec(readSql("seed.sql"));

  // Act as the signed-in member of the household.
  await db.exec(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select '${REGITA}'::uuid $$;
    insert into auth.users (id, email) values ('${REGITA}', 'regita@example.com');
    insert into public.households (id, name, invite_code) values ('${HOUSEHOLD}', 'Mūsų virtuvė', 'TEST01');
    insert into public.profiles (id, household_id, person_key, display_name)
      values ('${REGITA}', '${HOUSEHOLD}', 'R', 'Regita');
  `);

  const library = (await db.query(
    "select id from public.recipes where household_id is null order by id limit 1",
  )).rows[0].id;

  // Removing it is a per-household tombstone, not a delete of the shared row.
  await db.exec(`insert into public.removed_recipes (household_id, recipe_id) values ('${HOUSEHOLD}', '${library}');`);
  assert.equal(await count(db, "removed_recipes"), 1, "the household remembers its choice");
  const stillThere = await one(db, `select count(*)::int as n from public.recipes where id = '${library}'`);
  assert.equal(Number(stillThere.n), 1, "the shared library row is untouched for the other household");

  // And the choice can be undone.
  await db.exec(`delete from public.removed_recipes where household_id = '${HOUSEHOLD}' and recipe_id = '${library}';`);
  assert.equal(await count(db, "removed_recipes"), 0, "putting it back clears the tombstone");

  // A day menu must not hand back a dish that was removed.
  await db.exec(`insert into public.removed_recipes (household_id, recipe_id) values ('${HOUSEHOLD}', '${library}');`);
  await db.exec(`select public.apply_day_menu(0, '{"breakfast": [{"person_key": "both", "recipe_id": "${library}"}]}'::jsonb);`);
  assert.equal(await count(db, "meal_assignments"), 0, "applying a menu skips a removed recipe instead of failing");
  await db.exec(`delete from public.removed_recipes where household_id = '${HOUSEHOLD}';`);
  await db.exec(`select public.apply_day_menu(0, '{"breakfast": [{"person_key": "both", "recipe_id": "${library}"}]}'::jsonb);`);
  assert.equal(await count(db, "meal_assignments"), 1, "and applies it normally once it is back");

  // An own recipe is deleted for real, so the marker carries the dish itself.
  // The order the app writes is marker first, row second: a failure between the
  // two must still leave a dish that can be put back.
  await db.exec(`delete from public.meal_assignments;`);
  const own = "test-own-recipe";
  const snapshot = JSON.stringify({
    name: { en: "Own bowl", lt: "Savas dubenėlis" },
    emoji: "🥣",
    slot: "lunch",
    kcal: 420,
    ingredients: [{ key: "natural-tofu", en: "Natural tofu", lt: "Natūralus tofu", amount: 100, unit: "g" }],
  });
  await db.exec(`
    insert into public.recipes (id, household_id, name_en, name_lt, slot, kcal, ingredients)
      values ('${own}', '${HOUSEHOLD}', 'Own bowl', 'Savas dubenėlis', 'lunch', 420,
              '[{"key":"natural-tofu","en":"Natural tofu","lt":"Natūralus tofu","amount":100,"unit":"g"}]'::jsonb);
    insert into public.removed_recipes (household_id, recipe_id, snapshot)
      values ('${HOUSEHOLD}', '${own}', '${snapshot.replace(/'/g, "''")}'::jsonb);
  `);
  const kept = await one(db, `select snapshot->>'emoji' as emoji from public.removed_recipes where recipe_id = '${own}'`);
  assert.equal(kept.emoji, "🥣", "the marker keeps the deleted dish, not just its id");
  await db.exec(`delete from public.recipes where id = '${own}'`);
  assert.equal(
    (await one(db, `select count(*)::int as n from public.removed_recipes where recipe_id = '${own}'`)).n,
    1,
    "deleting the row does not erase the memory of it",
  );

  // An unknown recipe id is still a valid marker: a library dish may disappear
  // from a future seed and the household's choice must survive that.
  await db.exec(`insert into public.removed_recipes (household_id, recipe_id) values ('${HOUSEHOLD}', 'library-dish-from-an-old-seed');`);
  assert.equal(await count(db, "removed_recipes"), 2, "a marker needs no matching recipe row");
  await db.close();
});

await scenario("spoons in a recipe are converted when the pantry is used", async () => {
  const db = await freshDatabase();
  await db.exec(readSql("schema.sql"));
  await db.exec(readSql("seed.sql"));
  await db.exec(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select '${REGITA}'::uuid $$;
    insert into auth.users (id, email) values ('${REGITA}', 'regita@example.com');
    insert into public.households (id, name, invite_code) values ('${HOUSEHOLD}', 'Mūsų virtuvė', 'TEST01');
    insert into public.profiles (id, household_id, person_key, display_name)
      values ('${REGITA}', '${HOUSEHOLD}', 'R', 'Regita');
  `);

  // A recipe written in spoons saves fine…
  const spooned = "spooned-own-recipe";
  await db.exec(`
    insert into public.recipes (id, household_id, name_en, name_lt, slot, kcal, ingredients)
      values ('${spooned}', '${HOUSEHOLD}', 'Spooned bowl', 'Šaukštų dubenėlis', 'lunch', 420,
              '[{"key":"olive-oil","en":"Olive oil","lt":"Aliejus","amount":2,"unit":"tbsp"},
                {"key":"salt","en":"Salt","lt":"Druska","amount":1,"unit":"tsp"}]'::jsonb);
  `);

  // …and eating it takes millilitres out of millilitre pantry rows: 2 tbsp of
  // oil is 30 ml, 1 tsp of salt is 5 ml. No "tbsp|" row is ever written.
  await db.exec(`
    insert into public.pantry (household_id, ingredient_key, item_key, name_en, name_lt, quantity, unit, low_threshold, updated_by)
      values ('${HOUSEHOLD}', 'olive-oil', 'olive-oil|ml', 'Olive oil', 'Aliejus', 100, 'ml', 10, '${REGITA}'),
             ('${HOUSEHOLD}', 'salt', 'salt|ml', 'Salt', 'Druska', 50, 'ml', 5, '${REGITA}');
  `);
  // The dish has to be on the menu for the day the pantry is used.
  await db.exec(`select public.apply_day_menu(1, '{"lunch": [{"person_key": "both", "recipe_id": "${spooned}"}]}'::jsonb);`);
  await db.exec(`select public.toggle_eaten(1, 'lunch', 'both', 1, '${spooned}');`);
  const applied = await one(db, `select applied from public.eaten where day_index = 1 and slot = 'lunch'`);
  assert.deepEqual(
    applied.applied,
    [{ itemKey: "olive-oil|ml", delta: -30 }, { itemKey: "salt|ml", delta: -5 }],
    "spoons leave the pantry as the millilitres they stand for",
  );
  const oil = await one(db, `select quantity from public.pantry where item_key = 'olive-oil|ml'`);
  assert.equal(Number(oil.quantity), 70, "2 tbsp came out of the 100 ml bottle");
  const spoons = await one(db, `select count(*)::int as n from public.pantry where unit in ('tsp', 'tbsp')`);
  assert.equal(Number(spoons.n), 0, "the pantry never holds a spoon row");

  // The pantry itself still refuses spoons: it is counted in g/ml/vnt.
  let refused = false;
  try {
    await db.exec(`
      insert into public.pantry (household_id, ingredient_key, item_key, name_en, name_lt, quantity, unit, low_threshold, updated_by)
        values ('${HOUSEHOLD}', 'soy-sauce', 'soy-sauce|tbsp', 'Soy sauce', 'Sojų padažas', 2, 'tbsp', 0, '${REGITA}');
    `);
  } catch {
    refused = true;
  }
  assert.equal(refused, true, "a pantry row measured in spoons is rejected by the database");

  await db.close();
});

await scenario("a project one paste behind: the removal still works, and the paste repairs it", async () => {
  const db = await freshDatabase();
  await db.exec(readSql("schema.sql"));
  await db.exec(readSql("seed.sql"));
  await db.exec(`
    create or replace function auth.uid() returns uuid language sql stable as $$ select '${REGITA}'::uuid $$;
    insert into auth.users (id, email) values ('${REGITA}', 'regita@example.com');
    insert into public.households (id, name, invite_code) values ('${HOUSEHOLD}', 'Mūsų virtuvė', 'TEST01');
    insert into public.profiles (id, household_id, person_key, display_name)
      values ('${REGITA}', '${HOUSEHOLD}', 'R', 'Regita');
  `);

  // Reproduce a project upgraded before snapshots existed: the table is there,
  // the column is not. This is what the app's retry has to cope with.
  await db.exec(`alter table public.removed_recipes drop column snapshot;`);

  let withoutColumn = false;
  try {
    await db.exec(`insert into public.removed_recipes (household_id, recipe_id, snapshot)
      values ('${HOUSEHOLD}', 'greek-salad', '{"name":{"en":"Greek salad"}}'::jsonb);`);
  } catch {
    withoutColumn = true;
  }
  assert.equal(withoutColumn, true, "writing the snapshot fails on the old table — the reason for the retry");

  // The retry the app performs: the marker without the column it cannot write.
  await db.exec(`insert into public.removed_recipes (household_id, recipe_id)
    values ('${HOUSEHOLD}', 'greek-salad');`);
  assert.equal(await count(db, "removed_recipes"), 1, "the dish is hidden even though the snapshot cannot be stored");

  // And one more Phase 2 paste repairs the table without losing that choice.
  await db.exec(readSql("upgrade-existing-project.sql"));
  const kept = await one(db, `select count(*)::int as n from public.removed_recipes where recipe_id = 'greek-salad'`);
  assert.equal(Number(kept.n), 1, "the paste adds the column and keeps the existing markers");
  const column = await one(db, `
    select count(*)::int as n from information_schema.columns
     where table_schema = 'public' and table_name = 'removed_recipes' and column_name = 'snapshot'`);
  assert.equal(Number(column.n), 1, "snapshot is back after the paste");
  await db.close();
});

await scenario("old project without households, without display names", async () => {
  const db = await freshDatabase();
  await seedOldApp(db, { withHouseholds: false, withNames: false });
  await db.exec(readSql("upgrade-existing-project.sql"));
  const household = await one(db, `select id, name from public.households`);
  assert.equal(household.id, HOUSEHOLD, "household recreated from profiles");
  assert.equal(household.name, "Our kitchen");
  const profiles = (await db.query(`select person_key, display_name from public.profiles`)).rows;
  const names = Object.fromEntries(profiles.map(p => [p.person_key, p.display_name]));
  assert.equal(names.R, "Regita");
  assert.equal(names.I, "Ieva");
  assert.equal(await count(db, "meal_assignments"), 13);
  await db.close();
});

await scenario("old project with its own invite code and display names", async () => {
  const db = await freshDatabase();
  await seedOldApp(db, { withNames: true, withInvite: true });
  await db.exec(readSql("upgrade-existing-project.sql"));
  const household = await one(db, "select invite_code, name from public.households");
  assert.equal(household.invite_code, "OLD123", "the invite code you already shared still works");
  assert.equal(household.name, "Mūsų virtuvė");
  await db.close();
});


// The exact situation of a database upgraded one release ago: everything is
// current except that `products` has no `uses` column yet, and the household
// already saved a product. Running the newer paste must add the column and
// keep the row — this is the "is it safe to press Run again?" case.
await scenario("project upgraded last week: the paste only adds what is missing", async () => {
  const db = await freshDatabase();
  await seedOldApp(db);
  await db.exec(readSql("upgrade-existing-project.sql"));
  // Roll the schema back to the previous release.
  await db.exec(`
    alter table public.products drop column if exists uses;
    insert into public.products (household_id, key, name_en, name_lt, kcal, protein, carbs, fat, unit, portion_grams)
    values ('${HOUSEHOLD}', 'p-veganiski-pjausniai', 'Veganiški pjausniai kumpio stiliaus', 'Veganiški pjausniai kumpio stiliaus', 220, 24.3, 8.4, 9.5, 'g', 80);
  `);
  const before = await one(db, `select count(*)::int as n from public.products`);
  assert.equal(Number(before.n), 1, "the saved product is there before the upgrade");

  await db.exec(readSql("upgrade-existing-project.sql"));

  const columns = (await db.query(`
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'products' order by column_name
  `)).rows.map(row => row.column_name);
  assert.ok(columns.includes("uses"), `the new column was added (${columns.join(", ")})`);

  const product = await one(db, `select name_en, kcal, protein, uses from public.products where key = 'p-veganiski-pjausniai'`);
  assert.equal(product.name_en, "Veganiški pjausniai kumpio stiliaus", "the saved product survived");
  assert.equal(Number(product.kcal), 220, "its calories survived");
  assert.equal(Number(product.protein), 24.3, "its protein survived");
  assert.deepEqual(product.uses, [], "existing rows get an empty uses list, not null");

  // The week, the pantry and the people are untouched by a second paste.
  assert.equal(await count(db, "meal_assignments"), 13, "the week is unchanged");
  assert.equal(await count(db, "profiles"), 2, "both logins are unchanged");
  const doctor = await doctorRows(db);
  assert.ok(doctor.every(row => row.status === "ok"), "doctor reports ok after the second paste");

  // And it is still idempotent a third time.
  await db.exec(readSql("upgrade-existing-project.sql"));
  assert.equal(await count(db, "meal_assignments"), 13);
  assert.equal(Number((await one(db, `select count(*)::int as n from public.products`)).n), 1);
  await db.close();
});

await scenario("empty project: one-paste upgrade works and reports ok", async () => {
  const db = await freshDatabase();
  await db.exec(readSql("upgrade-existing-project.sql"));
  const doctor = await doctorRows(db);
  assert.ok(doctor.every(row => row.status === "ok" && row.detail === "—"));
  assert.equal(await count(db, "households"), 0);
  await db.close();
});

console.log(results.join("\n"));
if (!process.exitCode) console.log("DB TESTS OK");
