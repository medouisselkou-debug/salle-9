"use strict";
const sb = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const S = { user: null, profile: null, subjects: [] };
const MAX = 10 * 1024 * 1024;
const TYPES = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
const STATUS = { pending: "قيد المراجعة", published: "منشور", rejected: "مرفوض" };
const fmt = d => new Date(d).toLocaleDateString("ar", { year: "numeric", month: "short", day: "numeric" });
const isAdmin = () => S.profile?.role === "admin";
const app = $("#app");

let tt;
function toast(msg, kind = "") { const t = $("#toast"); t.textContent = msg; t.className = "show " + kind; clearTimeout(tt); tt = setTimeout(() => t.className = "", 4000); }
const spin = () => app.innerHTML = '<div class="spin" role="progressbar" aria-label="جارٍ التحميل"></div>';
const errMsg = e => (e?.message || "").includes("Failed to fetch") ? "تعذّر الاتصال بالإنترنت" : (e?.message || "حدث خطأ غير متوقع");
async function run(btn, fn) { const t = btn.textContent; btn.disabled = true; btn.textContent = "جارٍ التنفيذ…"; try { await fn(); } catch (e) { toast(errMsg(e), "err"); } finally { btn.disabled = false; btn.textContent = t; } }
function openModal(html, wide) { const m = $("#modal"); $("#modalBox").className = "box" + (wide ? " wide" : ""); $("#modalBox").innerHTML = html; m.hidden = false; }
function closeModal() { $("#modal").hidden = true; $("#modalBox").innerHTML = ""; }
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });
$("#menuBtn").onclick = () => $("#nav").classList.toggle("open");

/* ---------- data ---------- */
async function loadSubjects() { const { data, error } = await sb.from("subjects").select("*").order("name"); if (error) throw error; S.subjects = data; }
const subjName = id => S.subjects.find(s => s.id === id)?.name || "—";
const subjOptions = (sel) => S.subjects.map(s => `<option value="${s.id}" ${String(sel) === String(s.id) ? "selected" : ""}>${esc(s.name)}</option>`).join("");

async function fileUrl(path, download) {
  const { data, error } = await sb.storage.from("lessons").createSignedUrl(path, 300, download ? { download: true } : undefined);
  if (error) throw error; return data.signedUrl;
}

/* ---------- components ---------- */
function lessonCard(l, mode = "public") {
  const acts = [`<button class="btn sm sec" data-act="preview" data-id="${l.id}">معاينة</button>`,
    `<button class="btn sm" data-act="download" data-id="${l.id}">تحميل</button>`];
  if (mode === "review") acts.push(`<button class="btn sm dark" data-act="approve" data-id="${l.id}">نشر</button>`, `<button class="btn sm danger" data-act="reject" data-id="${l.id}">رفض</button>`);
  if (mode === "admin") acts.push(`<button class="btn sm dark" data-act="edit" data-id="${l.id}">تعديل</button>`, `<button class="btn sm danger" data-act="del" data-id="${l.id}">حذف</button>`);
  return `<article class="card lesson"><div class="info"><h3>${esc(l.title)}</h3>
    <div class="meta"><span>📚 ${esc(l.subjects?.name || subjName(l.subject_id))}</span><span>👤 ${esc(l.uploader_name || "—")}</span><span>📅 ${fmt(l.created_at)}</span>
    ${mode !== "public" ? `<span class="badge ${l.status}">${STATUS[l.status]}</span>` : ""}</div>
    ${l.description ? `<p class="meta">${esc(l.description)}</p>` : ""}</div><div class="acts">${acts.join("")}</div></article>`;
}
const LESSONS = new Map();
function remember(list) { list.forEach(l => LESSONS.set(String(l.id), l)); return list; }

/* ---------- views ---------- */
const views = {};

