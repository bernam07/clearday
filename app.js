"use strict";

const YEAR = 2027;
const STORAGE_KEY = "plano-calendar-v2";
const LEGACY_STORAGE_KEY = "plano-ferias-2027";
const DEFAULT_CATEGORIES = [
  { id: "holiday", name: "Feriados", color: "#e89a45", locked: true },
  { id: "personal", name: "Personal", color: "#a7d6ad", locked: false },
  { id: "work", name: "Trabalho", color: "#274c77", locked: false },
  { id: "vacation", name: "Férias", color: "#7d8ed6", locked: true },
  { id: "closure", name: "Office closure", color: "#d19a61", locked: true },
];
const DEFAULTS = {
  vacationAllowance: 22,
  closureAllowance: 5,
  plan: {},
  events: [],
  categories: DEFAULT_CATEGORIES.map((category) => ({ ...category })),
  hiddenCategoryIds: [],
};
const MONTHS = new Intl.DateTimeFormat("pt-PT", { month: "long", year: "numeric" });
const LONG_DATE = new Intl.DateTimeFormat("pt-PT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const SHORT_DATE = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short" });
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const calendarEl = document.querySelector("#month-grid");
const notice = document.querySelector("#notice");
const eventDialog = document.querySelector("#event-dialog");
const categoryDialog = document.querySelector("#category-dialog");
const allowanceInputs = {
  vacation: document.querySelector("#vacation-allowance"),
  closure: document.querySelector("#closure-allowance"),
};

let state = loadState();
let activeTab = "calendar";
let selectedDate = todayKey();
let visibleMonth = monthStart(selectedDate);
let deferredInstallPrompt = null;
let draggedCategory = null;

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function todayKey() {
  return localDateKey(new Date());
}

function monthStart(dateKey) {
  const [year, month] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, 1, 12);
}

function parseLocalDate(dateKey) {
  if (!ISO_DATE.test(dateKey)) return null;
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function holidayDates(year) {
  const easter = easterSunday(year);
  const goodFriday = new Date(year, easter.getMonth(), easter.getDate() - 2, 12);
  const corpusChristi = new Date(year, easter.getMonth(), easter.getDate() + 60, 12);
  const fixed = [
    [`${year}-01-01`, "Ano Novo"],
    [localDateKey(goodFriday), "Sexta-feira Santa"],
    [localDateKey(easter), "Páscoa"],
    [`${year}-04-25`, "Dia da Liberdade"],
    [`${year}-05-01`, "Dia do Trabalhador"],
    [localDateKey(corpusChristi), "Corpo de Deus"],
    [`${year}-06-10`, "Dia de Portugal"],
    [`${year}-08-15`, "Assunção de Nossa Senhora"],
    [`${year}-10-05`, "Implantação da República"],
    [`${year}-11-01`, "Dia de Todos os Santos"],
    [`${year}-12-01`, "Restauração da Independência"],
    [`${year}-12-08`, "Imaculada Conceição"],
    [`${year}-12-25`, "Natal"],
  ];
  return Object.fromEntries(fixed);
}

function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12);
}

function normalizeAllowance(value, fallback, max) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.min(max, Math.round(number))) : fallback;
}

