/* Deep workflow smoke test against the demo backend in jsdom.
   Run with: npx vite-node scripts/smoke-flows.mjs */
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: "http://localhost:5173/",
  pretendToBeVisual: true,
});
global.window = dom.window;
global.document = dom.window.document;
Object.defineProperty(global, "navigator", { value: dom.window.navigator, configurable: true });
global.HTMLElement = dom.window.HTMLElement;
global.Element = dom.window.Element;
global.Node = dom.window.Node;
global.MouseEvent = dom.window.MouseEvent;
global.getComputedStyle = dom.window.getComputedStyle;
global.localStorage = dom.window.localStorage;
global.requestAnimationFrame = callback => setTimeout(callback, 0);
global.cancelAnimationFrame = id => clearTimeout(id);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.Element.prototype.scrollIntoView = () => {};
dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });

const React = (await import("react")).default;
const { createRoot } = await import("react-dom/client");
const { act } = await import("react-dom/test-utils");
const App = (await import("../src/App.jsx")).default;
const { todayIndex } = await import("../src/lib/format.js");

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const root = createRoot(document.getElementById("root"));
const errors = [];
const originalError = console.error;
console.error = (...args) => {
  const message = args.map(String).join(" ");
  const expected = message.includes("not wrapped in act") || message.includes("deprecated");
  if (!expected) {
    errors.push(message);
    originalError(...args);
  }
};

const run = async fn => act(async () => { await fn(); await sleep(160); });
const text = () => document.body.textContent.replace(/\s+/g, " ").trim();
const state = () => JSON.parse(localStorage.getItem("our-table-demo-v2"));
const button = (needle, scope = document) => [...scope.querySelectorAll("button")].find(el => el.textContent.includes(needle));
const assert = (condition, message) => { if (!condition) throw new Error(`ASSERT: ${message}`); };

const click = async (element, wait = 160) => {
  if (!element) throw new Error("click target missing");
  await act(async () => {
    element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    await sleep(wait);
  });
};

const setInput = async (input, value) => {
  if (!input) throw new Error("input target missing");
  const proto = input.tagName === "TEXTAREA" ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    await sleep(50);
  });
};

const chooseSelect = async (select, value) => {
  if (!select) throw new Error("select target missing");
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value").set;
  await act(async () => {
    setter.call(select, value);
    select.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    await sleep(60);
  });
};

const nav = label => click(button(label, document.querySelector(".bottom-nav")), 250);
const sheet = () => document.querySelector(".sheet");
const confirmDialog = () => document.querySelector(".modal-backdrop.center");
const confirm = () => [...document.querySelectorAll(".modal-foot button")].at(-1);

await run(async () => { root.render(React.createElement(App)); });
await sleep(350);

// 1. Eaten → pantry decreases → undo restores.
await nav("Plan");
const pantryTotal = () => state().pantry.reduce((sum, item) => sum + item.quantity, 0);
const beforeTotal = pantryTotal();
const ate = [...document.querySelectorAll("button")].find(el => el.textContent.includes("Ate it"));
assert(ate, "ate button exists");
await click(ate, 450);
const afterTotal = pantryTotal();
assert(afterTotal < beforeTotal, `pantry should decrease (${beforeTotal} → ${afterTotal})`);
const eatenRow = state().eaten.find(row => row.eaten);
assert(eatenRow, "meal marked as eaten");
console.log(`EAT: ${eatenRow.slot} on day ${eatenRow.day} used ${eatenRow.applied.length} pantry items (${beforeTotal} → ${afterTotal})`);

const undo = button("✓");
assert(undo, "eaten state rendered");
await click(undo, 450);
const restored = pantryTotal();
assert(restored === beforeTotal, `pantry should restore (${restored} vs ${beforeTotal})`);
console.log("UNDO EAT: pantry restored");

// 2. Split a shared meal, then merge it back.
const splitButton = button("✂️");
assert(splitButton, "split button exists");
const planKey = row => `${row.day}:${row.slot}:${row.personKey}`;
const beforeSplit = new Set(state().assignments.map(planKey));
await click(splitButton, 450);
const added = state().assignments.filter(row => !beforeSplit.has(planKey(row)) && row.personKey !== "both");
assert(added.length > 0, "split creates one row per person");
const splitTarget = { day: added[0].day, slot: added[0].slot };
assert(document.querySelectorAll(".meal-card").length >= 2, "split renders two person cards");
console.log(`SPLIT: day ${splitTarget.day} ${splitTarget.slot} → two person cards`);

const mergeButton = [...document.querySelectorAll("button")]
  .filter(el => el.textContent.includes("⇄"))
  .find(el => el.closest(".slot-head, .row-between")?.textContent.toLowerCase().includes(splitTarget.slot));
assert(mergeButton, "merge control is visible");
await click(mergeButton, 300);
const keepOptions = [...document.querySelectorAll(".modal .recipe-option")];
if (keepOptions.length) await click(keepOptions[0], 450);
else await sleep(300);
const mergedRows = state().assignments.filter(row => row.day === splitTarget.day && row.slot === splitTarget.slot);
assert(mergedRows.length === 1 && mergedRows[0].personKey === "both", "slot is shared again");
console.log("MERGE BACK: shared meal restored");

// 2b. Merge a slot whose two variants are different recipes — the app asks which one to keep.
const differentMerge = [...document.querySelectorAll("button")]
  .filter(el => el.textContent.includes("⇄"))
  .find(el => el.closest(".slot-head, .row-between")?.textContent.toLowerCase().includes("breakfast"));
if (differentMerge) {
  await click(differentMerge, 300);
  const keepVariant = [...document.querySelectorAll(".modal .recipe-option")];
  assert(keepVariant.length === 2, "different variants offer a choice");
  const keepName = keepVariant[1].querySelector(".opt-name").textContent;
  const keepRecipe = state().recipes.find(recipe => recipe.name.en === keepName);
  await click(keepVariant[1], 500);
  const breakfastRows = state().assignments.filter(row => row.day === 0 && row.slot === "breakfast");
  assert(breakfastRows.length === 1 && breakfastRows[0].personKey === "both" && breakfastRows[0].recipeId === keepRecipe.id, "chosen variant becomes the shared meal");
  console.log(`MERGE VARIANTS: kept "${keepName}" for both`);
}

// 3. Change a meal through the picker and watch the shopping list follow.
const changeButton = button("Change");
assert(changeButton, "change button exists");
await click(changeButton, 300);
assert(text().includes("Choose a recipe"), "picker opened");
const options = [...document.querySelectorAll(".recipe-option")].filter(option => !option.disabled);
const chosen = options[0];
assert(chosen, "picker lists recipes");
const chosenName = chosen.querySelector(".opt-name")?.textContent || "";
await click(chosen, 600);
assert(text().includes(chosenName.slice(0, 15)), "chosen recipe appears on the plan");
const chosenRecipe = state().recipes.find(recipe => recipe.name.en === chosenName);
console.log(`PICKER: changed meal to "${chosenName}"`);

await nav("Shopping");
const shopRows = [...document.querySelectorAll(".shop-row")];
assert(shopRows.length > 0, `shopping list has rows (${shopRows.length})`);
const shoppingText = text();
const shoppingIngredient = chosenRecipe?.ingredients?.[0]?.name?.en || "";
if (shoppingIngredient) {
  assert(shoppingText.toLowerCase().includes(shoppingIngredient.toLowerCase().split(" ")[0]), `shopping follows the change (${shoppingIngredient})`);
}
console.log(`SHOPPING: ${shopRows.length} live rows, includes the new recipe's ingredients`);