views.auth = async () => {
  app.innerHTML = `<div class="tabs" id="at"><button class="on" data-m="in">تسجيل الدخول</button><button data-m="up">حساب جديد</button></div><div id="af"></div>`;
  const draw = m => {
    $("#af").innerHTML = m === "in"
      ? `<form class="card" id="f"><label>البريد الإلكتروني<input type="email" name="email" required autocomplete="email"></label>
         <label>كلمة المرور<input type="password" name="pw" required autocomplete="current-password"></label><button class="btn">دخول</button></form>`
      : `<form class="card" id="f"><label>الاسم الكامل<input name="name" required minlength="3" maxlength="80"></label>
         <label>البريد الإلكتروني<input type="email" name="email" required autocomplete="email"></label>
         <label>كلمة المرور (8 أحرف على الأقل)<input type="password" name="pw" required minlength="8" autocomplete="new-password"></label><button class="btn">إنشاء الحساب</button></form>`;
    $("#f").onsubmit = e => { e.preventDefault(); const f = e.target, b = $("button", f);
      run(b, async () => {
        if (m === "in") {
          const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pw.value });
          if (error) throw new Error(error.message.includes("Invalid") ? "البريد أو كلمة المرور غير صحيحة" : error.message.includes("not confirmed") ? "فعّل بريدك أولاً عبر الرسالة المرسلة إليك" : error.message);
        } else {
          const { data, error } = await sb.auth.signUp({ email: f.email.value.trim(), password: f.pw.value, options: { data: { full_name: f.name.value.trim() } } });
          if (error) throw error;
          if (!data.session) { toast("تم إنشاء الحساب. افتح رسالة التفعيل في بريدك ثم سجّل الدخول.", "ok"); draw("in"); }
        }
      });
    };
  };
  $("#at").onclick = e => { const b = e.target.closest("button"); if (!b) return; [...$("#at").children].forEach(x => x.classList.toggle("on", x === b)); draw(b.dataset.m); };
  draw("in");
};

views.home = async () => {
  const [l, a] = await Promise.all([
    sb.from("lessons").select("*, subjects(name)").eq("status", "published").order("created_at", { ascending: false }).limit(6),
    sb.from("announcements").select("*").order("created_at", { ascending: false }).limit(4)]);
  if (l.error) throw l.error; if (a.error) throw a.error; remember(l.data);
  app.innerHTML = `<section class="hero"><h1>مرحباً ${esc(S.profile.full_name || "")} في القاعة 9</h1><p>مكتبة دروس القاعة في مكان واحد: ابحث، حمّل، وشارك دروسك مع زملائك.</p>
    <a class="btn" href="#/library">تصفّح الدروس</a> <a class="btn sec" href="#/upload">أضف درساً</a></section>
    <h2>الإعلانات</h2><div class="list">${a.data.map(x => `<div class="card ann"><h3>${esc(x.title)}</h3><div class="meta">${fmt(x.created_at)}</div><p>${esc(x.body)}</p></div>`).join("") || '<div class="empty">لا توجد إعلانات حالياً.</div>'}</div>
    <h2>المواد الدراسية</h2><div class="grid">${S.subjects.map(s => `<a class="subj" href="#/library?s=${s.id}">${esc(s.name)}</a>`).join("") || '<div class="empty">لم تُضف مواد بعد.</div>'}</div>
    <h2>آخر الدروس</h2><div class="list">${l.data.map(x => lessonCard(x)).join("") || '<div class="empty">لا توجد دروس منشورة بعد. كن أول من يرفع درساً.</div>'}</div>`;
};

