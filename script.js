/* ============================================================
   daydream. ♡  —  Supabase edition
   Auth: email + password. Data: Postgres (RLS) + private Storage.
   ============================================================ */

const cfg = window.DAYDREAM_CONFIG || {};
const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT");
const sb = configured ? supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

// ---------- state ----------
let currentUser = null;
let studySessions = [];
let plannerTasks = [];
let deadlines = [];
let habits = [];
let memories = [];

const SUBJECTS = [
    "Computation Structures", "OOPS", "Chemistry", "Probability and Statistics",
    "Macroeconomics", "Fashion Psychology", "Spanish", "MATLAB"
];

// ---------- helpers ----------
const $ = id => document.getElementById(id);
const isoDate = d => d.toLocaleDateString("en-CA"); // YYYY-MM-DD in local time
const todayISO = () => isoDate(new Date());

let toastTimer;
function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

function fail(error, what) {
    console.error(what, error);
    toast("Something went wrong: " + (error?.message || what));
}

function fillSubjectSelects() {
    document.querySelectorAll(".subject-select").forEach(select => {
        select.innerHTML = "";
        const first = document.createElement("option");
        first.value = "";
        first.textContent = "Choose a subject";
        select.appendChild(first);
        SUBJECTS.forEach(name => {
            const option = document.createElement("option");
            option.value = name;
            option.textContent = name;
            select.appendChild(option);
        });
    });
}

// ============================================================
// AUTH ♡
// ============================================================
let authMode = "signin";

function setAuthMode(mode) {
    authMode = mode;
    $("tab-signin").classList.toggle("active", mode === "signin");
    $("tab-signup").classList.toggle("active", mode === "signup");
    $("auth-submit").textContent = mode === "signin" ? "Sign in ♡" : "Create my account ♡";
    $("auth-forgot").style.display = mode === "signin" ? "inline" : "none";
    $("auth-password").autocomplete = mode === "signin" ? "current-password" : "new-password";
    setAuthMessage("");
}

function setAuthMessage(text) {
    $("auth-message").textContent = text;
}

async function submitAuth() {
    if (!sb) return setAuthMessage("Add your Supabase URL and anon key in config.js first ♡");

    const email = $("auth-email").value.trim();
    const password = $("auth-password").value;

    if (!email || password.length < 6) {
        return setAuthMessage("Enter your email and a password of at least 6 characters ♡");
    }

    const button = $("auth-submit");
    button.disabled = true;
    setAuthMessage("");

    try {
        if (authMode === "signup") {
            const { data, error } = await sb.auth.signUp({
                email,
                password,
                options: { emailRedirectTo: window.location.origin + window.location.pathname }
            });
            if (error) throw error;
            if (!data.session) {
                setAuthMessage("Check your email to confirm your account, then sign in ♡");
                setAuthMode("signin");
                setAuthMessage("Check your email to confirm your account, then sign in ♡");
            }
            // if email confirmation is off, onAuthStateChange signs them in
        } else {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) throw error;
        }
    } catch (error) {
        setAuthMessage(error.message);
    } finally {
        button.disabled = false;
    }
}

async function forgotPassword() {
    if (!sb) return;
    const email = $("auth-email").value.trim();
    if (!email) return setAuthMessage("Type your email above first ♡");

    const { error } = await sb.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname
    });
    setAuthMessage(error ? error.message : "Password reset link sent. Check your email ♡");
}

async function signOut() {
    await sb.auth.signOut();
}

function resetLocalState() {
    studySessions = [];
    plannerTasks = [];
    deadlines = [];
    habits = [];
    memories = [];
    pauseTimer();
    timerSeconds = 0;
    updateTimerDisplay();
}

async function onSignedIn(user) {
    // ignore repeat events (token refresh etc.) for the same user
    if (currentUser && currentUser.id === user.id) return;
    currentUser = user;

    $("auth-screen").style.display = "none";
    $("app").style.display = "flex";
    $("user-email").textContent = user.email;

    await loadAllData();
}