// Ticking "bought" also stocks the pantry.
const pantrySumBefore = state().pantry.reduce((sum, item) => sum + item.quantity, 0);
const checkbox = shopRows[0].querySelector(".checkbox");
assert(checkbox, "shopping checkbox exists");
await click(checkbox, 450);
const pantrySumAfter = state().pantry.reduce((sum, item) => sum + item.quantity, 0);
assert(pantrySumAfter > pantrySumBefore, `ticking restocks pantry (${pantrySumBefore} → ${pantrySumAfter})`);
console.log("SHOPPING: ticking a bought item stocks the pantry");

// 3a-bis. The portion stepper must move, and the list must follow it.
// (+ used to compute -1 and clamp to 0, so the control was frozen at 2.)
const portionsValue = () => Number(document.querySelector(".stepper .qty-value")?.textContent || 0);
const firstQty = () => Number((document.querySelector(".shop-qty")?.textContent || "").replace(/[^0-9.,]/g, "").replace(",", "."));
assert(portionsValue() === 2, `portions start at one each (${portionsValue()})`);
const qtyAtTwoPortions = firstQty();
await click([...document.querySelectorAll(".stepper button")].at(-1), 250);
assert(portionsValue() === 3, `plus moves the counter (${portionsValue()})`);
await click([...document.querySelectorAll(".stepper button")].at(-1), 250);
assert(portionsValue() === 4, `and again (${portionsValue()})`);
await act(async () => { await sleep(700); });
assert(firstQty() > qtyAtTwoPortions, `shopping quantity follows the portions (${qtyAtTwoPortions} → ${firstQty()})`);
await click(document.querySelectorAll(".stepper button")[0], 250);
assert(portionsValue() === 3, `minus moves it back (${portionsValue()})`);
await nav("Plan");
await nav("Shopping");
await act(async () => { await sleep(700); });
assert(portionsValue() === 3, "the value survives leaving and returning to the tab");
const storedPortions = state().household?.extraPortions;
assert(storedPortions === 1, `only the extra part is stored (${storedPortions})`);
// Back to 2 for the rest of the script.
await click(document.querySelectorAll(".stepper button")[0], 900);
assert(portionsValue() === 2, "reset to one each");
console.log("PORTIONS: stepper moves, shopping follows, value persists");

// 3b. Editing a recipe updates the plan and the shopping quantities.
await nav("Plan");
const firstCard = document.querySelector(".meal-card");
const firstMealName = firstCard.querySelector(".meal-name, .meal-name-btn")?.textContent?.trim() || "";
const plannedRecipe = state().recipes.find(recipe => recipe.name.en === firstMealName);
assert(plannedRecipe, `planned recipe found (${firstMealName})`);
const editedIngredient = plannedRecipe.ingredients[0].en;
const shopRowFor = () => [...document.querySelectorAll(".shop-row")]
  .find(row => row.querySelector(".shop-name")?.textContent.includes(editedIngredient));
const qtyOf = row => parseFloat(row.querySelector(".shop-qty").textContent.replace(/[^0-9.,]/g, "").replace(",", "."));
await nav("Shopping");
const rowBeforeEdit = shopRowFor();
assert(rowBeforeEdit, `shopping lists ${editedIngredient}`);
const qtyBeforeEdit = qtyOf(rowBeforeEdit);

await nav("Plan");
await click(document.querySelector(".meal-card .meal-name-btn"), 450);
assert(sheet()?.textContent.includes(firstMealName), "recipe viewer opened");
// An open recipe card is a fixed surface: no pinch, no sideways drag, no page
// bounce behind it. This is the complaint that the plan was fixed earlier.
assert(document.body.classList.contains("is-locked"), "open recipe locks the page");
const recipeBody = sheet().querySelector(".sheet-body");
assert(recipeBody.style.touchAction === "pan-y", `recipe scroll body allows vertical pan only (${recipeBody.style.touchAction})`);
assert(recipeBody.style.overscrollBehavior === "contain", "recipe scroll body does not bounce the page");
assert(recipeBody.style.overflowX === "hidden", "recipe body cannot scroll sideways");
// The two bugs reported from the phone: the sheet could not be scrolled to the
// bottom, and the day plan moved behind it while trying.
assert(recipeBody.style.minHeight === "0px" || recipeBody.style.minHeight === "0", "recipe body is allowed to shrink and scroll");
assert(document.body.style.position === "fixed", "the plan behind an open recipe is pinned, not scrollable");
const recipeBackdrop = document.querySelector(".modal-backdrop");
// `touch-action: none` on an ancestor would also stop the recipe from
// scrolling, so the backdrop must stay neutral.
assert(!recipeBackdrop.style.touchAction || recipeBackdrop.style.touchAction === "auto", "backdrop leaves the sheet's own scrolling alone");
assert(document.querySelector(".recipe-hero"), "recipe hero is inside the locked sheet");
await click(button("Edit", sheet()), 450);
assert(document.querySelector(".sheet .card-soft input[type=number]"), "editor opened");
const qtyInputs = [...document.querySelectorAll(".sheet .card-soft input[type=number]")];
await setInput(qtyInputs[0], "777");
const editorSheet = [...document.querySelectorAll(".sheet")].at(-1);
await click(button("Save", editorSheet.querySelector(".sheet-foot")), 1000);
const openClose = document.querySelector(".sheet .close-btn");
if (openClose) await click(openClose, 300);
assert(!document.body.classList.contains("is-locked"), "closing the recipe unlocks the page");
assert(document.body.style.position !== "fixed", "the plan scrolls again once the recipe is closed");
const activeDay = eatenRow?.day ?? 0;
const updatedPlanRow = state().assignments.find(row => row.day === activeDay && row.slot === "breakfast");
const updatedRecipe = state().recipes.find(recipe => recipe.id === updatedPlanRow.recipeId);
assert(updatedRecipe?.ingredients[0].amount === 777, "edited recipe is saved onto the slot");
await nav("Shopping");
const rowAfterEdit = shopRowFor();
const qtyAfterEdit = qtyOf(rowAfterEdit);
assert(qtyAfterEdit > qtyBeforeEdit, `shopping quantity follows recipe edit (${qtyBeforeEdit} → ${qtyAfterEdit})`);
console.log(`EDIT RECIPE: ${editedIngredient} ${qtyBeforeEdit} → ${qtyAfterEdit} in the shopping list`);

// 3d. Day menus: edit a library menu once, and the edited root variant is what comes back.
await nav("Plan");
await click(button("Change"), 300);
await click(button("Menus"), 300);
const menuCards = [...document.querySelectorAll(".menu-card")];
assert(menuCards.length >= 5, `menu library renders (${menuCards.length} menus)`);
const firstMenu = menuCards[0];
const menuLabel = card => (card.querySelector(".menu-name")?.textContent || "").replace(/[^\p{L}\p{N} ]/gu, "").trim();
const firstMenuName = menuLabel(firstMenu);
await click(button("Edit", firstMenu), 500);
assert(document.querySelector(".menu-edit-slot"), "menu editor opened");
const editorSelects = [...document.querySelectorAll(".menu-edit-slot select")];
assert(editorSelects.length >= 4, "menu editor lists a selector per day part");
const morningSelect = editorSelects[0];
const morningOptions = [...morningSelect.options].filter(option => option.value && option.value !== morningSelect.value);
assert(morningOptions.length > 0, "menu slot offers alternative recipes");
const replacement = { id: morningOptions[0].value, name: { en: morningOptions[0].textContent.replace(/^\S+\s/, "") } };
await chooseSelect(morningSelect, replacement.id);
await click(button("Save", [...document.querySelectorAll(".sheet-foot")].at(-1)), 900);
await click(button("Menus", [...document.querySelectorAll(".sheet")].at(-1)), 300);
const editedCard = [...document.querySelectorAll(".menu-card")]
  .find(card => menuLabel(card) === firstMenuName);
assert(editedCard, "menu is still listed after editing");
assert(editedCard.textContent.includes("✏️"), "edited menu is flagged as a household variant");
assert(editedCard.textContent.includes(replacement.name.en.slice(0, 10)), `edited root variant shows the new meal (${replacement.name.en})`);