function normalizeCategories(categories) {
  const valid = Array.isArray(categories) ? categories : [];
  const byId = new Map(valid
    .filter((category) => category && typeof category.id === "string" && typeof category.name === "string" && /^#[\da-f]{6}$/i.test(category.color))
    .map((category) => [category.id, { ...category, name: category.name.trim().slice(0, 30) }])
    .filter(([, category]) => category.name));
  for (const builtin of DEFAULT_CATEGORIES) {
    if (!byId.has(builtin.id)) byId.set(builtin.id, { ...builtin });
    else byId.set(builtin.id, { ...byId.get(builtin.id), locked: builtin.locked });
  }
  return [...byId.values()];
}

function normalizePlan(rawPlan) {
  const plan = {};
  if (!rawPlan || typeof rawPlan !== "object" || Array.isArray(rawPlan)) return plan;
  for (const [date, rawEntry] of Object.entries(rawPlan)) {
    const parsedDate = parseLocalDate(date);
    if (!parsedDate || parsedDate.getFullYear() !== YEAR || parsedDate.getDay() === 0 || parsedDate.getDay() === 6) continue;
    const entry = typeof rawEntry === "string" ? { type: rawEntry, approved: false } : rawEntry;
    if (!entry || !["vacation", "closure"].includes(entry.type) || holidayDates(YEAR)[date]) continue;
    plan[date] = { type: entry.type, approved: entry.type === "vacation" && entry.approved === true };
  }
  return plan;
}

function normalizeEvents(events) {
  if (!Array.isArray(events)) return [];
  return events.filter((event) =>
    event && typeof event.id === "string" &&
    typeof event.title === "string" && event.title.trim() &&
    parseLocalDate(event.date) &&
    typeof event.categoryId === "string" &&
    (event.allDay === true || (typeof event.start === "string" && /^\d{2}:\d{2}$/.test(event.start) && Number.isInteger(event.duration) && event.duration > 0 && event.duration <= 1440)),
  ).map((event) => ({
    id: event.id,
    title: event.title.trim().slice(0, 80),
    date: event.date,
    categoryId: event.categoryId,
    allDay: event.allDay === true,
    start: event.allDay ? "" : event.start,
    duration: event.allDay ? 0 : event.duration,
    notes: typeof event.notes === "string" ? event.notes.slice(0, 500) : "",
    ...(typeof event.sourcePlanDate === "string" ? { sourcePlanDate: event.sourcePlanDate } : {}),
  }));
}

function loadState() {
  try {
    const current = localStorage.getItem(STORAGE_KEY);
    if (current) {
      const saved = JSON.parse(current);
      return {
        vacationAllowance: normalizeAllowance(saved.vacationAllowance, DEFAULTS.vacationAllowance, 60),
        closureAllowance: normalizeAllowance(saved.closureAllowance, DEFAULTS.closureAllowance, 30),
        plan: normalizePlan(saved.plan),
        events: normalizeEvents(saved.events),
        categories: normalizeCategories(saved.categories),
        hiddenCategoryIds: Array.isArray(saved.hiddenCategoryIds) ? saved.hiddenCategoryIds.filter((id) => typeof id === "string") : [],
      };
    }
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!legacy) return structuredClone(DEFAULTS);
    const saved = JSON.parse(legacy);
    return {
      ...structuredClone(DEFAULTS),
      vacationAllowance: normalizeAllowance(saved.vacationAllowance, DEFAULTS.vacationAllowance, 60),
      closureAllowance: normalizeAllowance(saved.closureAllowance, DEFAULTS.closureAllowance, 30),
      plan: normalizePlan(saved.plan),
    };
  } catch (error) {
    console.error("Não foi possível ler o calendário guardado.", error);
    window.addEventListener("DOMContentLoaded", () => showNotice("Não foi possível ler os dados guardados. Foi carregado um calendário novo."), { once: true });
    return structuredClone(DEFAULTS);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    document.querySelector(".sync-status").classList.remove("save-error");
    return true;
  } catch (error) {
    console.error("Não foi possível guardar o calendário.", error);
    document.querySelector(".sync-status").classList.add("save-error");
    showNotice("Não foi possível guardar as alterações neste dispositivo.");
    return false;
  }
}

function showNotice(message) {
  notice.textContent = message;
}

function categoryById(id) {
  return state.categories.find((category) => category.id === id) || DEFAULT_CATEGORIES[0];
}

function isCategoryVisible(id) {
  return !state.hiddenCategoryIds.includes(id);
}

function isHolidayVisible() {
  return isCategoryVisible("holiday");
}

function allEventsForDate(date) {
  const holidays = holidayDates(Number(date.slice(0, 4)));
  const events = state.events.filter((event) => event.date === date && isCategoryVisible(event.categoryId));
  if (holidays[date] && isHolidayVisible()) {
    events.push({ id: `holiday-${date}`, title: holidays[date], date, categoryId: "holiday", allDay: true, start: "", duration: 0, isHoliday: true });
  }
  return events.sort((first, second) => {
    if (first.allDay !== second.allDay) return first.allDay ? -1 : 1;
    return first.start.localeCompare(second.start);
  });
}