function onSignedOut() {
    currentUser = null;
    resetLocalState();
    $("app").style.display = "none";
    $("auth-screen").style.display = "flex";
    $("auth-password").value = "";
    renderAll();
}

// ============================================================
// DATA LOADING ♡
// ============================================================
async function loadAllData() {
    const [sessions, tasks, dls, hbs, mems] = await Promise.all([
        sb.from("study_sessions").select("*").order("session_date", { ascending: false }).order("created_at", { ascending: false }),
        sb.from("tasks").select("*").order("created_at"),
        sb.from("deadlines").select("*").order("due_date"),
        sb.from("habits").select("*").order("created_at"),
        sb.from("memories").select("*").order("memory_date", { ascending: false }).order("created_at", { ascending: false })
    ]);

    const firstError = [sessions, tasks, dls, hbs, mems].find(r => r.error);
    if (firstError) {
        fail(firstError.error, "Could not load your data. Did you run supabase/schema.sql?");
    }

    studySessions = (sessions.data || []).map(s => ({ ...s, hours: Number(s.hours) }));
    plannerTasks = tasks.data || [];
    deadlines = dls.data || [];
    habits = hbs.data || [];
    memories = mems.data || [];

    renderAll();
}

function renderAll() {
    renderStudyHistory();
    updateStudyProgress();
    updateSubjectAnalytics();
    renderPlanner();
    renderCalendar();
    renderDeadlines();
    renderHabits();
    renderReminders();
    displayPhotos();
}

// ============================================================
// NAVIGATION ♡
// ============================================================
function showPage(pageId, button) {
    document.querySelectorAll(".page").forEach(page => page.classList.remove("active"));
    const selectedPage = $(pageId);
    if (selectedPage) selectedPage.classList.add("active");

    document.querySelectorAll(".nav-link").forEach(link => link.classList.remove("active"));
    if (button) button.classList.add("active");
}

// ============================================================
// STUDY SESSIONS ♡
// ============================================================
async function saveStudySession(subject, hours, note) {
    if (!subject || !hours || hours <= 0) return false;

    const { data, error } = await sb.from("study_sessions")
        .insert({ subject, hours, note: note || "", session_date: todayISO() })
        .select()
        .single();

    if (error) { fail(error, "Could not save session"); return false; }

    studySessions.unshift({ ...data, hours: Number(data.hours) });
    renderStudyHistory();
    updateStudyProgress();
    updateSubjectAnalytics();
    return true;
}

async function addStudyHours() {
    const input = $("study-input");
    const hours = Number(input.value);

    if (!Number.isFinite(hours) || hours <= 0 || hours > 20) {
        toast("Please enter a valid number of hours ♡");
        return;
    }

    if (await saveStudySession("General", hours, "Quick add")) {
        input.value = "";
        toast("Hours added ♡");
    }
}

async function addManualSession() {
    const subject = $("manual-subject").value;
    const hours = Number($("manual-hours").value);
    const note = $("study-note").value.trim();

    if (!subject || !hours || hours <= 0) {
        toast("Please choose a subject and valid study hours ♡");
        return;
    }

    if (await saveStudySession(subject, hours, note)) {
        $("manual-hours").value = "";
        $("study-note").value = "";
        toast("Your study session has been saved ♡");
    }
}

async function deleteStudySession(id) {
    if (!confirm("Remove this study session?")) return;
    const { error } = await sb.from("study_sessions").delete().eq("id", id);
    if (error) return fail(error, "Could not delete session");

    studySessions = studySessions.filter(s => s.id !== id);
    renderStudyHistory();
    updateStudyProgress();
    updateSubjectAnalytics();
}

function renderStudyHistory() {
    const history = $("study-history-list");
    history.innerHTML = "";

    if (studySessions.length === 0) {
        history.textContent = "Your study journey starts here ♡";
        return;
    }

    studySessions.slice(0, 30).forEach(session => {
        const item = document.createElement("div");
        item.className = "study-session-item";

        const subject = document.createElement("h4");
        subject.textContent = session.subject;

        const duration = document.createElement("p");
        duration.textContent = session.hours.toFixed(2) + " hours";

        const date = document.createElement("small");
        date.textContent = new Date(session.session_date + "T12:00:00").toLocaleDateString();

        const note = document.createElement("p");
        note.textContent = session.note || "";

        const remove = document.createElement("button");
        remove.textContent = "×";
        remove.title = "Remove session";
        remove.onclick = () => deleteStudySession(session.id);

        item.append(subject, duration, date, note, remove);
        history.appendChild(item);
    });
}