const menuSheet = [...document.querySelectorAll(".sheet")].at(-1);
const wedChip = [...menuSheet.querySelectorAll("button.chip")].find(chip => chip.textContent === "Wed");
assert(wedChip, "day chooser offers Wed");
await click(wedChip, 250);
const applyButton = [...editedCard.querySelectorAll("button")].find(el => el.textContent.includes("Apply to") || el.textContent.includes("Use this menu"));
assert(applyButton.textContent.includes("Wed"), `apply button names the chosen day (${applyButton.textContent})`);
await click(applyButton, 900);
const appliedRows = state().assignments.filter(row => row.recipeId === replacement.id);
assert(appliedRows.some(row => Number(row.day) === 2), "edited menu applied to Wednesday, not a random day");
assert(state().assignments.filter(row => Number(row.day) === 2).length >= 4, "the whole day was filled");
console.log(`DAY MENUS: edited "${firstMenuName}" root variant, applied to Wednesday`);

await click(button("Change"), 300);
await click(button("Menus"), 300);
const reopened = [...document.querySelectorAll(".menu-card")]
  .find(card => menuLabel(card) === firstMenuName);
assert(reopened.textContent.includes(replacement.name.en.slice(0, 10)), "edited variant persists when the menu is reopened");
console.log("DAY MENUS: edit persists as the new root variant");
await click(document.querySelector(".sheet .close-btn"), 300);

// 4. Sous-chef: add a suggestion to the plan.
await nav("Sous-chef");
await sleep(250);
const suggestCards = [...document.querySelectorAll(".suggest-card")];
assert(suggestCards.length > 0, "suggestions rendered");
assert(!/chicken|beef|pork|salmon|tuna/i.test(text()), "no meat or fish in suggestions");
const suggestedName = suggestCards[0].querySelector("div[style*='font-family']")?.textContent?.trim()
  || suggestCards[0].textContent.replace(/\s+/g, " ").trim();
const suggestedRecipe = state().recipes.find(recipe => (recipe.name.en || "").trim() === suggestedName)
  || state().recipes.find(recipe => suggestedName.includes(recipe.name.en));
assert(suggestedRecipe, `suggestion matches a recipe (${suggestedName})`);
await click(button("Add to plan", suggestCards[0]), 300);
assert(text().includes("Which day?"), "day/slot modal opened");
await click(confirm(), 600);
assert(state().assignments.some(row => row.recipeId === suggestedRecipe.id), "suggestion added to the plan");
console.log(`SOUS-CHEF: ${suggestCards.length} suggestions, added "${suggestedRecipe.name.en}"`);

// 5. Create a new recipe and verify it is saved.
await nav("Plan");
await click(button("Change"), 300);
await click(button("New recipe", [...document.querySelectorAll(".sheet")].at(-1)), 400);
assert(text().includes("New recipe"), "recipe editor opened");
await setInput([...document.querySelectorAll(".sheet input")][0], "Smoke test bowl");
const numeric = [...document.querySelectorAll(".sheet input[type=number]")];
await setInput(numeric[0], "25");
await setInput(numeric[1], "450");
await setInput(numeric[2], "18");
await setInput(numeric[3], "55");
await setInput(numeric[4], "14");
const ingredientInputs = [...document.querySelectorAll(".sheet .card-soft input")];
await setInput(ingredientInputs[0], "Smoked tofu");
await setInput(ingredientInputs[1], "Rūkytas tofu");
await setInput(ingredientInputs[2], "120");
// The paste-a-recipe box is a textarea too, so the method fields are picked
// from everything that is not it.
const textareas = [...document.querySelectorAll(".sheet textarea:not([data-import-text])")];
await setInput(textareas[0], "Slice and fry.");
await setInput(textareas[1], "Supjaustyti ir pakepinti.");
const labelInput = document.querySelector('.sheet input[placeholder="e.g. 10-minute meal"]');
assert(labelInput, "label field in the editor");
await setInput(labelInput, "made in 10 min");
await click(button("Add label", document.querySelector(".sheet")), 500);
assert(state().labels?.some(label => label.key === "made-in-10-min"), "household label is stored");
await click(button("Save", document.querySelector(".sheet-foot")), 800);
const saved = state().recipes.find(recipe => recipe.name.en === "Smoke test bowl");
assert(saved, "recipe saved");
assert(saved.ingredients[0].key === "smoked-tofu", "ingredient key generated");
assert(saved.vegetarian === true, "saved recipe is vegetarian");
assert(saved.tags.includes("x-made-in-10-min"), "custom label saved as a tag");
console.log(`NEW RECIPE: "${saved.name.en}" saved with ${saved.ingredients.length} ingredient and a custom label`);

// 5b. The recipe book filters by that label.
await nav("Plan");
await click(button("Change"), 300);
const labelChip = [...document.querySelectorAll(".sheet .chip")]
  .find(el => el.textContent.trim() === "made in 10 min");
assert(labelChip, "label appears as a recipe-book filter");
await click(labelChip, 400);
const filteredNames = [...document.querySelectorAll(".sheet .recipe-option .opt-name")].map(el => el.textContent.trim());
assert(filteredNames.includes("Smoke test bowl"), "label filter shows the labelled recipe");
await click(document.querySelector(".sheet .close-btn"), 300);
console.log("LABELS: custom label saved and filters the recipe book");

// 5c. The 📖 Recipes tab is the one place to see, add, edit and delete.
await nav("Recipes");
const bookRows = [...document.querySelectorAll("[data-recipe-row]")];
const totalRecipes = state().recipes.length;
assert(bookRows.length === totalRecipes, `the book lists every recipe (${bookRows.length} of ${totalRecipes})`);
assert(text().includes("Your recipe book"), "the recipe book tab is open");
assert(text().includes(`${saved ? "" : ""}${totalRecipes}`), "the book shows how many recipes it holds");
const ownRow = document.querySelector(`[data-recipe-row="${saved.id}"]`);
assert(ownRow, "a recipe you made is in the book");
assert(ownRow.querySelector(".recipe-row-delete"), "your own recipe offers a delete button in place");
assert(!document.querySelector(`[data-recipe-row="${state().recipes.find(r => r.householdId === null).id}"] .recipe-row-delete`), "a library recipe cannot be deleted from the book");
await click(ownRow.querySelector(".recipe-row-btn"), 450);
assert([...document.querySelectorAll(".sheet-title")].some(el => el.textContent.includes("Edit recipe")), "✏️ opens the editor from the book");
await click(button("Cancel", document.querySelector(".sheet-foot")), 300);
console.log(`RECIPE BOOK: ${bookRows.length} recipes listed, your own ones editable in place`);

// 5d. Stepping out of the picker into the book and back to the same meal.
await nav("Plan");
await click(button("Change"), 350);
await click(document.querySelector(".sheet .manage-recipes-btn"), 400);
assert(!document.querySelector(".sheet"), "the picker closed itself");
assert(text().includes("Your recipe book"), "Manage landed on the recipe book");
const back = document.querySelector("[data-back-to-picker]");
assert(back, "the book offers the way back to the meal being chosen");
await click(back, 400);
assert(text().includes("Choose a recipe"), "back returns to the picker, not the top of the plan");
assert(!document.querySelector("[data-back-to-picker]"), "and the way back is gone until it is needed again");
await click(document.querySelector(".sheet .close-btn"), 400);
console.log("RECIPE BOOK: ⚙️ Manage from the picker, and back to the same slot");

// The recipe is on tomorrow's breakfast, so deleting it has to clear that slot too.
// "Change" opens the picker already on its Recipes tab.
await nav("Plan");
await click(button("Change"), 350);
assert(text().includes("Choose a recipe"), "picker opened from the plan");
const pickBefore = [...document.querySelectorAll(".recipe-option .opt-name")].map(el => el.textContent.trim());
assert(pickBefore.includes("Smoke test bowl"), "the recipe is in the picker before deleting");
await click(document.querySelector(".sheet .close-btn"), 400);
assert(!document.querySelector(".sheet"), "the picker really closed");