views.library = async (qs) => {
  app.innerHTML = `<h1>مكتبة الدروس</h1><div class="filters"><input id="q" type="search" placeholder="ابحث بعنوان الدرس…" aria-label="بحث">
    <select id="s" aria-label="المادة"><option value="">كل المواد</option>${subjOptions(qs.get("s"))}</select>
    <input id="d" type="date" aria-label="من تاريخ" title="من تاريخ"></div><div id="res"></div>`;
  let seq = 0;
  const load = async () => {
    const my = ++seq; $("#res").innerHTML = '<div class="spin"></div>';
    let q = sb.from("lessons").select("*, subjects(name)").eq("status", "published").order("created_at", { ascending: false }).limit(60);
    const t = $("#q").value.trim().replace(/[%_,()]/g, " "); if (t) q = q.ilike("title", `%${t}%`);
    if ($("#s").value) q = q.eq("subject_id", $("#s").value);
    if ($("#d").value) q = q.gte("created_at", new Date($("#d").value).toISOString());
    const { data, error } = await q; if (my !== seq) return;
    if (error) { $("#res").innerHTML = `<p class="err-txt">${esc(errMsg(error))}</p>`; return; }
    remember(data);
    $("#res").innerHTML = data.length ? `<div class="list">${data.map(x => lessonCard(x)).join("")}</div>` : '<div class="empty">لا توجد نتائج مطابقة. جرّب تغيير البحث أو المادة.</div>';
  };
  let dt; $("#q").oninput = () => { clearTimeout(dt); dt = setTimeout(load, 300); };
  $("#s").onchange = $("#d").onchange = load; load();
};

views.upload = async () => {
  if (!S.subjects.length) { app.innerHTML = '<div class="empty">لا توجد مواد بعد. يجب على المسؤول إضافة مادة أولاً.</div>'; return; }
  app.innerHTML = `<h1>رفع درس</h1><form class="card" id="f"><label>عنوان الدرس<input name="title" required minlength="3" maxlength="150"></label>
    <label>المادة<select name="subject" required><option value="">اختر المادة…</option>${subjOptions()}</select></label>
    <label>وصف (اختياري)<textarea name="desc" rows="3" maxlength="1000"></textarea></label>
    <label>الملف (PDF أو JPG أو PNG، حتى 10 ميغابايت)<input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required></label>
    <div class="status" id="st" role="status"></div><button class="btn">${isAdmin() ? "رفع ونشر" : "إرسال للمراجعة"}</button></form>`;
  $("#f").onsubmit = e => { e.preventDefault(); const f = e.target; const file = f.file.files[0];
    run($("button", f), async () => {
      const st = $("#st"); st.className = "status";
      const ext = TYPES[file.type]; if (!ext) throw new Error("نوع الملف غير مسموح. المسموح: PDF, JPG, PNG");
      if (file.size > MAX) throw new Error("حجم الملف أكبر من 10 ميغابايت");
      if (file.size === 0) throw new Error("الملف فارغ");
      const path = `${S.user.id}/${crypto.randomUUID()}.${ext}`;
      st.textContent = "⏳ جارٍ رفع الملف…";
      const up = await sb.storage.from("lessons").upload(path, file, { contentType: file.type, upsert: false });
      if (up.error) throw up.error;
      st.textContent = "⏳ جارٍ حفظ بيانات الدرس…";
      const row = { title: f.title.value.trim(), description: f.desc.value.trim() || null, subject_id: +f.subject.value, file_path: path, file_type: ext, file_size: file.size, uploader_id: S.user.id, uploader_name: S.profile.full_name, status: isAdmin() ? "published" : "pending" };
      if (isAdmin()) row.published_at = new Date().toISOString();
      const ins = await sb.from("lessons").insert(row);
      if (ins.error) { await sb.storage.from("lessons").remove([path]).catch(() => {}); throw ins.error; }
      st.textContent = isAdmin() ? "✅ تم النشر" : "✅ تم الإرسال. سيظهر الدرس بعد موافقة المسؤول.";
      f.reset(); toast(isAdmin() ? "تم النشر" : "تم إرسال الدرس للمراجعة", "ok");
    }); };
};

views.mine = async () => {
  const { data, error } = await sb.from("lessons").select("*, subjects(name)").eq("uploader_id", S.user.id).order("created_at", { ascending: false });
  if (error) throw error; remember(data);
  app.innerHTML = `<h1>دروسي</h1><div class="list">${data.map(x => lessonCard(x, "mine")).join("") || '<div class="empty">لم ترفع أي درس بعد. <a href="#/upload">ارفع أول درس</a>.</div>'}</div>`;
};