function mondayOf(date) {
    const monday = new Date(date);
    const day = monday.getDay();
    monday.setDate(monday.getDate() - (day === 0 ? 6 : day - 1));
    monday.setHours(0, 0, 0, 0);
    return monday;
}

function updateStudyProgress() {
    const mondayISO = isoDate(mondayOf(new Date()));
    const today = todayISO();

    const weeklyHours = studySessions
        .filter(s => s.session_date >= mondayISO && s.session_date <= today)
        .reduce((total, s) => total + s.hours, 0);

    $("study-total").textContent = weeklyHours.toFixed(1) + " / 20 hours";
    $("study-progress").style.width = Math.min((weeklyHours / 20) * 100, 100) + "%";
}

function updateSubjectAnalytics() {
    const breakdown = {};
    studySessions.forEach(s => {
        breakdown[s.subject] = (breakdown[s.subject] || 0) + s.hours;
    });

    const subjects = Object.entries(breakdown).sort((a, b) => b[1] - a[1]);

    $("subject-count").textContent = subjects.length;
    $("top-subject").textContent = subjects.length ? subjects[0][0] : "—";

    const container = $("subject-breakdown");
    container.innerHTML = "";

    subjects.forEach(([subject, hours]) => {
        const item = document.createElement("div");
        item.className = "subject-item";

        const heading = document.createElement("div");
        heading.className = "subject-heading";

        const name = document.createElement("span");
        name.textContent = subject;

        const duration = document.createElement("span");
        duration.textContent = hours.toFixed(1) + " hrs";

        heading.append(name, duration);

        const bar = document.createElement("div");
        bar.className = "subject-bar";

        const fill = document.createElement("div");
        fill.className = "subject-fill";
        fill.style.width = (hours / subjects[0][1]) * 100 + "%";

        bar.appendChild(fill);
        item.append(heading, bar);
        container.appendChild(item);
    });
}

// ---------- study timer ----------
let timerInterval = null;
let timerSeconds = 0;
let timerRunning = false;

function showStudyMode(mode) {
    $("timer-section").style.display = mode === "timer" ? "block" : "none";
    $("manual-section").style.display = mode === "manual" ? "block" : "none";
}

function updateTimerDisplay() {
    const hours = Math.floor(timerSeconds / 3600);
    const minutes = Math.floor((timerSeconds % 3600) / 60);
    const seconds = timerSeconds % 60;

    $("timer-display").textContent = [hours, minutes, seconds]
        .map(v => String(v).padStart(2, "0"))
        .join(":");
}

function startTimer() {
    if (timerRunning) return;

    if (!$("timer-subject").value) {
        toast("Choose a subject first ♡");
        return;
    }

    timerRunning = true;
    timerInterval = setInterval(() => {
        timerSeconds++;
        updateTimerDisplay();
    }, 1000);
}

function pauseTimer() {
    clearInterval(timerInterval);
    timerRunning = false;
}

async function finishTimer() {
    pauseTimer();

    if (timerSeconds === 0) {
        toast("Study for a little while first ♡");
        return;
    }

    const subject = $("timer-subject").value;
    const hours = timerSeconds / 3600;

    if (await saveStudySession(subject, hours, "Timer session")) {
        timerSeconds = 0;
        updateTimerDisplay();
        toast("Session saved! Lovely work ♡");
    }
}