await nav("Recipes");
// Remember where the dish is planned, so the repair step below knows which day
// to look at instead of assuming the plan screen is showing it.
const savedPlacement = state().assignments.find(row => row.recipeId === saved.id) || null;
const deleteRow = document.querySelector(`[data-recipe-row="${saved.id}"]`);
await click(deleteRow.querySelector(".recipe-row-delete"), 350);
assert(text().includes("Delete this recipe?"), "deleting asks first");
await click(confirm(), 900);
assert(!state().recipes.some(recipe => recipe.id === saved.id), "the recipe is gone from the library");
assert(!state().assignments.some(row => row.recipeId === saved.id), "and gone from the plan it was on");
assert(!document.querySelector(`[data-recipe-row="${saved.id}"]`), "and gone from the book on screen");

await nav("Plan");
await click(button("Change"), 350);
assert(text().includes("Choose a recipe"), "picker opened after the delete");
const pickAfter = [...document.querySelectorAll(".recipe-option .opt-name")].map(el => el.textContent.trim());
assert(!pickAfter.includes("Smoke test bowl"), "the picker no longer offers it");
assert(pickAfter.length === pickBefore.length - 1, `the pool shrank by exactly one (${pickBefore.length} → ${pickAfter.length})`);
await click(document.querySelector(".sheet .close-btn"), 400);
assert(!document.querySelector(".sheet"), "the picker closed again after checking the pool");
console.log("RECIPE BOOK: 🗑 asked → recipe left the book, the week and the picker");

// The deleted recipe was dropped onto a day of the week, and its slot is empty
// now — that is the point. Put a meal back so the rest of the suite finds a full
// day, exactly as a person would: open that day, tap the same slot.
assert(savedPlacement, "the deleted recipe was planned somewhere the suite can find");
await nav("Plan");
const dayChips = [...document.querySelectorAll(".day-strip .day-btn")];
const placementChip = dayChips[Number(savedPlacement.day)];
assert(placementChip, `the day strip offers day ${savedPlacement.day}`);
await click(placementChip, 350);
const emptiedSlot = document.querySelector(`[data-drop-slot='${savedPlacement.slot}'] .empty-slot`);
assert(emptiedSlot, "deleting the recipe emptied the slot it was planned in");
await click(emptiedSlot, 350);
const firstOpen = [...document.querySelectorAll(".recipe-option")].find(option => !option.disabled);
assert(firstOpen, "the picker opens for the emptied slot");
await click(firstOpen, 700);
assert(
  state().assignments.some(row => Number(row.day) === Number(savedPlacement.day) && row.slot === savedPlacement.slot),
  "the slot is filled again for the rest of the run",
);

// 5e. A bored-of-it library dish: hide it, prove it left the pool and that a
// day menu no longer hands it back, then put it back.
await nav("Recipes");
// Pick a library dish whose name is unique in this kitchen: an earlier step
// edited a library recipe, which forks a household copy under the same name.
const seenNames = new Set(state().recipes.map(recipe => recipe.name.en));
const libraryRow = [...document.querySelectorAll("[data-recipe-row]")]
  .find(el => !el.querySelector("[data-delete-recipe]")
    && !el.querySelector("[data-restore-recipe]")
    && [...state().recipes].filter(r => r.name.en === el.querySelector(".opt-name").textContent.trim()).length === 1);
assert(libraryRow, "a library recipe is listed in the book");
const libraryId = libraryRow.dataset.recipeRow;
const libraryName = libraryRow.querySelector(".opt-name").textContent.trim();
assert(seenNames.has(libraryName), "the chosen dish is a real recipe name");
const libraryInWeek = state().assignments.filter(row => row.recipeId === libraryId).length;
await click(libraryRow.querySelector("[data-remove-recipe]"), 350);
assert(/Never offer this dish again\?|Take this out of your pool\?/.test(text()), "removing a dish asks first");
await click(confirm(), 900);
assert(state().removed.some(row => row.recipeId === libraryId), "the choice is stored for this household only");
assert(state().recipes.some(recipe => recipe.id === libraryId), "the shared library recipe itself is not deleted");
assert(!state().assignments.some(row => row.recipeId === libraryId), `it left the ${libraryInWeek} planned meal(s)`);
assert(!document.querySelector(`[data-recipe-row="${libraryId}"]`), "and it is no longer in the pool list");
console.log(`REMOVE LIBRARY DISH: “${libraryName}” left ${libraryInWeek} planned meal(s), the row stays for everyone`);

// The picker must not offer it, and a menu that contains it must not plan it.
await nav("Plan");
await click(button("Change"), 350);
assert(text().includes("Choose a recipe"), "picker opened");
const offered = [...document.querySelectorAll(".recipe-option .opt-name")].map(el => el.textContent.trim());
assert(!offered.includes(libraryName), "the picker no longer offers the removed dish");
await click(button("Menus", document.querySelector(".sheet")), 250);
// Menus are built from library presets, so at least one of them still points at
// the dish that just left the pool. That card must say so — a dropped meal
// cannot vanish from a menu without a word.
const droppedCards = [...document.querySelectorAll(".menu-card")]
  .filter(card => /removed|pašalinta/i.test(card.textContent));
assert(droppedCards.length > 0, "a menu card says how many dishes it had to drop");
console.log(`REMOVE LIBRARY DISH: ${droppedCards.length} menu card(s) admit they skip ${libraryName}`);
await click(document.querySelector(".sheet .close-btn"), 400);
assert(!document.querySelector(".sheet"), "picker closed");

// Apply the menu that used to contain it: the removed slot must stay empty.
await click(button("Change"), 350);
await click(button("Menus", document.querySelector(".sheet")), 250);
const targetCard = [...document.querySelectorAll(".menu-card")][0];
const applyTo = [...targetCard.querySelectorAll("button")].find(el => el.textContent.includes("Apply to"));
await click(applyTo, 900);
const applied = state().assignments.filter(row => row.recipeId === libraryId);
assert(applied.length === 0, "applying a day menu does not bring the removed dish back");
console.log("REMOVE LIBRARY DISH: menus skip it instead of secretly planning it");

// Put it back.
await nav("Recipes");
await click(document.querySelector("[data-view-removed]"), 350);
assert(text().includes("Removed"), "the removed list is open");
const backRow = document.querySelector(`[data-recipe-row="${libraryId}"] [data-restore-recipe]`);
assert(backRow, "the removed dish is listed with a way back");
await click(backRow, 900);
assert(!(state().removed || []).some(row => row.recipeId === libraryId), "the removal is undone");
await click(document.querySelector("[data-view-removed]"), 350);
await nav("Plan");
await click(button("Change"), 350);
const offeredAgain = [...document.querySelectorAll(".recipe-option .opt-name")].map(el => el.textContent.trim());
assert(offeredAgain.includes(libraryName), "and it is offered again");
await click(document.querySelector(".sheet .close-btn"), 400);
console.log("REMOVE LIBRARY DISH: ↺ put back, and the picker offers it again");

