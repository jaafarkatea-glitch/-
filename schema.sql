-- ============================================================
-- دَوّرلي: مخطط قاعدة البيانات لـ Supabase (الخطة المجانية)
-- شغّل هذا الملف مرة واحدة في: Supabase > SQL Editor > New query
-- ============================================================

create extension if not exists pgcrypto;

-- ---------- الجداول ----------

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  role text not null default 'user' check (role in ('user', 'merchant', 'admin')),
  country text,
  city text,
  shop text check (char_length(shop) <= 80),
  shop_desc text check (char_length(shop_desc) <= 400),
  shop_img text,
  cats text[] not null default '{}',
  blocked boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 4 and 120),
  description text not null check (char_length(description) between 10 and 1500),
  category text not null,
  country text not null,
  city text not null,
  budget numeric check (budget is null or budget > 0),
  images text[] not null default '{}',
  status text not null default 'open' check (status in ('open', 'accepted', 'closed')),
  accepted_offer_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  merchant_id uuid not null references public.profiles(id) on delete cascade,
  price numeric not null check (price > 0),
  note text check (char_length(note) <= 300),
  status text not null default 'active' check (status in ('active', 'withdrawn', 'accepted', 'rejected')),
  created_at timestamptz not null default now(),
  unique (request_id, merchant_id)
);

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.profiles(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  stars int not null check (stars between 1 and 5),
  body text check (char_length(body) <= 400),
  created_at timestamptz not null default now(),
  unique (merchant_id, user_id)
);

create table if not exists public.favorites (
  user_id uuid not null references public.profiles(id) on delete cascade,
  target_id uuid not null,
  primary key (user_id, target_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  merchant_id uuid not null references public.profiles(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('request', 'user')),
  target_id uuid not null,
  reason text check (char_length(reason) <= 300),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

-- ---------- دوال مساعدة ----------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and blocked = false);
$$;

create or replace function public.is_merchant()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'merchant' and blocked = false);
$$;

-- يمنع المستخدم من تغيير دوره أو حظر نفسه. التغيير من SQL Editor (بدون جلسة مستخدم) مسموح للمدير الأول.
create or replace function public.protect_profile()
returns trigger language plpgsql as $$
begin
  if auth.uid() is not null
     and (new.role <> old.role or new.blocked <> old.blocked)
     and not public.is_admin() then
    raise exception 'لا تملك صلاحية تغيير الدور أو الحظر';
  end if;
  return new;
end $$;

drop trigger if exists trg_protect_profile on public.profiles;
create trigger trg_protect_profile
  before update on public.profiles
  for each row execute function public.protect_profile();

-- إشعار صاحب الطلب عند وصول عرض جديد
create or replace function public.notify_new_offer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, body)
  select r.user_id, 'وصلك عرض جديد على طلبك: ' || r.title
  from public.requests r where r.id = new.request_id;
  return new;
end $$;

drop trigger if exists trg_notify_offer on public.offers;
create trigger trg_notify_offer
  after insert on public.offers
  for each row execute function public.notify_new_offer();

-- ---------- تفعيل RLS ----------

alter table public.profiles      enable row level security;
alter table public.requests      enable row level security;
alter table public.offers        enable row level security;
alter table public.reviews       enable row level security;
alter table public.favorites     enable row level security;
alter table public.messages      enable row level security;
alter table public.notifications enable row level security;
alter table public.reports       enable row level security;

-- ---------- السياسات ----------

-- profiles: الجميع يقرأ الملفات العامة، ولا يعدّل إلا صاحب الحساب
create policy "profiles_read" on public.profiles for select to authenticated using (true);
create policy "profiles_insert_self" on public.profiles for insert to authenticated
  with check (id = auth.uid() and role in ('user', 'merchant') and blocked = false);
create policy "profiles_update_self" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- requests: صاحب الطلب يرى طلبه، والطلبات المفتوحة تظهر للمستخدمين النشطين، والمدير يرى الكل
create policy "requests_read" on public.requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin() or (status = 'open' and public.is_active_user()));
create policy "requests_insert_own" on public.requests for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_user());
create policy "requests_update_own" on public.requests for update to authenticated
  using (user_id = auth.uid() and public.is_active_user())
  with check (user_id = auth.uid());

-- offers: التاجر يرى عروضه، وصاحب الطلب يرى كل العروض عليه، والمدير يرى الكل
create policy "offers_read" on public.offers for select to authenticated
  using (
    merchant_id = auth.uid()
    or public.is_admin()
    or exists (select 1 from public.requests r where r.id = offers.request_id and r.user_id = auth.uid())
  );
create policy "offers_insert_merchant" on public.offers for insert to authenticated
  with check (
    merchant_id = auth.uid()
    and public.is_merchant()
    and exists (select 1 from public.requests r where r.id = request_id and r.status = 'open')
  );
create policy "offers_update_merchant" on public.offers for update to authenticated
  using (merchant_id = auth.uid() and status in ('active', 'withdrawn'))
  with check (merchant_id = auth.uid() and status in ('active', 'withdrawn'));
create policy "offers_update_owner" on public.offers for update to authenticated
  using (exists (select 1 from public.requests r where r.id = offers.request_id and r.user_id = auth.uid()))
  with check (exists (select 1 from public.requests r where r.id = offers.request_id and r.user_id = auth.uid()));

-- reviews: الجميع يقرأ، ولا يقيّم إلا من له صفقة مقبولة مع التاجر
create policy "reviews_read" on public.reviews for select to authenticated using (true);
create policy "reviews_insert_after_deal" on public.reviews for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.offers o
      join public.requests r on r.id = o.request_id
      where o.merchant_id = reviews.merchant_id and o.status = 'accepted' and r.user_id = auth.uid()
    )
  );
create policy "reviews_update_own" on public.reviews for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- favorites: خاصة بصاحبها
create policy "favorites_own" on public.favorites for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- messages: المحادثة بين صاحب الطلب والتاجر فقط
create policy "messages_participants_read" on public.messages for select to authenticated
  using (
    merchant_id = auth.uid()
    or exists (select 1 from public.requests r where r.id = messages.request_id and r.user_id = auth.uid())
  );
create policy "messages_insert_participants" on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and (
      merchant_id = auth.uid()
      or exists (select 1 from public.requests r where r.id = request_id and r.user_id = auth.uid())
    )
  );

-- notifications: كل مستخدم يرى إشعاراته ويعلّمها كمقروءة (الإنشاء يتم عبر الدالة أعلاه)
create policy "notifications_own_read" on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy "notifications_own_update" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- reports: أي مستخدم يبلغ، والمدير وحده يرى البلاغات ويعالجها
create policy "reports_insert" on public.reports for insert to authenticated
  with check (reporter_id = auth.uid());
create policy "reports_admin_read" on public.reports for select to authenticated
  using (public.is_admin());
create policy "reports_admin_update" on public.reports for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- إنشاء مدير (يتم مرة واحدة يدوياً بعد إنشاء حسابك) ----------
-- 1) سجّل حساباً عادياً من التطبيق بالبريد الذي تريده.
-- 2) ثم نفّذ السطر التالي بعد استبدال البريد:
--
-- update public.profiles set role = 'admin'
-- where id = (select id from auth.users where email = 'your-email@example.com');