// ============================================================
// ACADEMICS (static timetable) ♡
// ============================================================
const weeklySchedule = {
    Monday: [
        { time: "2:55 PM – 3:45 PM", subject: "Computation Structures", type: "Theory" },
        { time: "3:50 PM – 4:40 PM", subject: "Fashion Psychology", type: "" },
        { time: "4:45 PM – 5:35 PM", subject: "Probability and Statistics", type: "" },
        { time: "5:40 PM – 6:30 PM", subject: "Macroeconomics", type: "" }
    ],
    Tuesday: [
        { time: "8:00 AM – 9:40 AM", subject: "Computation Structures", type: "Lab" },
        { time: "9:50 AM – 11:30 AM", subject: "OOPS", type: "Lab" },
        { time: "2:00 PM – 2:50 PM", subject: "Probability and Statistics", type: "" },
        { time: "2:55 PM – 3:45 PM", subject: "Macroeconomics", type: "" },
        { time: "3:50 PM – 4:40 PM", subject: "Chemistry", type: "" },
        { time: "5:40 PM – 7:20 PM", subject: "Spanish", type: "Lab" }
    ],
    Wednesday: [
        { time: "8:00 AM – 9:40 AM", subject: "Chemistry", type: "Lab" },
        { time: "9:50 AM – 11:30 AM", subject: "MATLAB", type: "" },
        { time: "2:00 PM – 2:50 PM", subject: "OOPS", type: "Theory" },
        { time: "3:50 PM – 4:40 PM", subject: "Computation Structures", type: "" },
        { time: "4:45 PM – 5:35 PM", subject: "Fashion Psychology", type: "" }
    ],
    Thursday: [
        { time: "9:50 AM – 11:30 AM", subject: "OOPS", type: "Lab" },
        { time: "2:00 PM – 2:50 PM", subject: "Fashion Psychology", type: "" },
        { time: "2:55 PM – 3:45 PM", subject: "Probability and Statistics", type: "" },
        { time: "3:50 PM – 4:40 PM", subject: "Macroeconomics", type: "" },
        { time: "4:45 PM – 5:35 PM", subject: "Chemistry", type: "" }
    ],
    Friday: [
        { time: "9:50 AM – 10:40 AM", subject: "Spanish", type: "" },
        { time: "2:00 PM – 2:50 PM", subject: "Chemistry", type: "" },
        { time: "2:50 PM – 3:40 PM", subject: "OOPS", type: "Theory" },
        { time: "4:45 PM – 5:35 PM", subject: "Computation Structures", type: "Theory" },
        { time: "5:40 PM – 6:30 PM", subject: "Fashion Psychology", type: "" }
    ],
    Saturday: [],
    Sunday: []
};

function showDay(day) {
    const schedule = $("schedule-list");
    schedule.innerHTML = "";

    const classes = weeklySchedule[day];

    if (classes.length === 0) {
        schedule.textContent = "No classes scheduled. Enjoy your day ♡";
        return;
    }

    classes.forEach(classItem => {
        const item = document.createElement("div");
        item.className = "schedule-item";

        const time = document.createElement("p");
        time.textContent = classItem.time;

        const subject = document.createElement("h3");
        subject.textContent = classItem.subject;

        item.append(time, subject);

        if (classItem.type) {
            const type = document.createElement("small");
            type.textContent = classItem.type;
            item.appendChild(type);
        }

        schedule.appendChild(item);
    });
}

// ============================================================
// PLANNER ♡
// ============================================================
const taskDateInput = $("task-date");
taskDateInput.value = todayISO();

async function addTask() {
    const name = $("task-name").value.trim();
    const date = taskDateInput.value;
    const priority = $("task-priority").value;
    const category = $("task-category").value;

    if (!name || !date) {
        toast("Add a task and choose a date ♡");
        return;
    }

    const { data, error } = await sb.from("tasks")
        .insert({ name, task_date: date, priority, category })
        .select()
        .single();

    if (error) return fail(error, "Could not add task");

    plannerTasks.push(data);
    $("task-name").value = "";
    renderPlanner();
    renderCalendar();
}

async function toggleTask(id) {
    const task = plannerTasks.find(t => t.id === id);
    if (!task) return;

    const completed = !task.completed;
    const { error } = await sb.from("tasks").update({ completed }).eq("id", id);
    if (error) { fail(error, "Could not update task"); renderPlanner(); return; }

    task.completed = completed;
    renderPlanner();
}