// 5f. A deleted own recipe is not lost either: the marker keeps the whole dish,
// so ↺ rebuilds it with its ingredients — a week's shopping needs them.
await nav("Recipes");
await click(document.querySelector("[data-view-removed]"), 350);
const deletedRow = document.querySelector(`[data-recipe-row="${saved.id}"]`);
assert(deletedRow, "the deleted own recipe is still listed under 🚫 Removed");
assert(deletedRow.textContent.includes("Smoke test bowl"), "with the name it had");
assert(!deletedRow.textContent.includes(saved.id), "and not with its id slug instead of a name");
const removedNames = [...document.querySelectorAll("[data-recipe-row] .opt-name")].map(el => el.textContent.trim());
assert(new Set(removedNames).size === removedNames.length, "no dish is listed twice in 🚫 Removed");
await click(deletedRow.querySelector("[data-restore-recipe]"), 900);
const rebuilt = state().recipes.find(recipe => recipe.id === saved.id);
assert(rebuilt, "↺ put the deleted recipe back in the book");
assert(rebuilt.ingredients?.length === saved.ingredients.length, "with its ingredients, not an empty shell");
assert(rebuilt.householdId !== null, "as your own recipe again");
assert(!(state().removed || []).some(row => row.recipeId === saved.id), "and the marker is gone");
await click(document.querySelector("[data-view-removed]"), 350);
await nav("Plan");
await click(button("Change"), 350);
const rebuiltOffer = [...document.querySelectorAll(".recipe-option .opt-name")].map(el => el.textContent.trim());
assert(rebuiltOffer.includes("Smoke test bowl"), "the rebuilt dish is offered by the picker again");
await click(document.querySelector(".sheet .close-btn"), 400);
console.log("REMOVE LIBRARY DISH: 🗑 deleted, then ↺ rebuilt with its ingredients");

// 6. Non-vegetarian input is blocked client-side.
await click(button("Change"), 300);
await click(button("New recipe", [...document.querySelectorAll(".sheet")].at(-1)), 400);
await setInput([...document.querySelectorAll(".sheet input")][0], "Chicken surprise");
await setInput([...document.querySelectorAll(".sheet input[type=number]")][1], "500");
const meatInputs = [...document.querySelectorAll(".sheet .card-soft input")];
await setInput(meatInputs[0], "Chicken breast");
await setInput(meatInputs[2], "150");
await click(button("Save", document.querySelector(".sheet-foot")), 500);
assert(text().includes("Remove meat or fish"), "vegetarian guard message");
assert(!state().recipes.some(recipe => recipe.name.en === "Chicken surprise"), "meat recipe not saved");
console.log("VEGETARIAN GUARD: chicken rejected");
await click(button("Cancel", document.querySelector(".sheet-foot")), 250);

// 7. Language switch.
await click(document.querySelector(".header-actions .lang-btn"), 350);
assert(text().includes("Mūsų stalas"), "Lithuanian UI");
assert(text().includes("Planas"), "Lithuanian nav");
console.log("LANGUAGE: Lithuanian renders");
await click(document.querySelector(".header-actions .lang-btn"), 350);
assert(text().includes("Our Table"), "English UI restored");

// 7b. Photo capture entry points.
await nav("Plan");
await click(document.querySelector(".scan-btn"), 350);
assert(document.querySelector(".sheet-title")?.textContent.includes("Snap it"), "photo sheet opened from the plan");
const scanTabs = [...document.querySelectorAll(".sheet .segmented button")].map(el => el.textContent);
assert(scanTabs.some(label => label.includes("Meal photo")) && scanTabs.some(label => label.includes("Nutrition label")), "photo sheet offers meal and label modes");
assert(button("Take a photo", document.querySelector(".sheet")), "camera action present");
await click(document.querySelector(".sheet .close-btn"), 250);

await click(button("Change"), 300);
await click(button("New recipe", [...document.querySelectorAll(".sheet")].at(-1)), 400);
const editor = [...document.querySelectorAll(".sheet")].at(-1);
await click(button("Nutrition label", editor), 350);
assert([...document.querySelectorAll(".sheet-title")].some(el => el.textContent.includes("Snap it")), "photo sheet opened from the recipe editor");
await click([...document.querySelectorAll(".sheet .close-btn")].at(-1), 300);
await click(button("Cancel", [...document.querySelectorAll(".sheet-foot")].at(-1)), 300);
console.log("PHOTO: camera sheet reachable from the plan and the recipe editor");

// 7b2. Tap the drag handle to move a whole slot, then move it back.
await nav("Plan");
const slotIds = () => {
  const map = {};
  for (const row of state().assignments) {
    if (row.day !== activeDay) continue;
    map[row.slot] = [...(map[row.slot] || []), row.recipeId].sort();
  }
  return map;
};
const beforeMove = slotIds();
// Lunch, not breakfast: the old bug was that only the first slot could ever be
// dragged, so testing breakfast proved nothing.
const grip = document.querySelector("[data-drop-slot='lunch'] .meal-grip");
assert(grip, "meal has a drag handle");
await act(async () => {
  grip.dispatchEvent(new dom.window.MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 300, pointerType: "touch" }));
  await sleep(120);
});
await act(async () => {
  dom.window.dispatchEvent(new dom.window.MouseEvent("pointerup", { bubbles: true, clientX: 10, clientY: 300, pointerType: "touch" }));
  await sleep(300);
});
assert(document.querySelectorAll(".move-here").length === 3, "picking a meal up offers every other slot as a target");
assert(document.querySelector(".pick-bar"), "a hint says what to do next");
await click(document.querySelector("[data-drop-slot='dinner'] .move-here"), 700);
const afterMove = slotIds();
assert(!document.querySelector(".move-here"), "targets disappear once the move is done");
assert(JSON.stringify(afterMove.lunch) === JSON.stringify(beforeMove.dinner), "lunch meal landed in dinner");
assert(JSON.stringify(afterMove.dinner) === JSON.stringify(beforeMove.lunch), "the dinner meal swapped back into lunch");
console.log("MOVE: any slot can be picked up and moved (lunch ⇄ dinner)");

// 7c. Hide a whole section for the day, then restore it.
await nav("Plan");
const zonesBefore = document.querySelectorAll("[data-drop-slot]").length;
assert(zonesBefore === 4, `four sections before hiding (${zonesBefore})`);
await click(document.querySelector(".slot-remove"), 250);
const hideDialog = text();
assert(hideDialog.includes("Remove this meal section from this day?"), "section removal asks first");
await click(confirm(), 700);
assert(document.querySelectorAll("[data-drop-slot]").length === 3, "hidden section is gone from the day");
const addSectionButton = button("Add a meal section");
assert(addSectionButton, "removed section can be restored");
await click(addSectionButton, 300);
await click(document.querySelector(".modal .recipe-option"), 700);
assert(document.querySelectorAll("[data-drop-slot]").length === 4, "restored section is back");
console.log("SECTIONS: hide and restore a whole meal section");

// 7d. Generate a brand-new recipe idea and reroll it.
await nav("Sous-chef");
// One composer: the wish, the time budget, the meal type and the rules all sit
// in the same card as the Generate button. Nothing here edits a chosen recipe.
const composer = document.querySelector(".sous-card");
assert(composer, "the sous-chef composer is one card");
assert(composer.querySelector("[data-action='generate']"), "Generate lives in that card");
assert(composer.querySelector("[data-field='wish']"), "the wish box lives in that card");
assert(/Ready in/i.test(composer.textContent), "the time budget is offered next to it");
assert(/Meal type|Type/i.test(composer.textContent), "the meal type is offered next to it");
assert(/Rules|Filters/i.test(composer.textContent), "the rules are offered next to it");
const basePicker = composer.querySelector("select");
assert(!basePicker || basePicker.closest("details")?.open === false, "a base meal is optional and starts collapsed");
assert(!composer.querySelector("[data-action='generate']").disabled, "Generate works with nothing selected");
await click(document.querySelector("[data-action='generate']"), 900);
assert(document.querySelector(".idea-card"), "idea preview appears");
const firstIdea = document.querySelector(".idea-name")?.textContent?.trim();
assert(firstIdea && firstIdea.length > 3, `idea has a name (${firstIdea})`);
const reroll = document.querySelector("[data-action='reroll']");
assert(reroll, "reroll control in the idea preview");
await click(reroll, 900);
const secondIdea = document.querySelector(".idea-name")?.textContent?.trim();
assert(secondIdea && secondIdea !== firstIdea, `reroll gives a new idea (${firstIdea} → ${secondIdea})`);
// A wish written as a sentence, not just an ingredient: "curd sweet" has to
// come back as something sweet that actually contains curd.
const wishInput = document.querySelector("[data-field='wish']");
assert(wishInput, "the wish box is on screen");
await setInput(wishInput, "lactose free curd sweet");
const wishChipText = [...document.querySelectorAll(".stock-badge")].map(el => el.textContent).join(" ");
assert(wishChipText.includes("Sweet"), `the app understood "sweet" (${wishChipText.trim()})`);
await click(document.querySelector("[data-action='generate']"), 1000);
const sweetIdea = document.querySelector(".idea-card");
assert(sweetIdea, "a sweet idea appears");
assert(sweetIdea.textContent.includes("Sweet"), `the idea is marked sweet (${sweetIdea.querySelector(".opt-meta")?.textContent})`);
const ideaIngredients = sweetIdea.querySelector(".idea-ingredients")?.textContent || "";
assert(/curd/i.test(ideaIngredients), `the idea really contains curd (${ideaIngredients.slice(0, 80)})`);
// When the AI layer cannot answer, the card says so instead of looking broken.
assert(sweetIdea.querySelector(".ai-note-line"), "the card explains the fallback");
console.log(`WISH: "lactose free curd sweet" → ${sweetIdea.querySelector(".idea-name")?.textContent}`);