function syncApprovedVacations() {
  const approved = Object.entries(state.plan)
    .filter(([, entry]) => entry.type === "vacation" && entry.approved)
    .map(([date]) => date);
  state.events = state.events.filter((event) => !event.sourcePlanDate || approved.includes(event.sourcePlanDate));
  for (const date of approved) {
    const linked = state.events.find((event) => event.sourcePlanDate === date);
    if (linked) {
      linked.date = date;
      linked.categoryId = "vacation";
      linked.title = "Férias";
      linked.allDay = true;
      linked.start = "";
      linked.duration = 0;
    } else {
      state.events.push({
        id: `approved-vacation-${date}`,
        title: "Férias",
        date,
        categoryId: "vacation",
        allDay: true,
        start: "",
        duration: 0,
        notes: "",
        sourcePlanDate: date,
      });
    }
  }
}

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".tab").forEach((button) => {
    const selected = button.dataset.tab === tab;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-selected", String(selected));
  });
  document.querySelector("#calendar-view").hidden = tab !== "calendar";
  document.querySelector("#vacations-view").hidden = tab !== "vacations";
  document.querySelector("#calendar-view").classList.toggle("is-active", tab === "calendar");
  document.querySelector("#vacations-view").classList.toggle("is-active", tab === "vacations");
}

function renderMonth() {
  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  document.querySelector("#current-month").textContent = MONTHS.format(visibleMonth);
  calendarEl.replaceChildren();

  const firstDay = new Date(year, month, 1, 12);
  const leadingDays = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cellCount = Math.ceil((leadingDays + daysInMonth) / 7) * 7;
  for (let index = 0; index < cellCount; index += 1) {
    const day = index - leadingDays + 1;
    if (day < 1 || day > daysInMonth) {
      const empty = document.createElement("div");
      empty.className = "month-cell is-outside";
      calendarEl.append(empty);
      continue;
    }
    const date = localDateKey(new Date(year, month, day, 12));
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "month-cell";
    cell.dataset.date = date;
    cell.setAttribute("aria-label", LONG_DATE.format(parseLocalDate(date)));
    if (date === todayKey()) cell.classList.add("is-today");
    if (date === selectedDate) cell.classList.add("is-selected");
    if ([0, 6].includes(parseLocalDate(date).getDay())) cell.classList.add("is-weekend");

    const number = document.createElement("span");
    number.className = "cell-day-number";
    number.textContent = String(day);
    cell.append(number);
    const holidays = holidayDates(year);
    const holiday = isHolidayVisible() ? holidays[date] : null;
    const dayEvents = state.events
      .filter((event) => event.date === date && isCategoryVisible(event.categoryId))
      .sort((first, second) => Number(second.allDay) - Number(first.allDay) || first.start.localeCompare(second.start));
    const visibleEventLimit = holiday ? 2 : 3;
    if (holiday) appendEventChip(cell, { title: holiday, categoryId: "holiday", isHoliday: true });
    for (const event of dayEvents.slice(0, visibleEventLimit)) appendEventChip(cell, event);
    const hiddenCount = Math.max(0, dayEvents.length - visibleEventLimit);
    if (hiddenCount > 0) {
      const more = document.createElement("span");
      more.className = "more-events";
      more.textContent = `+${hiddenCount} mais`;
      cell.append(more);
    }
    calendarEl.append(cell);
  }
}

function appendEventChip(container, event) {
  const category = categoryById(event.categoryId);
  const chip = document.createElement("span");
  chip.className = "event-chip";
  chip.style.setProperty("--category-color", category.color);
  chip.textContent = event.allDay || event.isHoliday ? event.title : `${event.start} ${event.title}`;
  if (event.isHoliday) chip.classList.add("holiday-chip");
  if (!event.isHoliday && !event.sourcePlanDate) chip.dataset.editEvent = event.id;
  container.append(chip);
}

function formatTimeEnd(start, duration) {
  const [hours, minutes] = start.split(":").map(Number);
  const total = hours * 60 + minutes + duration;
  const end = total % (24 * 60);
  const formatted = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
  return total >= 24 * 60 ? `${formatted} (+1 dia)` : formatted;
}

