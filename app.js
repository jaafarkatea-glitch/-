(function () {
  'use strict';

  /* ---------- الإعدادات والأدوات ---------- */
  const C = window.DAWWERLI_CONFIG;
  const CATS = C.CATEGORIES;
  const COUNTRIES = C.COUNTRIES;
  const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
  const fmt = t => new Date(t).toLocaleDateString('ar', { day: 'numeric', month: 'short', year: 'numeric' });
  const ago = t => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'الآن';
    if (m < 60) return `قبل ${m} دقيقة`;
    const h = Math.round(m / 60);
    if (h < 24) return `قبل ${h} ساعة`;
    return fmt(t);
  };
  const country = code => COUNTRIES.find(c => c.code === code);
  const cur = code => (country(code) || {}).currency || '';
  const statusLabel = { open: 'مفتوح', accepted: 'تم اختيار عرض', closed: 'مغلق' };
  const offerStatus = { active: 'نشط', accepted: 'مقبول', rejected: 'مرفوض', withdrawn: 'مسحوب' };

  const ICON = {
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    heart: '<path d="M12 21s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z"/>'
  };
  const ic = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  const LOGO = `<svg viewBox="0 0 64 64" class="logo-svg" aria-hidden="true"><rect width="64" height="64" rx="18" fill="#17594A"/><path d="M19 17h13a15 15 0 0 1 0 30H19z" fill="none" stroke="#E8A33D" stroke-width="5" stroke-linejoin="round"/></svg>`;

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
  }

  function compress(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 800 / Math.max(img.width, img.height, 1));
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذر قراءة الصورة')); };
      img.src = url;
    });
  }

  /* ---------- الحالة ---------- */
  const S = {
    me: null, users: [], requests: [], offers: [], reviews: [],
    favs: [], msgs: [], notes: [], reports: [], authMode: 'login', theme: 'auto'
  };
  const me = () => S.me;
  const ts = v => (v ? Date.parse(v) : Date.now());
  const num = v => (v === null || v === undefined ? null : Number(v));
  const check = res => {
    if (res.error) throw new Error(res.error.message);
    return res.data;
  };

  const mapUser = p => ({ id: p.id, name: p.name, role: p.role, country: p.country, city: p.city, shop: p.shop || '', shopDesc: p.shop_desc || '', shopImg: p.shop_img || '', cats: p.cats || [], blocked: !!p.blocked });
  const mapReq = r => ({ id: r.id, userId: r.user_id, title: r.title, desc: r.description, cat: r.category, country: r.country, city: r.city, budget: num(r.budget), status: r.status, images: r.images || [], createdAt: ts(r.created_at), acceptedOfferId: r.accepted_offer_id });
  const mapOffer = o => ({ id: o.id, requestId: o.request_id, merchantId: o.merchant_id, price: Number(o.price), note: o.note || '', status: o.status, createdAt: ts(o.created_at) });
  const mapReview = v => ({ id: v.id, merchantId: v.merchant_id, userId: v.user_id, stars: v.stars, text: v.body || '', createdAt: ts(v.created_at) });
  const mapMsg = m => ({ id: m.id, requestId: m.request_id, merchantId: m.merchant_id, fromId: m.sender_id, text: m.body, createdAt: ts(m.created_at) });
  const mapNote = n => ({ id: n.id, to: n.user_id, text: n.body, read: n.is_read, createdAt: ts(n.created_at) });
  const mapReport = r => ({ id: r.id, type: r.target_type, targetId: r.target_id, status: r.status, createdAt: ts(r.created_at) });

  async function loadMe() {
    const { data } = await sb.auth.getSession();
    if (!data.session) { S.me = null; return; }
    const p = check(await sb.from('profiles').select('*').eq('id', data.session.user.id).maybeSingle());
    S.me = p ? mapUser(p) : null;
  }

  async function loadAll() {
    if (!S.me) return;
    const [users, reqs, offers, revs, favs, msgs, notes] = await Promise.all([
      sb.from('profiles').select('*'),
      sb.from('requests').select('*').order('created_at', { ascending: false }),
      sb.from('offers').select('*'),
      sb.from('reviews').select('*'),
      sb.from('favorites').select('*').eq('user_id', S.me.id),
      sb.from('messages').select('*').order('created_at'),
      sb.from('notifications').select('*').order('created_at', { ascending: false })
    ]);
    S.users = check(users).map(mapUser);
    S.requests = check(reqs).map(mapReq);
    S.offers = check(offers).map(mapOffer);
    S.reviews = check(revs).map(mapReview);
    S.favs = check(favs).map(f => f.target_id);
    S.msgs = check(msgs).map(mapMsg);
    S.notes = check(notes).map(mapNote);
    S.reports = [];
    if (S.me.role === 'admin') {
      S.reports = check(await sb.from('reports').select('*').order('created_at', { ascending: false })).map(mapReport);
    }
    S.me = S.users.find(u => u.id === S.me.id) || S.me;
  }

  const avgRating = id => {
    const list = S.reviews.filter(v => v.merchantId === id);
    return list.length ? list.reduce((s, v) => s + v.stars, 0) / list.length : 0;
  };
  const unreadCount = () => (S.me ? S.notes.filter(n => n.to === S.me.id && !n.read).length : 0);

  // تنفيذ عملية ثم تحديث البيانات وإعادة الرسم
  async function act(fn) {
    try {
      await fn();
      await loadAll();
      route();
    } catch (e) {
      toast(e.message);
    }
  }

  function applyTheme() {
    document.documentElement.dataset.theme = S.theme === 'auto' ? '' : S.theme;
  }

  /* ---------- التنقل والعرض ---------- */
  const go = h => (location.hash === h ? route() : (location.hash = h));

  function render(html, active = '') {
    $('#app').innerHTML = `<div class="view">${html}</div>`;
    tabbar(active);
    window.scrollTo(0, 0);
  }

  function tabbar(active) {
    const u = me();
    const el = $('#tabbar');
    if (!u || !u.country) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    const unread = unreadCount();
    const items = [
      ['#/home', 'home', 'الرئيسية', 'home'],
      ['#/requests', 'list', u.role === 'merchant' ? 'طلبات مناسبة' : 'طلباتي', 'requests'],
      ['#/new', 'plus', 'طلب جديد', 'new'],
      ['#/notifications', 'bell', 'الإشعارات', 'notifications'],
      ['#/profile', 'user', 'حسابي', 'profile']
    ];
    el.innerHTML = items.map(([href, icon, label, key]) =>
      `<a href="${href}" class="${active === key ? 'on' : ''}" ${active === key ? 'aria-current="page"' : ''}>
         ${ic(icon)}<span>${label}</span>
         ${key === 'notifications' && unread ? `<i class="dot">${unread}</i>` : ''}
       </a>`).join('');
  }

  const emptyState = (title, sub = '') =>
    `<div class="empty"><h3>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>`;

  function reqCard(r) {
    const count = S.offers.filter(o => o.requestId === r.id && o.status === 'active').length;
    const fav = S.favs.includes(r.id);
    return `
      <article class="card req">
        <a href="#/request/${r.id}" class="req-link">
          <h3>${esc(r.title)}</h3>
          <p class="meta">${esc(r.cat)} · ${esc(r.city)} · ${ago(r.createdAt)}</p>
          <div class="row wrap">
            <span class="pill ${r.status}">${statusLabel[r.status]}</span>
            ${r.budget ? `<span class="muted">الميزانية ${r.budget} ${cur(r.country)}</span>` : ''}
            <span class="muted">${count} عرض نشط</span>
          </div>
        </a>
        <button type="button" class="icon-btn ${fav ? 'on' : ''}" data-act="fav" data-id="${r.id}" aria-label="المفضلة">${ic('heart')}</button>
      </article>`;
  }

  function offerCard(o, r, owner) {
    const m = S.users.find(x => x.id === o.merchantId) || { name: 'تاجر', shop: '' };
    const rating = avgRating(m.id);
    const min = S.offers.filter(x => x.requestId === r.id && x.status === 'active').reduce((a, x) => Math.min(a, x.price), Infinity);
    const isBest = o.status === 'active' && o.price === min;
    const diff = o.status === 'active' && min !== Infinity ? o.price - min : 0;
    const canAct = owner && r.status === 'open' && o.status === 'active';
    return `
      <div class="card offer ${o.status}">
        <div class="row between">
          <strong>${esc(m.shop || m.name)}</strong>
          <span class="price">${o.price} ${cur(r.country)}</span>
        </div>
        ${isBest ? '<span class="tag">الأقل سعراً</span>' : (diff > 0 ? `<span class="muted small">أعلى بـ ${diff} ${cur(r.country)}</span>` : '')}
        ${o.note ? `<p>${esc(o.note)}</p>` : ''}
        <div class="row between wrap">
          <a href="#/merchant/${m.id}" class="link">الصفحة التجارية${rating ? ` · ${rating.toFixed(1)} ★` : ''}</a>
          <span class="pill ${o.status}">${offerStatus[o.status]}</span>
        </div>
        ${canAct ? `
          <div class="row wrap">
            <button type="button" class="btn small primary" data-act="accept" data-id="${o.id}">قبول العرض</button>
            <button type="button" class="btn small ghost" data-act="reject" data-id="${o.id}">رفض</button>
            <a class="btn small ghost" href="#/chat/${r.id}/${m.id}">مراسلة</a>
          </div>` : ''}
      </div>`;
  }

  function merchantOfferBox(r, myOffer) {
    if (r.status !== 'open') return '<p class="note">هذا الطلب لم يعد يستقبل عروضاً.</p>';
    return `
      <section class="card-pad">
        <h3>${myOffer ? 'عرضك المرسل' : 'أرسل عرضك'}</h3>
        <form class="stack" data-form="offer">
          <input type="hidden" name="requestId" value="${r.id}">
          <label>السعر (${cur(r.country)})
            <input name="price" type="number" min="1" step="any" required inputmode="decimal" value="${myOffer ? myOffer.price : ''}">
          </label>
          <label>ملاحظة للعميل (اختيارية)
            <textarea name="note" rows="3" maxlength="300">${esc(myOffer ? myOffer.note : '')}</textarea>
          </label>
          <div class="row wrap">
            <button class="btn primary" type="submit">${myOffer ? 'حفظ التعديل' : 'إرسال العرض'}</button>
            ${myOffer ? `<button type="button" class="btn ghost" data-act="withdraw" data-id="${myOffer.id}">سحب العرض</button>` : ''}
            ${myOffer ? `<a class="btn ghost" href="#/chat/${r.id}/${myOffer.merchantId}">المحادثة</a>` : ''}
          </div>
        </form>
      </section>`;
  }

  function notFound() {
    render(`${emptyState('الصفحة غير متوفرة', 'ربما الرابط غير صحيح أو لا تملك صلاحية عرضها.')}<div class="center"><a class="btn ghost" href="#/home">العودة للرئيسية</a></div>`);
  }

  /* ---------- الشاشات ---------- */
  function viewSplash() {
    $('#app').innerHTML = `<section class="splash"><div class="logo">${LOGO}</div><h1>${C.APP_NAME}</h1><p>${C.SLOGAN}</p></section>`;
    $('#tabbar').hidden = true;
    setTimeout(() => {
      if (location.hash !== '#/splash') return;
      const u = me();
      go(!u ? '#/auth' : (!u.country ? '#/onboarding' : '#/home'));
    }, 900);
  }

  function viewAuth() {
    const signup = S.authMode === 'signup';
    render(`
      <section class="auth">
        <div class="brand-mark">${LOGO}</div>
        <h1>أهلاً بك في ${C.APP_NAME}</h1>
        <p class="lead">${C.SLOGAN}</p>
        <div class="row">
          <button type="button" class="btn ${signup ? 'ghost' : 'primary'}" data-act="authMode" data-mode="login">تسجيل دخول</button>
          <button type="button" class="btn ${signup ? 'primary' : 'ghost'}" data-act="authMode" data-mode="signup">حساب جديد</button>
        </div>
        <form class="stack" data-form="auth">
          ${signup ? `<label>الاسم<input name="name" required minlength="2" maxlength="40" autocomplete="name"></label>` : ''}
          <label>البريد الإلكتروني<input name="email" type="email" required autocomplete="email"></label>
          <label>كلمة المرور (6 أحرف على الأقل)<input name="password" type="password" required minlength="6" autocomplete="${signup ? 'new-password' : 'current-password'}"></label>
          ${signup ? `
            <fieldset class="seg">
              <legend>أنا</legend>
              <label class="choice"><input type="radio" name="role" value="user" checked><span>عميل: أطلب وأقارن العروض</span></label>
              <label class="choice"><input type="radio" name="role" value="merchant"><span>تاجر أو صاحب مهنة: أرسل عروضي</span></label>
            </fieldset>` : ''}
          <button class="btn primary" type="submit">${signup ? 'إنشاء الحساب' : 'دخول'}</button>
        </form>
      </section>`);
  }

  function viewOnboarding() {
    const c0 = COUNTRIES[0];
    render(`
      <section class="stack-lg">
        <h1>اختر موقعك</h1>
        <p class="lead">نعرض لك الطلبات والتجار في دولتك ومدينتك.</p>
        <form class="stack" data-form="onboard">
          <label>الدولة
            <select name="country" data-cities>${COUNTRIES.map(c => `<option value="${c.code}">${c.name}</option>`).join('')}</select>
          </label>
          <label>المدينة
            <select name="city">${c0.cities.map(x => `<option>${esc(x)}</option>`).join('')}</select>
          </label>
          <button class="btn primary" type="submit">حفظ ومتابعة</button>
        </form>
      </section>`);
  }

  function viewHome() {
    const u = me();
    const open = S.requests
      .filter(r => r.country === u.country && r.status === 'open')
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 6);
    render(`
      <header class="hero">
        <p class="kicker">${esc(country(u.country).name)} · ${esc(u.city)}</p>
        <h1>ماذا تحتاج اليوم؟</h1>
        <a class="search-bar" href="#/search">${ic('search')}<span>ابحث في الطلبات</span></a>
      </header>
      <h2>التصنيفات</h2>
      <div class="chips">${CATS.map(c => `<a class="chip" href="#/search?cat=${encodeURIComponent(c)}">${esc(c)}</a>`).join('')}</div>
      <h2>أحدث الطلبات في ${esc(country(u.country).name)}</h2>
      ${open.length
        ? `<div class="list">${open.map(reqCard).join('')}</div>`
        : emptyState('لا توجد طلبات مفتوحة الآن', 'انشر أول طلب واستقبل العروض.')}
    `, 'home');
  }

  function viewRequests() {
    const u = me();
    let list;
    if (u.role === 'merchant') {
      list = S.requests.filter(r => r.country === u.country && r.status === 'open' && (!u.cats.length || u.cats.includes(r.cat)));
    } else {
      list = S.requests.filter(r => r.userId === u.id);
    }
    list.sort((a, b) => b.createdAt - a.createdAt);
    render(`
      <h1>${u.role === 'merchant' ? 'طلبات تناسب نشاطك' : 'طلباتي'}</h1>
      ${u.role === 'merchant' && !u.cats.length ? '<p class="note">أضف تصنيفات نشاطك من حسابي لتظهر لك الطلبات الأنسب.</p>' : ''}
      ${list.length
        ? `<div class="list">${list.map(reqCard).join('')}</div>`
        : emptyState(u.role === 'merchant' ? 'لا توجد طلبات مناسبة الآن' : 'لم تنشر أي طلب بعد', u.role === 'merchant' ? 'ستظهر الطلبات الجديدة هنا.' : 'انشر طلبك الأول من زر "طلب جديد".')}
    `, 'requests');
  }

  function viewNew() {
    const u = me();
    const c = country(u.country) || COUNTRIES[0];
    render(`
      <section class="stack-lg">
        <h1>طلب جديد</h1>
        <form class="stack" data-form="newReq">
          <label>عنوان الطلب
            <input name="title" maxlength="120" required placeholder="مثال: أبحث عن Samsung A54 مستعمل">
          </label>
          <label>شرح تفصيلي (10 أحرف على الأقل)
            <textarea name="desc" rows="5" maxlength="1500" required placeholder="اذكر المواصفات والحالة والكمية وأي تفاصيل تساعد التجار"></textarea>
          </label>
          <label>التصنيف
            <select name="cat">${CATS.map(x => `<option>${esc(x)}</option>`).join('')}</select>
          </label>
          <div class="grid2">
            <label>الدولة
              <select name="country" data-cities>${COUNTRIES.map(x => `<option value="${x.code}" ${x.code === u.country ? 'selected' : ''}>${x.name}</option>`).join('')}</select>
            </label>
            <label>المدينة
              <select name="city">${c.cities.map(x => `<option ${x === u.city ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
            </label>
          </div>
          <label>الميزانية (اختيارية)
            <input name="budget" type="number" min="1" step="any" inputmode="decimal" placeholder="اتركها فارغة إن لم تحددها">
          </label>
          <label>صور توضح ما تحتاجه (حتى 4 صور)
            <input name="images" type="file" accept="image/*" multiple>
          </label>
          <button class="btn primary" type="submit">نشر الطلب</button>
        </form>
      </section>`, 'new');
  }

  function viewRequest(id) {
    const u = me();
    const r = S.requests.find(x => x.id === id);
    if (!r) return notFound();
    const owner = r.userId === u.id;
    const offers = S.offers.filter(o => o.requestId === id && o.status !== 'withdrawn').sort((a, b) => a.price - b.price);
    const myOffer = S.offers.find(o => o.requestId === id && o.merchantId === u.id && o.status !== 'withdrawn');
    const fav = S.favs.includes(id);
    const activeCount = offers.filter(o => o.status === 'active').length;
    render(`
      <article class="detail">
        <div class="row wrap">
          <span class="pill ${r.status}">${statusLabel[r.status]}</span>
          <span class="muted">${esc(r.cat)}</span>
        </div>
        <h1>${esc(r.title)}</h1>
        <p class="meta">${esc(country(r.country).name)} · ${esc(r.city)} · ${ago(r.createdAt)}${r.budget ? ` · الميزانية ${r.budget} ${cur(r.country)}` : ''}</p>
        <p class="desc">${esc(r.desc)}</p>
        ${r.images.length ? `<div class="gallery">${r.images.map((src, i) => `<img src="${src}" alt="صورة ${i + 1} للطلب" loading="lazy">`).join('')}</div>` : ''}
        <div class="row wrap actions">
          ${owner && r.status !== 'closed' ? `<button type="button" class="btn ghost small" data-act="closeReq" data-id="${r.id}">إغلاق الطلب</button>` : ''}
          ${owner && activeCount ? `<a class="btn ghost small" href="#/compare/${r.id}">مقارنة العروض</a>` : ''}
          ${!owner ? `<button type="button" class="btn ghost small" data-act="report" data-id="${r.id}">إبلاغ</button>` : ''}
          <button type="button" class="icon-btn ${fav ? 'on' : ''}" data-act="fav" data-id="${r.id}" aria-label="المفضلة">${ic('heart')}</button>
        </div>
        ${owner ? `
          <h2>العروض (${activeCount} نشط)</h2>
          ${offers.length ? `<div class="list">${offers.map(o => offerCard(o, r, true)).join('')}</div>`
            : emptyState('لم تصل عروض بعد', 'ستظهر العروض هنا فور إرسالها من التجار.')}` : ''}
        ${!owner && u.role === 'merchant' ? merchantOfferBox(r, myOffer) : ''}
        ${!owner && u.role === 'user' ? `<p class="muted">عدد العروض النشطة: ${activeCount}. الأسعار تظهر لصاحب الطلب فقط.</p>` : ''}
      </article>`, 'requests');
  }

  function viewCompare(id) {
    const u = me();
    const r = S.requests.find(x => x.id === id);
    if (!r || r.userId !== u.id) return notFound();
    const offers = S.offers.filter(o => o.requestId === id && o.status === 'active').sort((a, b) => a.price - b.price);
    render(`
      <h1>مقارنة العروض</h1>
      <p class="meta">${esc(r.title)}</p>
      ${offers.length
        ? `<div class="list">${offers.map(o => offerCard(o, r, true)).join('')}</div>`
        : emptyState('لم تصل عروض نشطة بعد', 'ستظهر هنا العروض فور إرسالها.')}
      <div class="center"><a class="btn ghost" href="#/request/${id}">العودة للطلب</a></div>
    `, 'requests');
  }

  function viewChat(rid, mid) {
    const u = me();
    const r = S.requests.find(x => x.id === rid);
    if (!r) return notFound();
    const isOwner = u.id === r.userId;
    if (isOwner && !S.offers.some(o => o.requestId === rid && o.merchantId === mid)) return notFound();
    if (!isOwner && u.id !== mid) return notFound();
    const m = S.users.find(x => x.id === mid) || { name: 'تاجر', shop: '' };
    const thread = S.msgs.filter(x => x.requestId === rid && x.merchantId === mid);
    render(`
      <section class="chat">
        <header class="row between">
          <div>
            <h1>${esc(m.shop || m.name)}</h1>
            <p class="meta">${esc(r.title)}</p>
          </div>
          <a class="btn ghost small" href="#/request/${rid}">الطلب</a>
        </header>
        <div class="thread">
          ${thread.length
            ? thread.map(x => `<div class="bubble ${x.fromId === u.id ? 'me' : ''}">${esc(x.text)}<small>${ago(x.createdAt)}</small></div>`).join('')
            : emptyState('لا توجد رسائل بعد', 'اكتب رسالة لبدء المحادثة.')}
        </div>
        <form class="chat-input" data-form="msg">
          <input type="hidden" name="requestId" value="${rid}">
          <input type="hidden" name="merchantId" value="${mid}">
          <input name="text" maxlength="500" required placeholder="اكتب رسالتك" aria-label="نص الرسالة">
          <button class="btn primary small" type="submit">إرسال</button>
        </form>
      </section>`);
  }

  function viewNotifs() {
    const u = me();
    const list = S.notes.filter(n => n.to === u.id).sort((a, b) => b.createdAt - a.createdAt);
    const unread = new Set(list.filter(n => !n.read).map(n => n.id));
    render(`
      <h1>الإشعارات</h1>
      ${list.length
        ? `<div class="list">${list.map(n => `
            <div class="card note-item ${unread.has(n.id) ? 'new' : ''}">
              <p>${esc(n.text)}</p>
              <small class="muted">${ago(n.createdAt)}</small>
            </div>`).join('')}</div>`
        : emptyState('لا توجد إشعارات', 'ستصلك تنبيهات العروض هنا.')}
    `, 'notifications');
    if (unread.size) {
      sb.from('notifications').update({ is_read: true }).in('id', [...unread]).then(() => { list.forEach(n => { n.read = true; }); });
    }
  }

  function viewProfile() {
    const u = me();
    const isM = u.role === 'merchant';
    render(`
      <section class="stack-lg">
        <div class="profile-head">
          <div class="avatar" aria-hidden="true">${esc((u.name || '؟').charAt(0))}</div>
          <div>
            <h1>${esc(u.name)}</h1>
            <p class="muted">${isM ? 'تاجر' : 'عميل'} · ${esc(country(u.country).name)} · ${esc(u.city)}</p>
          </div>
        </div>
        <form class="stack card-pad" data-form="profile">
          <label>الاسم
            <input name="name" value="${esc(u.name)}" maxlength="40" required>
          </label>
          ${isM ? `
            <label>اسم المحل أو النشاط
              <input name="shop" value="${esc(u.shop)}" maxlength="80">
            </label>
            <label>وصف المحل
              <textarea name="shopDesc" rows="3" maxlength="400">${esc(u.shopDesc)}</textarea>
            </label>
            <label>صورة المحل
              <input name="shopImg" type="file" accept="image/*">
            </label>
            <fieldset class="checks">
              <legend>تصنيفات نشاطك</legend>
              ${CATS.map(c => `<label class="check"><input type="checkbox" name="cats" value="${esc(c)}" ${u.cats.includes(c) ? 'checked' : ''}><span>${esc(c)}</span></label>`).join('')}
            </fieldset>` : ''}
          <button class="btn primary" type="submit">حفظ التعديلات</button>
        </form>
        ${isM ? `<a class="btn ghost" href="#/merchant/${u.id}">عرض صفحتي التجارية</a>` : ''}
        <div class="card-pad">
          <h3>المظهر</h3>
          <div class="row wrap">
            <button type="button" class="btn ghost small" data-act="theme" data-mode="light">نهاري</button>
            <button type="button" class="btn ghost small" data-act="theme" data-mode="dark">ليلي</button>
            <button type="button" class="btn ghost small" data-act="theme" data-mode="auto">تلقائي</button>
          </div>
        </div>
        <div class="card-pad stack">
          <h3>الحساب</h3>
          <a class="btn ghost" href="#/favorites">المفضلة</a>
          <a class="btn ghost" href="#/subscriptions">الاشتراكات</a>
          ${u.role === 'admin' ? '<a class="btn ghost" href="#/admin">لوحة الإدارة</a>' : ''}
          <button type="button" class="btn danger" data-act="logout">تسجيل الخروج</button>
        </div>
      </section>`, 'profile');
  }

  function viewMerchant(id) {
    const m = S.users.find(x => x.id === id && x.role === 'merchant');
    if (!m) return notFound();
    const u = me();
    const revs = S.reviews.filter(v => v.merchantId === id);
    const avg = avgRating(id);
    const deals = S.offers.filter(o => o.merchantId === id && o.status === 'accepted').length;
    const canReview = u.role === 'user' && S.offers.some(o => {
      const r = S.requests.find(x => x.id === o.requestId);
      return o.merchantId === id && o.status === 'accepted' && r && r.userId === u.id;
    });
    const mine = revs.find(v => v.userId === u.id);
    const fav = S.favs.includes(id);
    render(`
      <section class="shop">
        ${m.shopImg
          ? `<img class="shop-img" src="${m.shopImg}" alt="${esc(m.shop || m.name)}">`
          : `<div class="shop-img placeholder" aria-hidden="true">${esc((m.shop || m.name).charAt(0))}</div>`}
        <h1>${esc(m.shop || m.name)}</h1>
        <p class="meta">${esc(country(m.country).name)} · ${esc(m.city)}</p>
        <p>${esc(m.shopDesc || 'لم يضف التاجر وصفاً بعد.')}</p>
        <div class="stats">
          <div><b>${avg ? avg.toFixed(1) : '—'}</b><span>التقييم</span></div>
          <div><b>${revs.length}</b><span>تقييم</span></div>
          <div><b>${deals}</b><span>صفقات مقبولة</span></div>
        </div>
        <div class="row between wrap">
          <span class="muted">${esc(m.cats.join('، ') || 'بدون تصنيفات')}</span>
          <button type="button" class="icon-btn ${fav ? 'on' : ''}" data-act="fav" data-id="${m.id}" aria-label="المفضلة">${ic('heart')}</button>
        </div>
        <h2>التقييمات</h2>
        ${canReview ? `
          <form class="stack card-pad" data-form="review">
            <input type="hidden" name="merchantId" value="${m.id}">
            <label>تقييمك
              <select name="stars">
                ${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${mine && mine.stars === n ? 'selected' : ''}>${'★'.repeat(n)} (${n})</option>`).join('')}
              </select>
            </label>
            <label>ملاحظتك (اختيارية)
              <textarea name="text" rows="2" maxlength="400">${esc(mine ? mine.text : '')}</textarea>
            </label>
            <button class="btn primary small" type="submit">${mine ? 'تعديل التقييم' : 'إرسال التقييم'}</button>
          </form>` : ''}
        ${revs.length
          ? `<div class="list">${revs.map(v => {
              const who = S.users.find(x => x.id === v.userId);
              return `<div class="card review"><div class="row between"><strong>${esc(who ? who.name : 'عميل')}</strong><span class="stars">${'★'.repeat(v.stars)}</span></div>${v.text ? `<p>${esc(v.text)}</p>` : ''}<small class="muted">${fmt(v.createdAt)}</small></div>`;
            }).join('')}</div>`
          : emptyState('لا توجد تقييمات بعد', 'يمكن للعملاء التقييم بعد إتمام صفقة مقبولة.')}
      </section>`, '');
  }

  function viewSearch() {
    const u = me();
    const q = new URLSearchParams((location.hash.split('?')[1]) || '');
    const term = (q.get('q') || '').trim().toLowerCase();
    const cat = q.get('cat') || '';
    const city = q.get('city') || '';
    const max = Number(q.get('max')) || 0;
    let list = S.requests.filter(r => r.country === u.country && r.status === 'open');
    if (cat) list = list.filter(r => r.cat === cat);
    if (city) list = list.filter(r => r.city === city);
    if (max) list = list.filter(r => r.budget && r.budget <= max);
    const words = term.split(/\s+/).filter(w => w.length > 1);
    if (words.length) {
      list = list
        .map(r => {
          const text = (r.title + ' ' + r.desc + ' ' + r.cat).toLowerCase();
          return { r, score: words.filter(w => text.includes(w)).length };
        })
        .filter(x => x.score > 0)
        .sort((a, b) => b.score - a.score || b.r.createdAt - a.r.createdAt)
        .map(x => x.r);
    } else {
      list.sort((a, b) => b.createdAt - a.createdAt);
    }
    const c = country(u.country);
    render(`
      <h1>البحث المتقدم</h1>
      <form class="stack card-pad" data-form="search">
        <label>كلمات البحث
          <input name="q" value="${esc(q.get('q') || '')}" maxlength="80" placeholder="مثال: هاتف، فلتر، كنبة">
        </label>
        <div class="grid2">
          <label>التصنيف
            <select name="cat"><option value="">الكل</option>${CATS.map(x => `<option ${x === cat ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
          </label>
          <label>المدينة
            <select name="city"><option value="">كل المدن</option>${c.cities.map(x => `<option ${x === city ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
          </label>
        </div>
        <label>أعلى ميزانية (${cur(u.country)})
          <input name="max" type="number" min="1" inputmode="decimal" value="${max || ''}">
        </label>
        <button class="btn primary" type="submit">بحث</button>
      </form>
      <h2>النتائج (${list.length})</h2>
      ${list.length ? `<div class="list">${list.map(reqCard).join('')}</div>` : emptyState('لا توجد نتائج مطابقة', 'جرّب تقليل الفلاتر.')}
    `, '');
  }

  function viewFavs() {
    const reqs = S.favs.map(id => S.requests.find(r => r.id === id)).filter(Boolean);
    const mers = S.favs.map(id => S.users.find(x => x.id === id && x.role === 'merchant')).filter(Boolean);
    render(`
      <h1>المفضلة</h1>
      <h2>طلبات</h2>
      ${reqs.length ? `<div class="list">${reqs.map(reqCard).join('')}</div>` : emptyState('لا توجد طلبات محفوظة', 'احفظ الطلبات بالضغط على القلب.')}
      <h2>تجار</h2>
      ${mers.length ? `<div class="list">${mers.map(m => `<a class="card" href="#/merchant/${m.id}"><strong>${esc(m.shop || m.name)}</strong><p class="meta">${esc(m.city)}</p></a>`).join('')}</div>` : emptyState('لا يوجد تجار محفوظون')}
    `, 'profile');
  }

  function viewSubs() {
    const plans = [
      ['المستخدم العادي', 'مجاني', 'نشر الطلبات ومقارنة العروض بالحد الأساسي'],
      ['Premium للمستخدمين', 'قريباً', 'إبراز الطلبات وتنبيهات أسرع'],
      ['تاجر أساسي', 'قريباً', 'عدد أكبر من العروض شهرياً'],
      ['تاجر مميز', 'قريباً', 'صفحة تجارية مميزة وإبراز للعروض']
    ];
    render(`
      <h1>الاشتراكات</h1>
      <p class="note">لا توجد أي عملية دفع أو رسوم في هذا الإصدار. الخطط جاهزة للتفعيل لاحقاً دون إعادة بناء التطبيق.</p>
      <div class="list">
        ${plans.map(([name, price, desc]) => `
          <div class="card-pad plan">
            <div class="row between"><h3>${esc(name)}</h3><span class="pill">${price}</span></div>
            <p>${esc(desc)}</p>
            <button type="button" class="btn ghost" disabled>غير متاح الآن</button>
          </div>`).join('')}
      </div>`, 'profile');
  }

  function viewAdmin() {
    const u = me();
    if (u.role !== 'admin') {
      render(`<h1>لوحة الإدارة</h1>${emptyState('هذه الصفحة للمدير فقط', 'يُعيَّن دور المدير من قاعدة Supabase مباشرة.')}`, 'profile');
      return;
    }
    const open = S.reports.filter(r => r.status === 'open');
    render(`
      <h1>لوحة الإدارة</h1>
      <div class="stats">
        <div><b>${S.users.length}</b><span>مستخدم</span></div>
        <div><b>${S.requests.length}</b><span>طلب</span></div>
        <div><b>${S.offers.length}</b><span>عرض</span></div>
        <div><b>${open.length}</b><span>بلاغ مفتوح</span></div>
      </div>
      <h2>البلاغات المفتوحة</h2>
      ${open.length ? `<div class="list">${open.map(rep => {
        const req = S.requests.find(r => r.id === rep.targetId);
        return `<div class="card"><p><strong>بلاغ على طلب</strong></p><p class="meta">${req ? esc(req.title) : 'عنصر محذوف'} · ${ago(rep.createdAt)}</p></div>`;
      }).join('')}</div>` : emptyState('لا توجد بلاغات مفتوحة')}
      <p class="note">إجراءات الحظر وإغلاق الطلبات من المدير تتم من لوحة Supabase حالياً.</p>
    `, 'profile');
  }

  /* ---------- المسارات ---------- */
  const ROUTES = [
    [/^#\/auth$/, viewAuth],
    [/^#\/onboarding$/, viewOnboarding],
    [/^#\/home$/, viewHome],
    [/^#\/requests$/, viewRequests],
    [/^#\/new$/, viewNew],
    [/^#\/request\/([\w-]+)$/, viewRequest],
    [/^#\/compare\/([\w-]+)$/, viewCompare],
    [/^#\/chat\/([\w-]+)\/([\w-]+)$/, viewChat],
    [/^#\/notifications$/, viewNotifs],
    [/^#\/profile$/, viewProfile],
    [/^#\/merchant\/([\w-]+)$/, viewMerchant],
    [/^#\/search(\?.*)?$/, viewSearch],
    [/^#\/favorites$/, viewFavs],
    [/^#\/subscriptions$/, viewSubs],
    [/^#\/admin$/, viewAdmin]
  ];

  function route() {
    const hash = location.hash || '#/splash';
    if (hash === '#/splash') return viewSplash();
    const u = me();
    if (!u && hash !== '#/auth') return go('#/auth');
    if (u && !u.country && hash !== '#/onboarding') return go('#/onboarding');
    if (u && u.blocked) {
      render(`<section class="center stack-lg"><h1>الحساب موقوف</h1><p>تم إيقاف هذا الحساب بعد مراجعة البلاغات. للاستفسار تواصل مع فريق دَوّرلي.</p><button type="button" class="btn ghost" data-act="logout">تسجيل الخروج</button></section>`);
      return;
    }
    for (const [re, fn] of ROUTES) {
      const m = hash.match(re);
      if (m) return fn(...m.slice(1));
    }
    go('#/home');
  }

  /* ---------- الإجراءات (الأزرار) ---------- */
  const ACT = {
    authMode({ mode }) {
      S.authMode = mode;
      viewAuth();
    },
    fav({ id }) {
      const isFav = S.favs.includes(id);
      act(async () => {
        if (isFav) check(await sb.from('favorites').delete().eq('user_id', me().id).eq('target_id', id));
        else check(await sb.from('favorites').insert({ user_id: me().id, target_id: id }));
      });
    },
    accept({ id }) {
      const o = S.offers.find(x => x.id === id);
      if (!o) return;
      act(async () => {
        check(await sb.from('offers').update({ status: 'accepted' }).eq('id', id));
        check(await sb.from('offers').update({ status: 'rejected' }).eq('request_id', o.requestId).eq('status', 'active').neq('id', id));
        check(await sb.from('requests').update({ status: 'accepted', accepted_offer_id: id }).eq('id', o.requestId));
        toast('تم قبول العرض');
      });
    },
    reject({ id }) {
      act(async () => {
        check(await sb.from('offers').update({ status: 'rejected' }).eq('id', id));
        toast('تم رفض العرض');
      });
    },
    withdraw({ id }) {
      act(async () => {
        check(await sb.from('offers').update({ status: 'withdrawn' }).eq('id', id));
        toast('تم سحب العرض');
      });
    },
    closeReq({ id }) {
      act(async () => {
        check(await sb.from('requests').update({ status: 'closed' }).eq('id', id));
        toast('تم إغلاق الطلب');
      });
    },
    report({ id }) {
      act(async () => {
        check(await sb.from('reports').insert({ reporter_id: me().id, target_type: 'request', target_id: id }));
        toast('تم إرسال البلاغ. سيراجعه فريق الإدارة.');
      });
    },
    async logout() {
      await sb.auth.signOut();
      S.me = null;
      S.users = []; S.requests = []; S.offers = []; S.reviews = []; S.favs = []; S.msgs = []; S.notes = []; S.reports = [];
      go('#/auth');
    },
    theme({ mode }) {
      S.theme = mode;
      applyTheme();
      route();
    }
  };

  /* ---------- النماذج ---------- */
  const FORM = {
    async auth(f, fd) {
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');
      if (S.authMode === 'signup') {
        const name = String(fd.get('name') || '').trim();
        if (name.length < 2) return toast('اكتب اسمك (حرفان على الأقل)');
        const role = fd.get('role') === 'merchant' ? 'merchant' : 'user';
        const { data, error } = await sb.auth.signUp({ email, password });
        if (error) return toast(error.message);
        if (!data.session) return toast('أوقف تأكيد البريد من Supabase: Authentication ← Providers ← Email');
        check(await sb.from('profiles').insert({ id: data.user.id, name, role }));
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) return toast('البريد أو كلمة المرور غير صحيحة');
      }
      await loadMe();
      await loadAll();
      go('#/home');
    },
    async onboard(f, fd) {
      const code = fd.get('country');
      const c = country(code);
      const city = String(fd.get('city') || '');
      if (!c || !c.cities.includes(city)) return toast('اختر دولة ومدينة صحيحتين');
      check(await sb.from('profiles').update({ country: code, city }).eq('id', me().id));
      await loadMe();
      await loadAll();
      go('#/home');
    },
    async newReq(f, fd) {
      const u = me();
      if (u.blocked) return toast('حسابك موقوف');
      const title = String(fd.get('title') || '').trim();
      const desc = String(fd.get('desc') || '').trim();
      if (title.length < 4) return toast('عنوان الطلب قصير جداً');
      if (desc.length < 10) return toast('اشرح ما تحتاجه (10 أحرف على الأقل)');
      const rawBudget = String(fd.get('budget') || '').trim();
      const budget = rawBudget ? Number(rawBudget) : null;
      if (budget !== null && !(budget > 0)) return toast('الميزانية يجب أن تكون رقماً موجباً');
      const files = fd.getAll('images').filter(x => x && x.size).slice(0, 4);
      const images = [];
      for (const file of files) {
        try { images.push(await compress(file)); } catch (e) { toast(e.message); }
      }
      const r = check(await sb.from('requests').insert({
        user_id: u.id, title, description: desc,
        category: String(fd.get('cat')), country: String(fd.get('country')), city: String(fd.get('city')),
        budget, images
      }).select().single());
      await loadAll();
      toast('تم نشر طلبك');
      go('#/request/' + r.id);
    },
    async offer(f, fd) {
      const u = me();
      if (u.role !== 'merchant') return toast('إرسال العروض للتجار فقط');
      const rid = String(fd.get('requestId'));
      const r = S.requests.find(x => x.id === rid);
      if (!r || r.status !== 'open') return toast('هذا الطلب لم يعد يستقبل عروضاً');
      const price = Number(fd.get('price'));
      if (!(price > 0)) return toast('أدخل سعراً صحيحاً');
      const note = String(fd.get('note') || '').trim().slice(0, 300);
      const existing = S.offers.find(o => o.requestId === rid && o.merchantId === u.id && o.status === 'active');
      if (existing) {
        check(await sb.from('offers').update({ price, note }).eq('id', existing.id));
        toast('تم تعديل عرضك');
      } else {
        check(await sb.from('offers').insert({ request_id: rid, merchant_id: u.id, price, note }));
        toast('تم إرسال عرضك');
      }
      await loadAll();
      route();
    },
    async msg(f, fd) {
      const u = me();
      const text = String(fd.get('text') || '').trim();
      const rid = String(fd.get('requestId'));
      const mid = String(fd.get('merchantId'));
      if (!text) return;
      if (text.length > 500) return toast('الرسالة طويلة جداً');
      check(await sb.from('messages').insert({ request_id: rid, merchant_id: mid, sender_id: u.id, body: text }));
      await loadAll();
      route();
    },
    async review(f, fd) {
      const u = me();
      if (u.role !== 'user') return toast('التقييم للعملاء فقط');
      const mid = String(fd.get('merchantId'));
      const stars = Number(fd.get('stars'));
      const text = String(fd.get('text') || '').trim().slice(0, 400);
      if (!(stars >= 1 && stars <= 5)) return toast('اختر من 1 إلى 5 نجوم');
      check(await sb.from('reviews').upsert({ merchant_id: mid, user_id: u.id, stars, body: text }, { onConflict: 'merchant_id,user_id' }));
      toast('شكراً على تقييمك');
      await loadAll();
      route();
    },
    async profile(f, fd) {
      const u = me();
      const name = String(fd.get('name') || '').trim();
      if (name.length < 2) return toast('الاسم قصير جداً');
      const payload = { name: name.slice(0, 40) };
      if (u.role === 'merchant') {
        payload.shop = String(fd.get('shop') || '').trim().slice(0, 80);
        payload.shop_desc = String(fd.get('shopDesc') || '').trim().slice(0, 400);
        payload.cats = fd.getAll('cats').filter(c => CATS.includes(c));
        const img = fd.get('shopImg');
        if (img && img.size) {
          try { payload.shop_img = await compress(img); } catch (e) { toast(e.message); }
        }
      }
      check(await sb.from('profiles').update(payload).eq('id', u.id));
      await loadMe();
      await loadAll();
      toast('تم حفظ التعديلات');
      route();
    },
    search(f, fd) {
      const p = new URLSearchParams();
      ['q', 'cat', 'city', 'max'].forEach(k => {
        const v = String(fd.get(k) || '').trim();
        if (v) p.set(k, v);
      });
      const qs = p.toString();
      go('#/search' + (qs ? '?' + qs : ''));
    }
  };

  /* ---------- مستمعو الأحداث ---------- */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = ACT[el.dataset.act];
    if (!fn) return;
    e.preventDefault();
    fn(el.dataset, el);
  });

  document.addEventListener('submit', e => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    const fn = FORM[form.dataset.form];
    if (!fn) return;
    Promise.resolve(fn(form, new FormData(form))).catch(err => toast('حدث خطأ: ' + err.message));
  });

  document.addEventListener('change', e => {
    if (!e.target.matches('[data-cities]')) return;
    const c = country(e.target.value);
    const sel = e.target.form && e.target.form.querySelector('[name="city"]');
    if (c && sel) sel.innerHTML = c.cities.map(x => `<option>${esc(x)}</option>`).join('');
  });

  window.addEventListener('hashchange', route);

  /* ---------- البدء ---------- */
  async function boot() {
    if (!C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) throw new Error('إعدادات Supabase ناقصة في config.js');
    applyTheme();
    await loadMe();
    await loadAll();
    if (!location.hash) location.hash = '#/splash';
    else route();
  }

  boot().catch(err => {
    $('#app').innerHTML = `<section class="center stack-lg"><h1>تعذر الاتصال</h1><p>${esc(err.message)}</p><p class="note">تأكد من الاتصال بالإنترنت، ومن تشغيل ملف schema في Supabase.</p></section>`;
  });
})();