async function deleteTask(id) {
    const { error } = await sb.from("tasks").delete().eq("id", id);
    if (error) return fail(error, "Could not delete task");

    plannerTasks = plannerTasks.filter(t => t.id !== id);
    renderPlanner();
    renderCalendar();
}

function renderPlanner() {
    const dailyList = $("task-list");
    const weeklyList = $("weekly-task-list");

    dailyList.innerHTML = "";
    weeklyList.innerHTML = "";

    const selectedDate = taskDateInput.value;
    if (!selectedDate) return;

    const dailyTasks = plannerTasks.filter(t => t.task_date === selectedDate);

    if (dailyTasks.length === 0) {
        dailyList.textContent = "A fresh day, a fresh start ♡";
    }

    dailyTasks.forEach(task => dailyList.appendChild(createTaskCard(task)));

    const monday = mondayOf(new Date(selectedDate + "T12:00:00"));
    const mondayISO = isoDate(monday);
    const sunday = new Date(monday);
    sunday.setDate(sunday.getDate() + 6);
    const sundayISO = isoDate(sunday);

    const weeklyTasks = plannerTasks
        .filter(t => t.task_date >= mondayISO && t.task_date <= sundayISO)
        .sort((a, b) => a.task_date.localeCompare(b.task_date));

    if (weeklyTasks.length === 0) {
        weeklyList.textContent = "Your week is waiting to be planned ♡";
    }

    weeklyTasks.forEach(task => {
        const wrapper = document.createElement("div");
        wrapper.className = "weekly-task";

        const date = document.createElement("small");
        date.textContent = task.task_date;

        wrapper.append(date, createTaskCard(task));
        weeklyList.appendChild(wrapper);
    });
}

function createTaskCard(task) {
    const card = document.createElement("div");
    card.className = "task-card";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = task.completed;
    checkbox.onchange = () => toggleTask(task.id);

    const details = document.createElement("div");
    details.className = "task-details";

    const name = document.createElement("p");
    name.textContent = task.name;
    if (task.completed) name.classList.add("completed-task");

    const info = document.createElement("small");
    info.textContent = task.category + " · " + task.priority + " priority";

    const remove = document.createElement("button");
    remove.textContent = "×";
    remove.onclick = () => deleteTask(task.id);

    details.append(name, info);
    card.append(checkbox, details, remove);
    return card;
}

taskDateInput.addEventListener("change", renderPlanner);

// ============================================================
// CALENDAR ♡
// ============================================================
let calendarDate = new Date();
let selectedCalendarDate = null;

function renderCalendar() {
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();

    $("calendar-month").textContent = calendarDate.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric"
    });

    const grid = $("calendar-grid");
    grid.innerHTML = "";

    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach(day => {
        const heading = document.createElement("div");
        heading.className = "calendar-weekday";
        heading.textContent = day;
        grid.appendChild(heading);
    });

    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startingDay = (firstDay.getDay() + 6) % 7;

    for (let i = 0; i < startingDay; i++) {
        const empty = document.createElement("div");
        empty.className = "calendar-day empty";
        grid.appendChild(empty);
    }

    const todayStr = todayISO();

    for (let day = 1; day <= daysInMonth; day++) {
        const dateString = [
            year,
            String(month + 1).padStart(2, "0"),
            String(day).padStart(2, "0")
        ].join("-");

        const cell = document.createElement("button");
        cell.className = "calendar-day";
        cell.textContent = day;

        if (dateString === todayStr) cell.classList.add("today");
        if (plannerTasks.some(t => t.task_date === dateString)) cell.classList.add("has-tasks");
        if (selectedCalendarDate === dateString) cell.classList.add("selected");

        cell.onclick = () => selectCalendarDate(dateString);
        grid.appendChild(cell);
    }

    if (selectedCalendarDate) showCalendarTasks(selectedCalendarDate);
}

function changeMonth(direction) {
    // set day to 1 first so Jan 31 + 1 month doesn't skip February
    calendarDate.setDate(1);
    calendarDate.setMonth(calendarDate.getMonth() + direction);
    renderCalendar();
}