let adminTab = "review";
views.admin = async () => {
  if (!isAdmin()) { location.hash = "#/"; return; }
  const tabs = { review: "بانتظار المراجعة", lessons: "كل الدروس", subjects: "المواد", users: "المستخدمون", ann: "الإعلانات" };
  app.innerHTML = `<h1>لوحة الإدارة</h1><div class="tabs" id="tb">${Object.entries(tabs).map(([k, v]) => `<button data-t="${k}" class="${k === adminTab ? "on" : ""}">${v}</button>`).join("")}</div><div id="tc"></div>`;
  $("#tb").onclick = e => { const b = e.target.closest("button"); if (!b) return; adminTab = b.dataset.t; [...$("#tb").children].forEach(x => x.classList.toggle("on", x === b)); draw(); };
  const draw = async () => { $("#tc").innerHTML = '<div class="spin"></div>'; try { await adminTabs[adminTab]($("#tc")); } catch (e) { $("#tc").innerHTML = `<p class="err-txt">${esc(errMsg(e))}</p>`; } };
  draw();
};
const adminTabs = {
  async review(box) {
    const { data, error } = await sb.from("lessons").select("*, subjects(name)").eq("status", "pending").order("created_at"); if (error) throw error; remember(data);
    box.innerHTML = `<div class="list">${data.map(x => lessonCard(x, "review")).join("") || '<div class="empty">لا توجد دروس بانتظار المراجعة 🎉</div>'}</div>`;
  },
  async lessons(box) {
    const { data, error } = await sb.from("lessons").select("*, subjects(name)").order("created_at", { ascending: false }).limit(200); if (error) throw error; remember(data);
    box.innerHTML = `<div class="list">${data.map(x => lessonCard(x, "admin")).join("") || '<div class="empty">لا توجد دروس.</div>'}</div>`;
  },
  async subjects(box) {
    await loadSubjects();
    box.innerHTML = `<form class="card" id="sf"><label>مادة جديدة<input name="n" required minlength="2" maxlength="60"></label><button class="btn">إضافة</button></form>
      <div class="list" style="margin-top:1rem">${S.subjects.map(s => `<div class="card lesson"><div class="info"><h3>${esc(s.name)}</h3></div><div class="acts"><button class="btn sm dark" data-act="rensub" data-id="${s.id}">إعادة تسمية</button><button class="btn sm danger" data-act="delsub" data-id="${s.id}">حذف</button></div></div>`).join("")}</div>`;
    $("#sf").onsubmit = e => { e.preventDefault(); run($("button", e.target), async () => { const { error } = await sb.from("subjects").insert({ name: e.target.n.value.trim() }); if (error) throw new Error(error.code === "23505" ? "المادة موجودة مسبقاً" : error.message); toast("تمت الإضافة", "ok"); adminTabs.subjects(box); }); };
  },
  async users(box) {
    const { data, error } = await sb.from("profiles").select("*").order("created_at", { ascending: false }); if (error) throw error;
    box.innerHTML = `<div class="scroll"><table><thead><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>الحالة</th><th></th></tr></thead><tbody>${data.map(u => `<tr><td>${esc(u.full_name)}</td><td dir="ltr" style="text-align:right">${esc(u.email)}</td><td>${u.role === "admin" ? "مسؤول" : "طالب"}</td><td>${u.active ? "نشط" : "معطّل"}</td>
      <td>${u.role === "admin" ? "" : `<button class="btn sm ${u.active ? "danger" : "dark"}" data-act="toggleuser" data-id="${u.id}" data-on="${u.active}">${u.active ? "تعطيل" : "تفعيل"}</button>`}</td></tr>`).join("")}</tbody></table></div>`;
  },
  async ann(box) {
    const { data, error } = await sb.from("announcements").select("*").order("created_at", { ascending: false }); if (error) throw error;
    box.innerHTML = `<form class="card" id="af"><label>عنوان الإعلان<input name="t" required minlength="3" maxlength="120"></label><label>النص<textarea name="b" rows="3" required maxlength="2000"></textarea></label><button class="btn">نشر الإعلان</button></form>
      <div class="list" style="margin-top:1rem">${data.map(x => `<div class="card ann lesson"><div class="info"><h3>${esc(x.title)}</h3><div class="meta">${fmt(x.created_at)}</div><p>${esc(x.body)}</p></div><button class="btn sm danger" data-act="delann" data-id="${x.id}">حذف</button></div>`).join("")}</div>`;
    $("#af").onsubmit = e => { e.preventDefault(); const f = e.target; run($("button", f), async () => { const { error } = await sb.from("announcements").insert({ title: f.t.value.trim(), body: f.b.value.trim(), author_id: S.user.id }); if (error) throw error; toast("تم نشر الإعلان", "ok"); adminTabs.ann(box); }); };
  }
};