function renderSelectedDay() {
  const date = parseLocalDate(selectedDate);
  document.querySelector("#selected-date-title").textContent = date
    ? LONG_DATE.format(date).replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase("pt-PT"))
    : "—";
  const list = document.querySelector("#selected-day-events");
  list.replaceChildren();
  const events = allEventsForDate(selectedDate);
  if (!events.length) {
    const empty = document.createElement("p");
    empty.className = "empty-day";
    empty.textContent = "Dia livre. Que bom.";
    list.append(empty);
    return;
  }
  for (const event of events) {
    const category = categoryById(event.categoryId);
    const row = document.createElement(event.isHoliday || event.sourcePlanDate ? "div" : "button");
    row.className = "agenda-event";
    row.style.setProperty("--category-color", category.color);
    if (!event.isHoliday && !event.sourcePlanDate) {
      row.type = "button";
      row.dataset.editEvent = event.id;
      row.setAttribute("aria-label", `Editar ${event.title}`);
    }
    const time = document.createElement("span");
    time.className = "agenda-time";
    time.textContent = event.allDay ? "Dia inteiro" : `${event.start}–${formatTimeEnd(event.start, event.duration)}`;
    const description = document.createElement("span");
    description.className = "agenda-description";
    const title = document.createElement("strong");
    title.textContent = event.title;
    const categoryName = document.createElement("small");
    categoryName.textContent = event.isHoliday ? "Feriado nacional" : category.name;
    description.append(title, categoryName);
    row.append(time, description);
    list.append(row);
  }
}

function renderCategoryList() {
  const list = document.querySelector("#calendar-categories");
  list.replaceChildren();
  for (const category of state.categories) {
    const label = document.createElement("label");
    label.className = `calendar-category${isCategoryVisible(category.id) ? "" : " is-hidden"}`;
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = isCategoryVisible(category.id);
    checkbox.dataset.toggleCategory = category.id;
    checkbox.setAttribute("aria-label", `Mostrar ${category.name}`);
    const dot = document.createElement("i");
    dot.className = "category-dot";
    dot.style.setProperty("--category-color", category.color);
    const name = document.createElement("span");
    name.textContent = category.name;
    label.append(checkbox, dot, name);
    list.append(label);
  }
}