function selectCalendarDate(dateString) {
    selectedCalendarDate = dateString;
    renderCalendar();
}

function showCalendarTasks(dateString) {
    const date = new Date(dateString + "T12:00:00");

    $("selected-date-title").textContent = date.toLocaleDateString("en-US", {
        day: "numeric",
        month: "long",
        year: "numeric"
    });

    const container = $("calendar-tasks");
    container.innerHTML = "";

    const tasks = plannerTasks.filter(t => t.task_date === dateString);

    if (tasks.length === 0) {
        container.textContent = "Nothing planned. Enjoy the little moments ♡";
        return;
    }

    tasks.forEach(task => {
        const item = document.createElement("div");
        item.className = "calendar-task";

        const name = document.createElement("p");
        name.textContent = task.name;

        const category = document.createElement("small");
        category.textContent = task.category + " · " + task.priority + " priority";

        item.append(name, category);
        container.appendChild(item);
    });
}

// ============================================================
// DEADLINES ♡
// ============================================================
async function addDeadline() {
    const title = $("deadline-title").value.trim();
    const subject = $("deadline-subject").value;
    const type = $("deadline-type").value;
    const date = $("deadline-date").value;
    const priority = $("deadline-priority").value;

    if (!title || !subject || !date) {
        toast("Please fill in all the required details ♡");
        return;
    }

    if (date < todayISO()) {
        toast("Please choose today or a future date ♡");
        return;
    }

    const { data, error } = await sb.from("deadlines")
        .insert({ title, subject, type, due_date: date, priority })
        .select()
        .single();

    if (error) return fail(error, "Could not add deadline");

    deadlines.push(data);
    $("deadline-title").value = "";
    $("deadline-subject").value = "";
    $("deadline-date").value = "";

    renderDeadlines();
    renderReminders();
}

async function completeDeadline(id) {
    const item = deadlines.find(d => d.id === id);
    if (!item) return;

    const completed = !item.completed;
    const { error } = await sb.from("deadlines").update({ completed }).eq("id", id);
    if (error) { fail(error, "Could not update deadline"); renderDeadlines(); return; }

    item.completed = completed;
    renderDeadlines();
    renderReminders();
}

async function deleteDeadline(id) {
    const { error } = await sb.from("deadlines").delete().eq("id", id);
    if (error) return fail(error, "Could not delete deadline");

    deadlines = deadlines.filter(d => d.id !== id);
    renderDeadlines();
    renderReminders();
}

function daysUntil(dateStr) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((new Date(dateStr + "T00:00:00") - today) / 86400000);
}

function renderDeadlines() {
    const upcoming = $("upcoming-deadlines");
    const completed = $("completed-deadlines");

    upcoming.innerHTML = "";
    completed.innerHTML = "";

    const sorted = [...deadlines].sort((a, b) => a.due_date.localeCompare(b.due_date));

    sorted.forEach(item => {
        const card = document.createElement("div");
        card.className = "deadline-card";

        const info = document.createElement("div");
        info.className = "deadline-info";

        const title = document.createElement("h4");
        title.textContent = item.title;

        const subject = document.createElement("p");
        subject.textContent = item.subject + " · " + item.type;

        const diff = daysUntil(item.due_date);
        const countdown = document.createElement("small");

        if (diff < 0) countdown.textContent = Math.abs(diff) + (Math.abs(diff) === 1 ? " day overdue" : " days overdue");
        else if (diff === 0) countdown.textContent = "Due today";
        else if (diff === 1) countdown.textContent = "Due tomorrow";
        else countdown.textContent = diff + " days left";

        const priority = document.createElement("small");
        priority.textContent = item.priority + " priority";

        info.append(title, subject, countdown, priority);

        const actions = document.createElement("div");

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = item.completed;
        checkbox.title = "Mark as completed";
        checkbox.onchange = () => completeDeadline(item.id);

        const remove = document.createElement("button");
        remove.textContent = "×";
        remove.onclick = () => deleteDeadline(item.id);

        actions.append(checkbox, remove);
        card.append(info, actions);

        (item.completed ? completed : upcoming).appendChild(card);
    });

    if (!deadlines.some(d => !d.completed)) {
        upcoming.textContent = "Nothing pending. You're doing amazing ♡";
    }
    if (!deadlines.some(d => d.completed)) {
        completed.textContent = "Your completed work will appear here ♡";
    }
}