/* ---------- actions (event delegation) ---------- */
const ACT = {
  async preview(b) {
    const l = LESSONS.get(b.dataset.id); const url = await fileUrl(l.file_path);
    openModal(`<div class="acts" style="justify-content:space-between;margin-bottom:.6rem"><h3 style="margin:0">${esc(l.title)}</h3><button class="btn sm sec" data-act="close">إغلاق</button></div>` +
      (l.file_type === "pdf" ? `<iframe src="${url}" title="${esc(l.title)}"></iframe>` : `<img src="${url}" alt="${esc(l.title)}">`), true);
  },
  async download(b) { const l = LESSONS.get(b.dataset.id); const a = document.createElement("a"); a.href = await fileUrl(l.file_path, true); a.download = ""; document.body.appendChild(a); a.click(); a.remove(); },
  close: closeModal,
  async approve(b) { const { error } = await sb.from("lessons").update({ status: "published", published_at: new Date().toISOString() }).eq("id", b.dataset.id); if (error) throw error; toast("تم النشر", "ok"); adminTabs.review($("#tc")); },
  async reject(b) { if (!confirm("رفض هذا الدرس؟")) return; const { error } = await sb.from("lessons").update({ status: "rejected" }).eq("id", b.dataset.id); if (error) throw error; toast("تم الرفض", "ok"); adminTabs.review($("#tc")); },
  async del(b) { const l = LESSONS.get(b.dataset.id); if (!confirm(`حذف الدرس «${l.title}» نهائياً؟`)) return;
    const { error } = await sb.from("lessons").delete().eq("id", l.id); if (error) throw error;
    await sb.storage.from("lessons").remove([l.file_path]); toast("تم الحذف", "ok"); adminTabs.lessons($("#tc")); },
  edit(b) { const l = LESSONS.get(b.dataset.id);
    openModal(`<h3>تعديل الدرس</h3><form class="card" id="ef" style="border:0;padding:0"><label>العنوان<input name="t" value="${esc(l.title)}" required minlength="3" maxlength="150"></label>
      <label>المادة<select name="s">${subjOptions(l.subject_id)}</select></label><label>الوصف<textarea name="d" rows="3" maxlength="1000">${esc(l.description || "")}</textarea></label>
      <label>الحالة<select name="st">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === l.status ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <div class="acts"><button class="btn">حفظ</button><button type="button" class="btn sec" data-act="close">إلغاء</button></div></form>`);
    $("#ef").onsubmit = e => { e.preventDefault(); const f = e.target; run($("button", f), async () => {
      const patch = { title: f.t.value.trim(), subject_id: +f.s.value, description: f.d.value.trim() || null, status: f.st.value };
      if (patch.status === "published" && !l.published_at) patch.published_at = new Date().toISOString();
      const { error } = await sb.from("lessons").update(patch).eq("id", l.id); if (error) throw error; closeModal(); toast("تم الحفظ", "ok"); adminTabs.lessons($("#tc")); }); }; },
  async rensub(b) { const s = S.subjects.find(x => x.id == b.dataset.id); const n = prompt("الاسم الجديد للمادة:", s.name); if (!n || n.trim().length < 2) return;
    const { error } = await sb.from("subjects").update({ name: n.trim() }).eq("id", s.id); if (error) throw error; toast("تم التعديل", "ok"); adminTabs.subjects($("#tc")); },
  async delsub(b) { if (!confirm("حذف هذه المادة؟")) return; const { error } = await sb.from("subjects").delete().eq("id", b.dataset.id);
    if (error) throw new Error(error.code === "23503" ? "لا يمكن حذف مادة فيها دروس. انقل الدروس أولاً." : error.message); toast("تم الحذف", "ok"); adminTabs.subjects($("#tc")); },
  async toggleuser(b) { const on = b.dataset.on === "true"; if (!confirm(on ? "تعطيل هذا الحساب؟" : "تفعيل هذا الحساب؟")) return;
    const { error } = await sb.from("profiles").update({ active: !on }).eq("id", b.dataset.id); if (error) throw error; toast("تم التحديث", "ok"); adminTabs.users($("#tc")); },
  async delann(b) { if (!confirm("حذف الإعلان؟")) return; const { error } = await sb.from("announcements").delete().eq("id", b.dataset.id); if (error) throw error; toast("تم الحذف", "ok"); adminTabs.ann($("#tc")); },
  async logout() { await sb.auth.signOut(); }
};
document.addEventListener("click", e => { const b = e.target.closest("[data-act]"); if (!b || !ACT[b.dataset.act]) return;
  if (b.dataset.act === "close") return closeModal();
  run(b, () => ACT[b.dataset.act](b)); });