// 7d-quater. The suggestion list must exist on a phone, where the browser's
// own <datalist> does not. Tapping the box offers ingredients, typing narrows
// them, and one tap pins what was chosen.
assert(!document.querySelector("datalist"), "no browser-only datalist is relied on");
await click(document.querySelector("[data-field='must']"), 250);
const picker = document.querySelector("[data-picker='must']");
assert(picker, "tapping the Must include box opens the ingredient list");
const pickerKeys = [...picker.querySelectorAll("[data-pick]")].map(el => el.dataset.pick);
assert(pickerKeys.length >= 5, `the list offers ingredients (${pickerKeys.length})`);
assert(pickerKeys.includes("natural-tofu"), "proteins come first in an empty list");
await setInput(document.querySelector("[data-field='must']"), "chick");
const narrowed = [...document.querySelectorAll("[data-picker='must'] [data-pick]")].map(el => el.dataset.pick);
assert(narrowed.includes("canned-chickpeas"), `typing narrows the list (${narrowed.join(", ")})`);
assert(!narrowed.includes("natural-tofu"), "an unrelated ingredient drops out");
await click(document.querySelector("[data-picker='must'] [data-pick='canned-chickpeas']"), 300);
assert(!document.querySelector("[data-picker='must']"), "the list closes after a pick");
assert(/Avinžirniai|Chickpeas/i.test(document.querySelector(".sous-card .pin-chip")?.textContent || ""), "the picked ingredient is pinned");
await click(document.querySelector(".sous-card .pin-chip button"), 250);
console.log(`PICKER: ${pickerKeys.length} ingredients on tap, "chick" → ${narrowed.length}, one tap pins it`);

// 7d-quinquies. The calorie box can be emptied. It used to snap back to 0, so
// 450 could only ever be typed as 0450.
await nav("Sous-chef");
const kcalField = document.querySelector(".sous-card .input[type='number']");
assert(kcalField, "the calorie field is on screen");
await setInput(kcalField, "");
assert(document.querySelector(".sous-card .input[type='number']").value === "", "the field can be emptied");
await setInput(document.querySelector(".sous-card .input[type='number']"), "450");
assert(document.querySelector(".sous-card .input[type='number']").value === "450", "and typing 450 gives 450, not 0450");
console.log("CALORIES: cleared, then 450 stays 450");

// 7d-bis. Build a dish around one ingredient the person names.
// Start from an empty wish box: a leftover "sweet" would fight the pin.
await setInput(document.querySelector("[data-field='wish']"), "");
const mustInput = document.querySelector("[data-field='must']");
assert(mustInput, "the must-include box is on screen");
await setInput(mustInput, "vegan meat");
await click(document.querySelector("[data-action='add-must']"), 250);
const pinChip = document.querySelector(".pin-chip");
assert(pinChip && /Vegan meat/i.test(pinChip.textContent), `the ingredient is pinned (${pinChip?.textContent})`);
await click(document.querySelector("[data-action='generate']"), 1000);
const pinnedCard = document.querySelector(".idea-card");
const pinnedIngredients = pinnedCard.querySelector(".idea-ingredients")?.textContent || "";
assert(/vegan meat/i.test(pinnedIngredients), `the dish really contains it (${pinnedIngredients.slice(0, 90)})`);
assert(!/Built without/i.test(pinnedCard.textContent), "nothing is quietly dropped");
assert(pinnedCard.querySelector(".pin-line.ok"), "the card confirms what went in");
const pinnedMeta = pinnedCard.querySelector(".opt-meta")?.textContent || "";
assert(/🔥 4\d\d|🔥 5\d\d|🔥 6\d\d/.test(pinnedMeta), `it still fits the calorie range (${pinnedMeta.trim()})`);
console.log(`MUST INCLUDE: "vegan meat" → ${pinnedCard.querySelector(".idea-name")?.textContent} · ${pinnedMeta.replace(/\s+/g, " ").trim()}`);
// Take it back off so the rest of the flow starts from a clean composer.
await click(document.querySelector(".sous-card .pin-chip button"), 200);

// jsdom has no image decoder, so the photo path gets a stand-in: a bitmap of a
// known size and a canvas that "encodes" instantly. The code under test —
// downscale, read, delete — is the real one.
globalThis.createImageBitmap = async () => ({ width: 1600, height: 1200, close() {} });
Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "getContext", { value: () => ({ drawImage() {} }), configurable: true });
Object.defineProperty(dom.window.HTMLCanvasElement.prototype, "toDataURL", { value: () => "data:image/jpeg;base64,LQUJD", configurable: true });
const pickPhoto = async input => {
  const file = new dom.window.File(["fake-bytes"], "label.jpg", { type: "image/jpeg" });
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => {
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    await sleep(220);
  });
};