// ============================================================
// REMINDERS ♡
// ============================================================
function renderReminders() {
    const reminderList = $("reminder-list");
    reminderList.innerHTML = "";

    const upcoming = deadlines
        .filter(d => !d.completed && d.due_date)
        .map(d => ({ ...d, daysLeft: daysUntil(d.due_date) }))
        .filter(d => d.daysLeft >= 0)
        .sort((a, b) => a.daysLeft - b.daysLeft)
        .slice(0, 5);

    if (upcoming.length === 0) {
        reminderList.textContent = "Nothing urgent right now. Enjoy your day ♡";
        return;
    }

    upcoming.forEach(item => {
        const card = document.createElement("div");
        card.className = "reminder-card";

        const title = document.createElement("h3");
        title.textContent = item.title;

        const detail = document.createElement("p");
        detail.textContent = item.subject + " · " + item.type;

        const countdown = document.createElement("small");
        countdown.textContent =
            item.daysLeft === 0 ? "Due today!" :
            item.daysLeft === 1 ? "Due tomorrow!" :
            `${item.daysLeft} days left`;

        card.append(title, detail, countdown);
        reminderList.appendChild(card);
    });
}

// ============================================================
// HABITS ♡  (done today  ==  completed_date equals today)
// ============================================================
async function addHabit() {
    const input = $("habit-name");
    const name = input.value.trim();

    if (!name) {
        toast("Please enter a habit first ♡");
        return;
    }

    const { data, error } = await sb.from("habits").insert({ name }).select().single();
    if (error) return fail(error, "Could not add habit");

    habits.push(data);
    input.value = "";
    renderHabits();
}

async function toggleHabit(id) {
    const habit = habits.find(h => h.id === id);
    if (!habit) return;

    const today = todayISO();
    const completed_date = habit.completed_date === today ? null : today;

    const { error } = await sb.from("habits").update({ completed_date }).eq("id", id);
    if (error) { fail(error, "Could not update habit"); renderHabits(); return; }

    habit.completed_date = completed_date;
    renderHabits();
}

async function deleteHabit(id) {
    const { error } = await sb.from("habits").delete().eq("id", id);
    if (error) return fail(error, "Could not delete habit");

    habits = habits.filter(h => h.id !== id);
    renderHabits();
}

function renderHabits() {
    const list = $("habit-list");
    const today = todayISO();

    list.innerHTML = "";

    const done = habits.filter(h => h.completed_date === today).length;
    const total = habits.length;

    $("habit-progress-text").textContent = `${done} of ${total} habits completed`;
    $("habit-progress-fill").style.width = (total === 0 ? 0 : (done / total) * 100) + "%";

    if (total === 0) {
        list.textContent = "Your little habits will appear here ♡";
        return;
    }

    habits.forEach(habit => {
        const isDone = habit.completed_date === today;

        const card = document.createElement("div");
        card.className = "habit-card";

        const label = document.createElement("label");

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = isDone;
        checkbox.onchange = () => toggleHabit(habit.id);

        const name = document.createElement("span");
        name.textContent = habit.name;
        if (isDone) name.classList.add("habit-done");

        label.append(checkbox, name);

        const remove = document.createElement("button");
        remove.textContent = "×";
        remove.onclick = () => deleteHabit(habit.id);

        card.append(label, remove);
        list.appendChild(card);
    });
}

// ============================================================
// MEMORIES (photos in Supabase Storage) ♡
// ============================================================
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

