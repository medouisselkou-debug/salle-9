-- =====================================================
-- القاعة 9 | النخبة — Supabase schema + security (RLS)
-- شغّله كاملاً في: Supabase > SQL Editor
-- =====================================================

-- 1) غيّر هذين البريدين إلى بريدي المسؤولَين (حرفياً كما سيسجلان به)
create table if not exists public.admin_emails (email text primary key);
alter table public.admin_emails enable row level security;  -- بلا سياسات = لا وصول من المتصفح

create or replace function public.limit_admins() returns trigger
language plpgsql as $$
begin
  new.email := lower(trim(new.email));
  if (select count(*) from public.admin_emails) >= 2 then
    raise exception 'مسموح بمسؤولَين اثنين فقط';
  end if;
  return new;
end $$;
drop trigger if exists trg_limit_admins on public.admin_emails;
create trigger trg_limit_admins before insert on public.admin_emails
  for each row execute function public.limit_admins();

insert into public.admin_emails(email) values
  ('medouisselkou@gmail.com'),
  ('medoumedou92@gmail.com')
on conflict do nothing;

-- 2) الجداول
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  role text not null default 'student' check (role in ('student','admin')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.subjects (
  id bigint generated always as identity primary key,
  name text not null unique check (char_length(name) between 2 and 60),
  created_at timestamptz not null default now()
);

create table if not exists public.lessons (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 3 and 150),
  description text check (char_length(description) <= 1000),
  subject_id bigint not null references public.subjects(id) on delete restrict,
  file_path text not null unique,
  file_type text not null check (file_type in ('pdf','jpg','png')),
  file_size int not null check (file_size <= 10485760),
  uploader_id uuid not null references auth.users(id) on delete cascade,
  uploader_name text not null default '',
  status text not null default 'pending' check (status in ('pending','published','rejected')),
  created_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists lessons_status_idx on public.lessons(status, created_at desc);
create index if not exists lessons_subject_idx on public.lessons(subject_id);

create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 3 and 120),
  body text not null check (char_length(body) <= 2000),
  author_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 3) دوال مساعدة
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active);
$$;
create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

-- 4) إنشاء الملف الشخصي تلقائياً: الدور يُحدَّد من قائمة المسؤولَين فقط
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, full_name, email, role)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data->>'full_name',''), 80),
    new.email,
    case when exists (select 1 from public.admin_emails where email = lower(new.email))
         then 'admin' else 'student' end
  );
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5) قفل الدور: لا يمكن تغييره من المتصفح أبداً (حتى من المسؤول)
create or replace function public.lock_profile_fields() returns trigger
language plpgsql as $$
begin
  if auth.uid() is not null then
    if new.role <> old.role or new.id <> old.id or new.email is distinct from old.email then
      raise exception 'غير مسموح بتغيير هذه الحقول';
    end if;
    if old.role = 'admin' and new.active = false then
      raise exception 'لا يمكن تعطيل حساب مسؤول';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_lock_profile on public.profiles;
create trigger trg_lock_profile before update on public.profiles
  for each row execute function public.lock_profile_fields();

-- 6) سياسات الأمان (RLS)
alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.lessons enable row level security;
alter table public.announcements enable row level security;

-- profiles
create policy "profiles_select" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy "profiles_admin_update" on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- subjects
create policy "subjects_select" on public.subjects for select to authenticated using (true);
create policy "subjects_admin_all" on public.subjects for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- announcements
create policy "ann_select" on public.announcements for select to authenticated using (true);
create policy "ann_admin_all" on public.announcements for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- lessons
create policy "lessons_select" on public.lessons for select to authenticated
  using (status = 'published' or uploader_id = auth.uid() or public.is_admin());
create policy "lessons_student_insert" on public.lessons for insert to authenticated
  with check (uploader_id = auth.uid() and status = 'pending' and published_at is null
              and public.is_active() and file_path like auth.uid()::text || '/%');
create policy "lessons_admin_all" on public.lessons for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 7) التخزين: مخزن خاص + حد الحجم + أنواع الملفات
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lessons','lessons', false, 10485760, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png'];

create policy "files_insert_own_folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'lessons' and (storage.foldername(name))[1] = auth.uid()::text and public.is_active());
create policy "files_select" on storage.objects for select to authenticated
  using (bucket_id = 'lessons' and (
    public.is_admin()
    or (storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.lessons l where l.file_path = name and l.status = 'published')));
create policy "files_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'lessons' and public.is_admin());

-- 8) مواد افتراضية (يمكن للمسؤول تعديلها لاحقاً)
insert into public.subjects(name) values
  ('الرياضيات'),('الفيزياء'),('العلوم الطبيعية'),('اللغة العربية'),('اللغة الفرنسية'),('اللغة الإنجليزية'),('التاريخ والجغرافيا'),('التربية الإسلامية')
on conflict do nothing;