// 7d-ter. A product from its own packaging: paste the label, read it, cook
// with its real numbers. This is the exact text of a Lithuanian label.
const LABEL = `**Veganiški pjausniai kumpio stiliaus, 80 g**

**Maistinė vertė (100 g/ml)**

Energinė vertė922.00 kJ / 220.00 Kcal

Riebalai9.50 g

Sočiosios riebalų rūgštys0.80 g

Angliavandeniai8.40 g

Cukrūs2.20 g

Baltymai24.30 g

Druska1.30 g`;
await click(document.querySelector("[data-action='add-product']"), 400);
assert(document.querySelector(".sheet-title")?.textContent.includes("Add a product"), "product sheet opened");
// A label can be photographed instead of typed. The picture is a one-time
// input: the sheet says so, and there is a typing path right underneath for
// phones or households where the AI function is not set up.
const photoButton = document.querySelector("[data-action='photo-label']");
assert(photoButton && /photograph/i.test(photoButton.textContent), `the sheet offers a photo (${photoButton?.textContent.trim()})`);
assert(/type \/ paste the label/i.test(document.querySelector(".sheet")?.textContent || ""), "typing the label stays available");
// Photograph it instead: the picture is shown while it is being read, and gone
// the moment the numbers are in hand — never stored anywhere.
await pickPhoto(document.querySelector("[data-photo='camera']"));
assert(document.querySelector(".photo-preview"), "the picture is previewed before it is read");
assert(document.querySelector("[data-action='read-photo']"), "the read button appears once there is a picture");
await click(document.querySelector("[data-action='read-photo']"), 400);
// Demo mode has no AI key, so the sheet says what it needs and does not pretend.
assert(/needs the AI function/i.test(text()), "without the AI function the sheet says so");
assert(!document.querySelector(".photo-preview") && !document.querySelector("[data-action='read-photo']"), "the picture is deleted even when the read fails");
console.log("LABEL PHOTO: preview → read → picture deleted, typing offered instead");
await setInput(document.querySelector("[data-field='label']"), LABEL);
await click(document.querySelector("[data-action='read-label']"), 300);
const nameField = document.querySelector("[data-field='product-name']");
assert(/Veganiški pjausniai/i.test(nameField.value), `name read from the label (${nameField.value})`);
const numberFields = [...document.querySelectorAll(".sheet .input[type=number]")].map(input => input.value);
assert(numberFields[0] === "220", `calories read (${numberFields[0]})`);
assert(numberFields[1] === "24.3", `protein read (${numberFields[1]})`);
assert(numberFields[2] === "8.4", `carbs read (${numberFields[2]})`);
assert(numberFields[3] === "9.5", `fat read (${numberFields[3]})`);
assert(numberFields[4] === "80", `pack size read (${numberFields[4]})`);
await click(document.querySelector("[data-use='sandwich']"), 150);
await click(document.querySelector("[data-use='pizza']"), 150);
await click(document.querySelector("[data-use='salad']"), 150);
const chosenUses = [...document.querySelectorAll(".sheet .chip.active")].map(el => el.textContent.trim());
assert(chosenUses.length === 3, `three uses picked (${chosenUses.join(", ")})`);
await click(button("Save product", document.querySelector(".sheet-foot")), 900);
assert(!document.querySelector(".sheet-title")?.textContent.includes("Add a product"), "sheet closed after saving");
const productChip = [...document.querySelectorAll(".sous-card .pin-chip")].map(el => el.textContent).join(" | ");
assert(/pjausniai/i.test(productChip), `the product is pinned (${productChip})`);
const storedProduct = state().products?.find(row => /pjausniai/i.test(row.nameEn));
assert(storedProduct && storedProduct.kcal === 220 && storedProduct.protein === 24.3, "product saved with its real values");
// Saved products get their own shelf, so the next cooking session starts with
// a tap instead of retyping the label.
const shelf = document.querySelector("[data-products='saved']");
assert(shelf && /My products/i.test(shelf.parentElement?.textContent || ""), "saved products have a shelf");
const shelfChip = [...(shelf?.querySelectorAll("[data-product]") || [])].find(el => /pjausniai/i.test(el.textContent));
assert(shelfChip && shelfChip.dataset.product === storedProduct.key, "the new product is one tap from the sous-chef");
assert(/✓/.test(shelfChip.textContent), "and it shows as picked, because saving already pinned it");
// A long packaging name must not stretch the page: the shelf is one sideways
// line and the name is a truncating span, not the whole chip.
assert(shelf.classList.contains("product-shelf"), "the shelf is a single sideways-scrolling line");
assert(shelfChip.classList.contains("product-chip"), "each saved product is a compact chip");
const chipName = shelfChip.querySelector(".product-chip-name");
assert(chipName && /pjausniai/i.test(chipName.textContent), `the name has its own ellipsis box (${chipName?.textContent})`);
assert(shelfChip.querySelector(".product-chip-meta"), "the numbers are a separate, fixed-width part");
// The same product is reachable from the Must include list, and the chip it
// creates carries the product's name rather than its storage key.
await setInput(document.querySelector("[data-field='must']"), "pjaus");
const productPick = document.querySelector("[data-picker='must'] [data-pick^='p-']");
assert(productPick, "a saved product appears in the ingredient list");
await click(productPick, 300);
const pickedChip = document.querySelector(".sous-card .pin-chip")?.textContent || "";
assert(/pjausniai/i.test(pickedChip) && !/p-vegan|p-vegai/i.test(pickedChip), `the chip is named, not keyed (${pickedChip})`);
await setInput(document.querySelector("[data-field='must']"), "");
console.log("PICKER: a saved product is pinned from the list, with its name");

await click(document.querySelector("[data-action='generate']"), 1200);
const productCard = document.querySelector(".idea-card");
const productIngredients = productCard.querySelector(".idea-ingredients")?.textContent || "";
assert(/pjausniai/i.test(productIngredients), `the dish uses the product (${productIngredients.slice(0, 100)})`);
// Sliced ham belongs in bread, not in a stew.
const shape = productCard.querySelector(".idea-name")?.textContent || "";
assert(/sandwich|pizza|wrap|salad|bowl|toast/i.test(shape), `the shape suits a slice (${shape})`);
assert(!/stew|curry|roast|skillet/i.test(shape), `it is not stewed (${shape})`);
assert(productCard.querySelector(".pin-line.ok"), "the card confirms what went in");
console.log(`OWN PRODUCT: label → ${productCard.querySelector(".idea-name")?.textContent} · ${productCard.querySelector(".opt-meta")?.textContent.replace(/\s+/g, " ").trim()}`);
await click(document.querySelector(".sous-card .pin-chip button"), 300);
assert(!document.querySelector(".sous-card .pin-chip"), "unpinning from the cards clears it everywhere");
// The shelf chip is the other half of the same switch.
await click(document.querySelector(`[data-product='${storedProduct.key}']`), 300);
assert(/pjausniai/i.test([...document.querySelectorAll(".sous-card .pin-chip")].map(el => el.textContent).join(" ")), "a shelf tap pins the product again");
await click(document.querySelector(`[data-product='${storedProduct.key}']`), 300);
assert(!document.querySelector(".sous-card .pin-chip"), "a second tap lets it go");
console.log("MY PRODUCTS: shelf chip pins and unpins the saved ham");

// Editing one: the same product, with different numbers. Nothing new appears.
await click(document.querySelector("[data-action='manage-products']"), 400);
assert(document.querySelector("[data-products='list']"), "manage opens the list");
await click(document.querySelector(`[data-product-row='${storedProduct.key}'] [data-action='edit-product']`), 400);
assert(/Edit this product/i.test(text()), "the sheet switches to editing");
const editFields = [...document.querySelectorAll(".sheet .input[type=number]")].map(input => input.value);
assert(editFields[0] === "220" && editFields[1] === "24.3", `the saved numbers are in the form (${editFields.join("/")})`);
await setInput(document.querySelector(".sheet .input[type=number]"), "210");
// While editing, the way back to a blank form is a button, not a heading.
assert(document.querySelector("[data-action='new-product']"), "editing offers a way back to a new product");
await click(document.querySelector("[data-action='save-product']"), 900);
const edited = (state().products || []).find(row => row.key === storedProduct.key);
assert(edited && edited.kcal === 210, `the edit is saved (${edited?.kcal})`);
assert((state().products || []).filter(row => /pjausniai/i.test(row.nameEn)).length === 1, "editing did not create a second product");
assert((state().products || []).every(row => row.key !== "p-undefined"), "the edit kept its key");
console.log("EDIT PRODUCT: 220 → 210 kcal, same product, same key");