function renderVacationCalendar() {
  const container = document.querySelector("#vacation-calendar");
  container.replaceChildren();
  for (let month = 0; month < 12; month += 1) {
    const section = document.createElement("section");
    section.className = "vacation-month";
    const heading = document.createElement("h3");
    heading.className = "month-title";
    heading.textContent = new Intl.DateTimeFormat("pt-PT", { month: "long" }).format(new Date(YEAR, month, 1, 12));
    section.append(heading);
    const grid = document.createElement("div");
    grid.className = "vacation-month-days";
    for (const weekday of ["2ª", "3ª", "4ª", "5ª", "6ª", "S", "D"]) {
      const label = document.createElement("span");
      label.className = "weekday";
      label.textContent = weekday;
      grid.append(label);
    }
    const leadingDays = (new Date(YEAR, month, 1, 12).getDay() + 6) % 7;
    for (let blank = 0; blank < leadingDays; blank += 1) {
      const spacer = document.createElement("span");
      spacer.className = "vacation-day-spacer";
      grid.append(spacer);
    }
    const daysInMonth = new Date(YEAR, month + 1, 0).getDate();
    const holidays = holidayDates(YEAR);
    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = `${YEAR}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const weekday = new Date(YEAR, month, day, 12).getDay();
      const entry = state.plan[date];
      const button = document.createElement("button");
      button.className = "vacation-day";
      button.type = "button";
      button.textContent = String(day);
      button.dataset.date = date;
      if (weekday === 0 || weekday === 6) {
        button.disabled = true;
        button.classList.add("weekend");
      }
      if (holidays[date]) {
        button.disabled = true;
        button.classList.add("holiday");
        button.title = holidays[date];
        button.setAttribute("aria-label", `${day} de ${heading.textContent}, feriado: ${holidays[date]}`);
      }
      if (entry) {
        button.classList.remove("weekend");
        button.classList.add(entry.type);
        if (entry.approved) button.classList.add("approved");
        button.title = `${day} ${heading.textContent} — ${entry.type === "vacation" ? "Férias" : "Office closure"}${entry.approved ? " (aprovada)" : ""}`;
        button.setAttribute("aria-label", button.title);
      } else {
        button.setAttribute("aria-label", `${day} de ${heading.textContent}`);
      }
      grid.append(button);
    }
    section.append(grid);
    container.append(section);
  }
}

function renderPlannedDays() {
  const list = document.querySelector("#planned-days");
  const entries = Object.entries(state.plan).sort(([first], [second]) => first.localeCompare(second));
  list.replaceChildren();
  document.querySelector("#planned-count").textContent = String(entries.length);
  if (!entries.length) {
    const empty = document.createElement("li");
    empty.className = "empty-plan";
    empty.textContent = "As tuas escolhas aparecem aqui.";
    list.append(empty);
    return;
  }
  for (const [date, entry] of entries) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.className = "planned-label";
    const dot = document.createElement("i");
    dot.className = `legend-dot ${entry.type === "vacation" ? "vacation-dot" : "closure-dot"}`;
    dot.setAttribute("aria-hidden", "true");
    const description = document.createElement("span");
    description.textContent = `${SHORT_DATE.format(parseLocalDate(date))} · ${entry.type === "vacation" ? "Férias" : "Closure"}`;
    label.append(dot, description);
    item.append(label);
    if (entry.type === "vacation") {
      const approval = document.createElement("button");
      approval.className = `approval-button${entry.approved ? " is-approved" : ""}`;
      approval.type = "button";
      approval.dataset.approveDate = date;
      approval.setAttribute("aria-pressed", String(entry.approved));
      approval.textContent = entry.approved ? "Aprovada ✓" : "Aprovar";
      item.append(approval);
    }
    const remove = document.createElement("button");
    remove.className = "remove-day";
    remove.type = "button";
    remove.dataset.removeDate = date;
    remove.setAttribute("aria-label", `Retirar ${SHORT_DATE.format(parseLocalDate(date))} do planeamento`);
    remove.textContent = "×";
    item.append(remove);
    list.append(item);
  }
}

function renderHolidayList() {
  const list = document.querySelector("#holiday-list");
  list.replaceChildren();
  for (const [date, name] of Object.entries(holidayDates(YEAR)).sort(([first], [second]) => first.localeCompare(second))) {
    const item = document.createElement("li");
    const dateText = document.createElement("span");
    dateText.className = "holiday-list-date";
    dateText.textContent = SHORT_DATE.format(parseLocalDate(date));
    const nameText = document.createElement("span");
    nameText.textContent = name;
    item.append(dateText, nameText);
    list.append(item);
  }
}

function renderVacationSummary() {
  const vacationUsed = Object.values(state.plan).filter((entry) => entry.type === "vacation").length;
  const closureUsed = Object.values(state.plan).filter((entry) => entry.type === "closure").length;
  const vacationRemaining = state.vacationAllowance - vacationUsed;
  const closureRemaining = state.closureAllowance - closureUsed;
  document.querySelector("#vacation-used").textContent = String(vacationUsed);
  document.querySelector("#vacation-limit").textContent = String(state.vacationAllowance);
  document.querySelector("#vacation-remaining").textContent = String(vacationRemaining);
  document.querySelector("#closure-used").textContent = String(closureUsed);
  document.querySelector("#closure-limit").textContent = String(state.closureAllowance);
  document.querySelector("#closure-remaining").textContent = String(closureRemaining);
  document.querySelector("#holiday-count").textContent = String(Object.keys(holidayDates(YEAR)).length);
  document.querySelector("#vacation-progress").style.width = `${state.vacationAllowance ? Math.min(100, vacationUsed / state.vacationAllowance * 100) : 0}%`;
  document.querySelector("#closure-progress").style.width = `${state.closureAllowance ? Math.min(100, closureUsed / state.closureAllowance * 100) : 0}%`;
  document.querySelector(".vacation-summary").classList.toggle("over-budget", vacationRemaining < 0);
  document.querySelector(".closure-summary").classList.toggle("over-budget", closureRemaining < 0);
}

function render() {
  renderMonth();
  renderSelectedDay();
  renderCategoryList();
  renderVacationCalendar();
  renderPlannedDays();
  renderHolidayList();
  renderVacationSummary();
}

function openEventDialog(date = selectedDate, event = null) {
  const form = document.querySelector("#event-form");
  form.reset();
  document.querySelector("#event-id").value = event?.id || "";
  document.querySelector("#event-title").value = event?.title || "";
  document.querySelector("#event-date").value = event?.date || date;
  document.querySelector("#event-category").replaceChildren();
  for (const category of state.categories) {
    if (category.id === "holiday" || category.id === "vacation" && event?.sourcePlanDate) continue;
    const option = document.createElement("option");
    option.value = category.id;
    option.textContent = category.name;
    document.querySelector("#event-category").append(option);
  }
  document.querySelector("#event-category").value = event?.categoryId || state.categories.find((category) => !["holiday", "vacation"].includes(category.id))?.id || "personal";
  document.querySelector("#event-all-day").checked = event?.allDay || false;
  document.querySelector("#event-start").value = event?.start || "09:00";
  const durationSelect = document.querySelector("#event-duration");
  const duration = event?.duration || 60;
  const knownDuration = [...durationSelect.options].some((option) => option.value === String(duration));
  durationSelect.value = knownDuration ? String(duration) : "custom";
  document.querySelector("#event-custom-duration").value = knownDuration ? "" : String(duration);
  document.querySelector("#event-notes").value = event?.notes || "";
  document.querySelector("#event-dialog-title").textContent = event ? "Editar evento" : "Novo evento";
  document.querySelector("#delete-event").hidden = !event;
  document.querySelector("#event-form-error").textContent = "";
  updateTimeFields();
  eventDialog.showModal();
  document.querySelector("#event-title").focus();
}

function updateTimeFields() {
  const allDay = document.querySelector("#event-all-day").checked;
  document.querySelector("#time-fields").hidden = allDay;
  document.querySelector("#event-start").required = !allDay;
  document.querySelector("#custom-duration-field").hidden = document.querySelector("#event-duration").value !== "custom" || allDay;
  document.querySelector("#event-custom-duration").required = document.querySelector("#event-duration").value === "custom" && !allDay;
}

function editEvent(id) {
  const event = state.events.find((item) => item.id === id);
  if (event) openEventDialog(event.date, event);
}

function eventById(id) {
  return state.events.find((event) => event.id === id);
}

function renderCategoryEditor() {
  const list = document.querySelector("#category-editor-list");
  list.replaceChildren();
  for (const category of state.categories) {
    const row = document.createElement("div");
    row.className = "category-editor-row";
    row.dataset.categoryId = category.id;
    row.draggable = !category.locked;
    const drag = document.createElement("span");
    drag.className = "drag-handle";
    drag.textContent = category.locked ? "·" : "⠿";
    drag.title = category.locked ? "Calendário do sistema" : "Arrasta para reordenar";
    const color = document.createElement("input");
    color.type = "color";
    color.value = category.color;
    color.dataset.categoryColor = category.id;
    color.setAttribute("aria-label", `Cor de ${category.name}`);
    const name = document.createElement("input");
    name.type = "text";
    name.value = category.name;
    name.maxLength = 30;
    name.dataset.categoryName = category.id;
    name.setAttribute("aria-label", `Nome de ${category.name}`);
    const remove = document.createElement("button");
    remove.className = "remove-category";
    remove.type = "button";
    remove.dataset.deleteCategory = category.id;
    remove.disabled = category.locked;
    remove.setAttribute("aria-label", `Apagar categoria ${category.name}`);
    remove.textContent = "×";
    row.append(drag, color, name, remove);
    list.append(row);
  }
}

function persistAndRender() {
  saveState();
  render();
}

document.querySelectorAll(".tab").forEach((button) => button.addEventListener("click", () => switchTab(button.dataset.tab)));
document.querySelector("#previous-month").addEventListener("click", () => {
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1, 12);
  renderMonth();
});
document.querySelector("#next-month").addEventListener("click", () => {
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1, 12);
  renderMonth();
});
document.querySelector("#today-button").addEventListener("click", () => {
  selectedDate = todayKey();
  visibleMonth = monthStart(selectedDate);
  render();
});
document.querySelector("#add-event").addEventListener("click", () => openEventDialog());
document.querySelector("#add-selected-event").addEventListener("click", () => openEventDialog());

calendarEl.addEventListener("click", (event) => {
  const chip = event.target.closest("[data-edit-event]");
  if (chip) {
    event.stopPropagation();
    editEvent(chip.dataset.editEvent);
    return;
  }
  const cell = event.target.closest("[data-date]");
  if (!cell) return;
  selectedDate = cell.dataset.date;
  renderMonth();
  renderSelectedDay();
});

document.querySelector("#selected-day-events").addEventListener("click", (event) => {
  const target = event.target.closest("[data-edit-event]");
  if (target) editEvent(target.dataset.editEvent);
});

document.querySelector("#calendar-categories").addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-toggle-category]");
  if (!checkbox) return;
  const id = checkbox.dataset.toggleCategory;
  state.hiddenCategoryIds = checkbox.checked
    ? state.hiddenCategoryIds.filter((hiddenId) => hiddenId !== id)
    : [...new Set([...state.hiddenCategoryIds, id])];
  persistAndRender();
});

document.querySelector("#event-all-day").addEventListener("change", updateTimeFields);
document.querySelector("#event-duration").addEventListener("change", updateTimeFields);
document.querySelector("#event-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const id = document.querySelector("#event-id").value;
  const title = document.querySelector("#event-title").value.trim();
  const date = document.querySelector("#event-date").value;
  const categoryId = document.querySelector("#event-category").value;
  const allDay = document.querySelector("#event-all-day").checked;
  const durationValue = document.querySelector("#event-duration").value;
  const duration = durationValue === "custom"
    ? Number(document.querySelector("#event-custom-duration").value)
    : Number(durationValue);
  const start = document.querySelector("#event-start").value;
  const error = document.querySelector("#event-form-error");
  if (!title || !parseLocalDate(date) || !state.categories.some((category) => category.id === categoryId)) {
    error.textContent = "Preenche um título, uma data válida e uma categoria.";
    return;
  }
  if (!allDay && (!/^\d{2}:\d{2}$/.test(start) || !Number.isInteger(duration) || duration < 1 || duration > 1440)) {
    error.textContent = "Indica uma hora de início e uma duração válida (1 a 1440 minutos).";
    return;
  }
  const nextEvent = {
    id: id || crypto.randomUUID(),
    title,
    date,
    categoryId,
    allDay,
    start: allDay ? "" : start,
    duration: allDay ? 0 : duration,
    notes: document.querySelector("#event-notes").value.trim(),
  };
  if (id) {
    const previous = eventById(id);
    if (previous?.sourcePlanDate) nextEvent.sourcePlanDate = previous.sourcePlanDate;
    state.events = state.events.map((item) => item.id === id ? nextEvent : item);
  } else {
    state.events.push(nextEvent);
  }
  selectedDate = date;
  visibleMonth = monthStart(date);
  eventDialog.close();
  persistAndRender();
});

document.querySelector("#delete-event").addEventListener("click", () => {
  const id = document.querySelector("#event-id").value;
  state.events = state.events.filter((event) => event.id !== id);
  eventDialog.close();
  persistAndRender();
});

document.querySelectorAll("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
document.querySelector("#manage-calendars").addEventListener("click", () => {
  renderCategoryEditor();
  document.querySelector("#category-form-error").textContent = "";
  categoryDialog.showModal();
});

document.querySelector("#category-editor-list").addEventListener("input", (event) => {
  const nameInput = event.target.closest("[data-category-name]");
  const colorInput = event.target.closest("[data-category-color]");
  if (!nameInput && !colorInput) return;
  const input = nameInput || colorInput;
  const category = categoryById(input.dataset.categoryName || input.dataset.categoryColor);
  if (nameInput) {
    const newName = nameInput.value.trim();
    if (newName) category.name = newName;
  } else {
    category.color = colorInput.value;
  }
  saveState();
  renderCategoryList();
  renderMonth();
  renderSelectedDay();
});

document.querySelector("#category-editor-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-delete-category]");
  if (!button || button.disabled) return;
  const id = button.dataset.deleteCategory;
  if (state.events.some((item) => item.categoryId === id)) {
    document.querySelector("#category-form-error").textContent = "Esta categoria tem eventos. Move ou apaga esses eventos antes de remover a categoria.";
    return;
  }
  state.categories = state.categories.filter((category) => category.id !== id);
  state.hiddenCategoryIds = state.hiddenCategoryIds.filter((hiddenId) => hiddenId !== id);
  renderCategoryEditor();
  persistAndRender();
});

document.querySelector("#category-editor-list").addEventListener("dragstart", (event) => {
  const row = event.target.closest(".category-editor-row");
  if (!row || !row.draggable) return;
  draggedCategory = row.dataset.categoryId;
  event.dataTransfer.effectAllowed = "move";
});
document.querySelector("#category-editor-list").addEventListener("dragover", (event) => {
  if (event.target.closest(".category-editor-row")) event.preventDefault();
});
document.querySelector("#category-editor-list").addEventListener("drop", (event) => {
  const target = event.target.closest(".category-editor-row");
  if (!target || !draggedCategory || target.dataset.categoryId === draggedCategory) return;
  event.preventDefault();
  const from = state.categories.findIndex((category) => category.id === draggedCategory);
  const to = state.categories.findIndex((category) => category.id === target.dataset.categoryId);
  const [moved] = state.categories.splice(from, 1);
  state.categories.splice(to, 0, moved);
  draggedCategory = null;
  renderCategoryEditor();
  persistAndRender();
});
document.querySelector("#category-editor-list").addEventListener("dragend", () => { draggedCategory = null; });

document.querySelector("#add-category").addEventListener("click", () => {
  const nameInput = document.querySelector("#new-category-name");
  const name = nameInput.value.trim();
  const error = document.querySelector("#category-form-error");
  if (!name) {
    error.textContent = "Escreve o nome da categoria.";
    nameInput.focus();
    return;
  }
  if (state.categories.some((category) => category.name.toLocaleLowerCase("pt-PT") === name.toLocaleLowerCase("pt-PT"))) {
    error.textContent = "Já existe uma categoria com esse nome.";
    return;
  }
  state.categories.push({ id: `custom-${crypto.randomUUID()}`, name, color: document.querySelector("#new-category-color").value, locked: false });
  nameInput.value = "";
  error.textContent = "";
  renderCategoryEditor();
  persistAndRender();
});
document.querySelector("#category-form").addEventListener("submit", (event) => {
  event.preventDefault();
  categoryDialog.close();
});

for (const [type, input] of Object.entries(allowanceInputs)) {
  input.value = String(type === "vacation" ? state.vacationAllowance : state.closureAllowance);
  input.addEventListener("change", () => {
    const max = type === "vacation" ? 60 : 30;
    const property = type === "vacation" ? "vacationAllowance" : "closureAllowance";
    state[property] = normalizeAllowance(input.value, 0, max);
    input.value = String(state[property]);
    showNotice("");
    persistAndRender();
  });
}

document.querySelectorAll(".mode-button").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".mode-button").forEach((item) => {
      const active = item === button;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-pressed", String(active));
    });
    document.querySelector("#mode-hint").textContent = button.dataset.mode === "vacation"
      ? "Escolhe um dia útil no calendário para marcar férias."
      : "Escolhe um dia útil no calendário para marcar office closure.";
  });
});

document.querySelector("#vacation-calendar").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-date]");
  if (!button || button.disabled) return;
  const date = button.dataset.date;
  const currentMode = document.querySelector(".mode-button.is-active").dataset.mode;
  const existing = state.plan[date];
  if (existing?.type === currentMode) {
    delete state.plan[date];
  } else {
    const allowance = currentMode === "vacation" ? state.vacationAllowance : state.closureAllowance;
    const used = Object.values(state.plan).filter((entry) => entry.type === currentMode).length;
    if (used >= allowance) {
      showNotice(`Já calendarizaste os ${allowance} dias disponíveis de ${currentMode === "vacation" ? "férias" : "office closure"}. Ajusta o saldo ou retira um dia.`);
      return;
    }
    state.plan[date] = { type: currentMode, approved: false };
  }
  syncApprovedVacations();
  showNotice("");
  persistAndRender();
});

document.querySelector("#planned-days").addEventListener("click", (event) => {
  const approvalButton = event.target.closest("[data-approve-date]");
  if (approvalButton) {
    const entry = state.plan[approvalButton.dataset.approveDate];
    if (!entry || entry.type !== "vacation") return;
    entry.approved = !entry.approved;
    syncApprovedVacations();
    persistAndRender();
    return;
  }
  const removeButton = event.target.closest("[data-remove-date]");
  if (!removeButton) return;
  delete state.plan[removeButton.dataset.removeDate];
  syncApprovedVacations();
  showNotice("");
  persistAndRender();
});

document.querySelector("#reset-plan").addEventListener("click", () => {
  if (!window.confirm("Queres limpar todas as datas planeadas e repor os saldos predefinidos (22 dias de férias e 5 de office closure)?")) return;
  state.plan = {};
  state.vacationAllowance = DEFAULTS.vacationAllowance;
  state.closureAllowance = DEFAULTS.closureAllowance;
  allowanceInputs.vacation.value = String(DEFAULTS.vacationAllowance);
  allowanceInputs.closure.value = String(DEFAULTS.closureAllowance);
  syncApprovedVacations();
  showNotice("");
  persistAndRender();
});

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  document.querySelector("#install-app").hidden = false;
});
document.querySelector("#install-app").addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  await deferredInstallPrompt.prompt();
  deferredInstallPrompt = null;
  document.querySelector("#install-app").hidden = true;
});
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch((error) => {
      console.error("Não foi possível registar o service worker.", error);
    });
  });
}

syncApprovedVacations();
saveState();
switchTab(activeTab);
render();