async function addPhotos() {
    const files = Array.from($("photo-input").files);
    const caption = $("photo-caption").value.trim();
    const date = $("photo-date").value;

    if (files.length === 0) return toast("Choose at least one photo first ♡");
    if (!date) return toast("Choose a date for your memory ♡");

    const tooBig = files.find(f => f.size > MAX_PHOTO_BYTES);
    if (tooBig) return toast(`"${tooBig.name}" is over 10 MB. Try a smaller one ♡`);

    const button = $("photo-btn");
    button.disabled = true;
    button.textContent = "Uploading...";

    try {
        for (const file of files) {
            const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
            const path = `${currentUser.id}/${crypto.randomUUID()}.${ext || "jpg"}`;

            const upload = await sb.storage.from("memories").upload(path, file, {
                contentType: file.type || "image/jpeg"
            });
            if (upload.error) throw upload.error;

            const { data, error } = await sb.from("memories")
                .insert({ storage_path: path, caption, memory_date: date })
                .select()
                .single();

            if (error) {
                await sb.storage.from("memories").remove([path]); // don't leave orphan files
                throw error;
            }
            memories.unshift(data);
        }

        $("photo-input").value = "";
        $("photo-caption").value = "";
        $("photo-date").value = "";
        toast("Memory saved ♡");
    } catch (error) {
        fail(error, "Upload failed");
    } finally {
        button.disabled = false;
        button.textContent = "Add to my memories ♡";
        await displayPhotos();
    }
}

async function displayPhotos() {
    const gallery = $("photo-gallery");
    gallery.innerHTML = "";

    if (memories.length === 0) {
        gallery.textContent = currentUser ? "Your memories will live here ♡" : "";
        return;
    }

    // one request for all signed urls (valid 1 hour)
    const { data: signed, error } = await sb.storage
        .from("memories")
        .createSignedUrls(memories.map(m => m.storage_path), 3600);

    if (error) return fail(error, "Could not load photos");

    const urlByPath = {};
    (signed || []).forEach(s => { urlByPath[s.path] = s.signedUrl; });

    const grouped = {};
    memories.forEach(m => {
        (grouped[m.memory_date] = grouped[m.memory_date] || []).push(m);
    });

    Object.keys(grouped).sort((a, b) => b.localeCompare(a)).forEach(date => {
        const section = document.createElement("div");
        section.className = "memory-date-section";

        const heading = document.createElement("h3");
        heading.textContent = new Date(date + "T12:00:00").toLocaleDateString("en-US", {
            day: "numeric", month: "long", year: "numeric"
        });

        const grid = document.createElement("div");
        grid.className = "photo-gallery";

        grouped[date].forEach(memory => {
            const card = document.createElement("div");
            card.className = "memory-card";

            const image = document.createElement("img");
            image.loading = "lazy";
            image.alt = memory.caption || "a little memory";
            image.src = urlByPath[memory.storage_path] || "";

            const caption = document.createElement("p");
            caption.textContent = memory.caption || "a little memory ♡";

            const remove = document.createElement("button");
            remove.textContent = "Remove memory";
            remove.onclick = () => deletePhoto(memory);

            card.append(image, caption, remove);
            grid.appendChild(card);
        });

        section.append(heading, grid);
        gallery.appendChild(section);
    });
}

async function deletePhoto(memory) {
    if (!confirm("Are you sure you want to remove this memory? ♡")) return;

    const { error } = await sb.from("memories").delete().eq("id", memory.id);
    if (error) return fail(error, "Could not delete memory");

    await sb.storage.from("memories").remove([memory.storage_path]);

    memories = memories.filter(m => m.id !== memory.id);
    displayPhotos();
}

// ============================================================
// BOOT ♡
// ============================================================
fillSubjectSelects();
updateTimerDisplay();
setAuthMode("signin");

["auth-email", "auth-password"].forEach(id => {
    $(id).addEventListener("keydown", e => { if (e.key === "Enter") submitAuth(); });
});

if (!sb) {
    setAuthMessage("Setup needed: add your Supabase URL + anon key in config.js ♡");
} else {
    sb.auth.onAuthStateChange((event, session) => {
        // never await supabase calls directly inside this callback; defer them
        setTimeout(() => {
            if (session?.user) onSignedIn(session.user);
            else onSignedOut();
        }, 0);
    });
}