// Removing one: the list is the first thing the sheet shows, the ✕ asks before
// it throws anything away, and a pin that pointed at it goes with it.
// Saving an edit re-pins the product, so make sure it is pinned exactly once.
const pinnedNow = () => /pjausniai/i.test([...document.querySelectorAll(".sous-card .pin-chip")].map(el => el.textContent).join(" "));
if (!pinnedNow()) await click(document.querySelector(`[data-product='${storedProduct.key}']`), 300);
assert(pinnedNow(), "pinned before the delete");
await click(document.querySelector("[data-action='manage-products']"), 400);
const list = document.querySelector("[data-products='list']");
assert(list, "managing opens on the saved list, not on an empty form");
// It has to be at the top: at the bottom of a long form nobody finds it.
const photoButtonBelow = document.querySelector("[data-action='photo-label']");
assert(
  list.compareDocumentPosition(photoButtonBelow) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
  "the saved list sits above the add-a-product form",
);
const productRow = document.querySelector(`[data-product-row='${storedProduct.key}']`);
assert(productRow && /210 kcal/i.test(productRow.textContent), "the saved product is listed with its edited numbers");
await click(productRow.querySelector("[data-action='delete-product-ask']"), 250);
assert(/Remove this product/i.test(document.querySelector(`[data-product-row='${storedProduct.key}']`)?.textContent || ""), "it asks first");
assert((state().products || []).some(row => row.key === storedProduct.key), "nothing is deleted by the first tap");
await click(document.querySelector("[data-action='delete-product']"), 800);
assert(!document.querySelector(`[data-product-row='${storedProduct.key}']`), "the row is gone from the list");
assert(!(state().products || []).some(row => row.key === storedProduct.key), "the product is gone from storage");
assert(!document.querySelector(".sous-card .pin-chip"), "and its pin went with it");
console.log("DELETE PRODUCT: ✕ → asks → gone from the list, the shelf and the pins");
await click(button("Cancel", document.querySelector(".sheet-foot")), 400);

await click(button("Review & save"), 500);
assert(text().includes("Offline idea engine"), "generated draft opens in the editor for review");
assert([...document.querySelectorAll(".sheet-title")].some(el => el.textContent.includes("New recipe")), "draft uses the new-recipe editor");
await click(button("Cancel", [...document.querySelectorAll(".sheet-foot")].at(-1)), 300);
console.log(`IDEAS: generated and rerolled "${firstIdea}" → "${secondIdea}"`);

// 7e. The camera by the day menu: a plate the app has never seen should land
// on the day being looked at, not vanish into the recipe book.
await nav("Plan");
await click(document.querySelector(".scan-btn"), 350);
assert(/It will be added to/.test(text()), "the camera says which day it fills");
assert(/Use these values|Take a photo/.test(text()), "the plate tab is open, not the label tab");
await pickPhoto(document.querySelector(".sheet input[type='file']"));
await click(button("Read it"), 600);
assert(/needs the AI function|not set up|AI/i.test(text()), "without the AI function it says so and offers the numbers");
await setInput(document.querySelector(".sheet .input[inputmode='numeric']"), "520");
// Calories alone are not a meal the app will store; the macro is what the plan
// is fitted against, so the sheet asks for it too.
await setInput(document.querySelector(".sheet .input[inputmode='decimal']"), "30");
const mealName = "Photo plate test";
const nameBox = [...document.querySelectorAll(".sheet .input")].find(input => input.placeholder === "Photo meal");
await setInput(nameBox, mealName);
await click(button("Use these values"), 400);
assert(text().includes("New recipe"), "the plate opens as a draft you can correct");
await click(button("Save", document.querySelector(".sheet-foot")), 1400);
const photoRecipe = (state().recipes || []).find(row => (row.name?.en || "") === mealName);
assert(photoRecipe, "the photographed meal is saved to the recipe book");
const placed = (state().assignments || []).find(row => row.recipeId === photoRecipe.id);
assert(placed, "and it is on the plan, not only in the book");
assert(placed.day === todayIndex(), `it landed on the day on screen (day ${placed.day})`);
console.log(`PLAN CAMERA: photo → draft → saved into day ${placed.day} (${placed.slot})`);

// 8. Week reset keeps pantry, clears plan.
await nav("Pantry");
const pantryBefore = state().pantry.length;
await click(button("⚙️", document.querySelector(".header-actions")), 300);
assert(text().includes("Invite code"), "settings open");
await click(button("Clear the current week"), 300);
await click(confirm(), 900);
assert(state().assignments.length === 0, "plan cleared");
assert(state().pantry.length === pantryBefore, "pantry kept");
console.log("RESET WEEK: plan cleared, pantry kept");

// 9. A whole recipe pasted into one box fills the fields by itself — from the
// recipe book, which is where a person writes a recipe from scratch.
await nav("Recipes");
const bookAdd = [...document.querySelectorAll("button")].find(el => /^\s*[+＋]\s*New\s*$/i.test(el.textContent));
assert(bookAdd, "the recipe book offers a new recipe");
await click(bookAdd, 450);
const importSheet = [...document.querySelectorAll(".sheet")].at(-1);
const pasteToggle = importSheet.querySelector("[data-import-recipe]");
assert(pasteToggle, "the editor offers to read a pasted recipe");
await click(pasteToggle, 200);
const pasteBox = importSheet.querySelector("[data-import-text]");
assert(pasteBox, "the paste box opened");
await setInput(pasteBox, `Creamy Chickpea Bowl (Kreminis avinžirnių dubenėlis)
Serves 2
Prep time: 20 minutes
Ingredients
- 150 g canned chickpeas
- 2 tbsp olive oil
- 1 1/2 tsp ground cumin
- 1 onion
Method
1. Warm the oil, add the onion and cook softly.
2. Add the chickpeas and cumin, simmer ten minutes.
Per serving: 420 kcal, 18 g protein, 48 g carbs, 17 g fat`);
await click(importSheet.querySelector("[data-import-apply]"), 400);
assert(importSheet.querySelector("[data-import-note]"), "the import reports what it read");
const importedName = importSheet.querySelector("input");
assert(importedName.value === "Creamy Chickpea Bowl", `name filled from the paste (${importedName.value})`);
// Prep minutes, then kcal/protein/carbs/fat — the form's own order.
const importedNumbers = [...importSheet.querySelectorAll("input[type=number]")].map(input => input.value);
assert(importedNumbers.slice(0, 5).join("/") === "20/420/18/48/17", `prep and macros filled from the paste (${importedNumbers.slice(0, 5).join("/")})`);
const importedRows = [...importSheet.querySelectorAll(".card-soft")].filter(card => card.querySelector("select"));
assert(importedRows.length >= 4, "ingredient rows created from the paste");
const importedUnits = importedRows.map(row => row.querySelector("select").value);
assert(importedUnits.includes("tbsp") && importedUnits.includes("tsp"), `spoons kept as written (${importedUnits.join(",")})`);
const spoonOption = [...importedRows[1].querySelector("select").options].map(option => option.value);
assert(spoonOption.includes("tbsp") && spoonOption.includes("tsp"), "both spoons are offered in the unit list");
await click(button("Save", document.querySelector(".sheet-foot")), 900);
const importedRecipe = state().recipes.find(recipe => recipe.name.en === "Creamy Chickpea Bowl");
assert(importedRecipe, "the pasted recipe saved");
assert(importedRecipe.kcal === 420 && importedRecipe.protein === 18, "the saved recipe kept its nutrition");
assert(importedRecipe.ingredients.some(item => item.unit === "tbsp" && item.amount === 2), "the saved recipe kept the spoon");
console.log(`IMPORT: pasted recipe saved as "${importedRecipe.name.en}" with ${importedRecipe.ingredients.length} ingredients, ${importedRecipe.kcal} kcal`);

// 10. The pantry counts volume, not spoons: a tbsp there would be a new kind of stock.
await nav("Pantry");
const pantryAdd = [...document.querySelectorAll("button")].find(el => /Add (an )?item|Add to pantry/i.test(el.textContent));
if (pantryAdd) {
  await click(pantryAdd, 350);
  const pantrySheet = [...document.querySelectorAll(".sheet")].at(-1);
  const unitOptions = [...pantrySheet.querySelectorAll("select option")].map(option => option.value);
  assert(!unitOptions.includes("tbsp") && !unitOptions.includes("tsp"), `the pantry offers no spoons (${unitOptions.join(",")})`);
  await click(pantrySheet.querySelector(".sheet .close-btn") || button("Cancel", pantrySheet), 300);
  console.log("PANTRY UNITS: g / ml / vnt only, spoons are converted before they get there");
}

assert(errors.length === 0, `console errors: ${errors.slice(0, 3).join(" | ")}`);
root.unmount();
console.log("FLOW SMOKE OK");