/* ---------- router & session ---------- */
function drawNav() {
  const h = location.hash.split("?")[0] || "#/";
  const L = (href, t) => `<a href="${href}" class="${h === href ? "on" : ""}">${t}</a>`;
  $("#nav").innerHTML = S.user ? L("#/", "الرئيسية") + L("#/library", "الدروس") + L("#/upload", "رفع درس") + L("#/mine", "دروسي") + (isAdmin() ? L("#/admin", "الإدارة") : "") + `<button data-act="logout">خروج</button>` : "";
  $("#nav").classList.remove("open");
}
async function route() {
  drawNav();
  if (!S.user) { return views.auth(); }
  const [path, query] = (location.hash.slice(1) || "/").split("?");
  const name = { "/": "home", "/library": "library", "/upload": "upload", "/mine": "mine", "/admin": "admin" }[path] || "home";
  spin();
  try { await views[name](new URLSearchParams(query || "")); } catch (e) { app.innerHTML = `<div class="empty"><p class="err-txt">${esc(errMsg(e))}</p><button class="btn" onclick="location.reload()">إعادة المحاولة</button></div>`; }
  scrollTo(0, 0);
}
async function setSession(session) {
  S.user = session?.user || null; S.profile = null;
  if (S.user) {
    const { data, error } = await sb.from("profiles").select("*").eq("id", S.user.id).single();
    if (error || !data) { await sb.auth.signOut(); toast("تعذّر تحميل حسابك", "err"); return; }
    if (!data.active) { await sb.auth.signOut(); toast("هذا الحساب معطّل. تواصل مع المسؤول.", "err"); return; }
    S.profile = data;
    try { await loadSubjects(); } catch (e) { toast(errMsg(e), "err"); }
  }
  route();
}
window.addEventListener("hashchange", route);
spin();
sb.auth.onAuthStateChange((ev, session) => { if (ev === "INITIAL_SESSION" || ev === "SIGNED_IN" || ev === "SIGNED_OUT") setTimeout(() => setSession(session), 0); });
