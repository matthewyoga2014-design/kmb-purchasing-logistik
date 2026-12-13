-- Monitoring Tools & Consumable (app_id = 'tools')
-- Semua akses lewat fungsi RPC (security definer). Tabel ber-RLS tanpa policy,
-- jadi tidak bisa dibaca/ditulis langsung dari browser.

-- 1) daftarkan app 'tools' di sistem akses portal
alter table public.app_access_roles drop constraint if exists app_access_roles_app_id_check;
alter table public.app_access_roles add constraint app_access_roles_app_id_check
  check (app_id = any (array['kmb','kta-tra','apd','mbj','bupr-ampah','unit-monitoring','notulensi','psikotest','rekondisi','tools']));
alter table public.monitoring_guest_links drop constraint if exists monitoring_guest_links_app_id_check;
alter table public.monitoring_guest_links add constraint monitoring_guest_links_app_id_check
  check (app_id = any (array['kta-tra','bupr-ampah','mbj','kmb','apd','unit-monitoring','notulensi','rekondisi','tools']));

create or replace function public.kta_my_apps()
 returns table(app_id text, role text) language sql stable security definer set search_path to 'public' as $$
  select x.a, public.kta_member_role(x.a) from unnest(array['kta-tra','bupr-ampah','mbj','kmb','apd','unit-monitoring','notulensi','psikotest','rekondisi','tools']) x(a)
  where public.kta_member_role(x.a) <> ''; $$;

-- 2) tabel
create table if not exists public.tc_sites (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  sort int not null default 0,
  pic text,
  created_at timestamptz not null default now()
);
create table if not exists public.tc_tools (
  id uuid primary key default gen_random_uuid(),
  site_id text not null references public.tc_sites(id) on delete cascade,
  no int,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  type text not null default 'Lain-lain',
  alloc text not null default '-',
  spec text,
  qty_plan numeric not null default 0 check (qty_plan >= 0),
  qty_actual numeric not null default 0 check (qty_actual >= 0),
  status text not null default 'Open' check (status in ('Open','Delivery','Close')),
  eta date,
  remarks text,
  updated_at timestamptz not null default now(),
  updated_by text
);
create index if not exists tc_tools_site on public.tc_tools(site_id);
create table if not exists public.tc_cons (
  id uuid primary key default gen_random_uuid(),
  site_id text not null references public.tc_sites(id) on delete cascade,
  location text not null default 'Gudang' check (location in ('WS','Gudang')),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  category text not null default 'Lain-lain',
  unit text not null default 'pcs',
  qty numeric not null default 0 check (qty >= 0),
  min_qty numeric check (min_qty is null or min_qty >= 0),
  remarks text,
  opname_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by text
);
create index if not exists tc_cons_site on public.tc_cons(site_id);
create table if not exists public.tc_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text,
  site_id text,
  kind text,          -- tool | cons | opname | site
  item text,
  action text,
  detail jsonb
);
create index if not exists tc_log_site_at on public.tc_log(site_id, at desc);

alter table public.tc_sites enable row level security;
alter table public.tc_tools enable row level security;
alter table public.tc_cons enable row level security;
alter table public.tc_log enable row level security;
revoke all on public.tc_sites, public.tc_tools, public.tc_cons, public.tc_log from anon, authenticated;

-- 3) konteks akses: login (owner/editor/viewer) atau link tanpa login per jobsite
create or replace function public.tc_ctx(p_token text, p_by text default null,
  out o_role text, out o_actor text, out o_sites text[], out o_guest boolean)
 language plpgsql stable security definer set search_path to 'public' as $$
declare em text := lower(coalesce(auth.jwt()->>'email','')); g record;
begin
  o_guest := false; o_sites := null; o_role := null;
  if em <> '' then
    o_role := nullif(public.kta_member_role('tools'), ''); o_actor := em;
  end if;
  if o_role is null and coalesce(p_token,'') <> '' then
    select * into g from public.monitoring_guest_links
      where token = p_token and app_id = 'tools' and not revoked and expires_at > now() limit 1;
    if found then
      o_role := g.access_role; o_guest := true; o_sites := g.scope;
      o_actor := coalesce(nullif(left(btrim(coalesce(p_by,'')),60),''), g.holder, 'Tamu') || ' (link)';
    end if;
  end if;
  if o_role is null then raise exception 'Tidak punya akses ke Monitoring Tools & Consumable' using errcode = '42501'; end if;
end $$;

-- 4) baca semua data yang boleh dilihat
create or replace function public.tc_read(p_token text default null)
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare c record;
begin
  select * into c from public.tc_ctx(p_token);
  return jsonb_build_object(
    'role', c.o_role, 'guest', c.o_guest, 'actor', c.o_actor, 'scope', to_jsonb(c.o_sites),
    'sites', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort, s.name) from public.tc_sites s
                       where c.o_sites is null or s.id = any(c.o_sites)), '[]'),
    'tools', coalesce((select jsonb_agg(to_jsonb(t) order by t.site_id, t.no nulls last, t.name) from public.tc_tools t
                       where c.o_sites is null or t.site_id = any(c.o_sites)), '[]'),
    'cons',  coalesce((select jsonb_agg(to_jsonb(k) order by k.site_id, k.location, k.name) from public.tc_cons k
                       where c.o_sites is null or k.site_id = any(c.o_sites)), '[]'),
    'last',  coalesce((select jsonb_object_agg(site_id, at) from (select site_id, max(at) at from public.tc_log
                       where site_id is not null and action <> 'Data awal' group by site_id) l
                       where c.o_sites is null or l.site_id = any(c.o_sites)), '{}'),
    'server_time', now());
end $$;

-- 5) simpan tools
create or replace function public.tc_save_tool(p_token text, p_row jsonb, p_by text default null)
 returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare c record; o public.tc_tools; n public.tc_tools; v_id uuid := nullif(p_row->>'id','')::uuid;
  st text; d jsonb := '{}'; k text;
begin
  select * into c from public.tc_ctx(p_token, p_by);
  if c.o_role not in ('owner','editor') then raise exception 'Akses hanya lihat'; end if;
  if v_id is not null then select * into o from public.tc_tools where id = v_id for update;
    if not found then raise exception 'Tools tidak ditemukan (mungkin sudah dihapus)'; end if; end if;
  if c.o_guest then
    if o.id is null then raise exception 'Link jobsite hanya bisa mengupdate tools yang sudah ada'; end if;
    if not (c.o_sites is null or o.site_id = any(c.o_sites)) then raise exception 'Bukan jobsite link ini'; end if;
    n := o;
    n.qty_actual := coalesce((p_row->>'qty_actual')::numeric, o.qty_actual);
    n.status := coalesce(nullif(p_row->>'status',''), o.status);
    n.eta := case when p_row ? 'eta' then nullif(p_row->>'eta','')::date else o.eta end;
    n.remarks := case when p_row ? 'remarks' then nullif(left(p_row->>'remarks',500),'') else o.remarks end;
  else
    n := o;
    n.id := coalesce(v_id, gen_random_uuid());
    n.site_id := coalesce(nullif(p_row->>'site_id',''), o.site_id);
    n.no := case when p_row ? 'no' then nullif(p_row->>'no','')::int else o.no end;
    n.name := btrim(coalesce(p_row->>'name', o.name));
    n.type := coalesce(nullif(btrim(p_row->>'type'),''), o.type, 'Lain-lain');
    n.alloc := coalesce(nullif(btrim(p_row->>'alloc'),''), o.alloc, '-');
    n.spec := case when p_row ? 'spec' then nullif(btrim(p_row->>'spec'),'') else o.spec end;
    n.qty_plan := coalesce((p_row->>'qty_plan')::numeric, o.qty_plan, 0);
    n.qty_actual := coalesce((p_row->>'qty_actual')::numeric, o.qty_actual, 0);
    n.status := coalesce(nullif(p_row->>'status',''), o.status, 'Open');
    n.eta := case when p_row ? 'eta' then nullif(p_row->>'eta','')::date else o.eta end;
    n.remarks := case when p_row ? 'remarks' then nullif(left(p_row->>'remarks',500),'') else o.remarks end;
  end if;
  if not (c.o_sites is null or n.site_id = any(c.o_sites)) then raise exception 'Bukan jobsite link ini'; end if;
  -- status otomatis: aktual >= plan -> Close; turun di bawah plan -> tidak boleh Close
  if n.qty_plan > 0 and n.qty_actual >= n.qty_plan then n.status := 'Close';
  elsif n.status = 'Close' then n.status := 'Open'; end if;
  if n.status <> 'Delivery' then n.eta := null; end if;
  n.updated_at := now(); n.updated_by := c.o_actor;
  if o.id is null then
    insert into public.tc_tools values (n.*) returning * into n;
    d := jsonb_build_object('qty_plan', n.qty_plan, 'qty_actual', n.qty_actual);
  else
    update public.tc_tools set site_id=n.site_id, no=n.no, name=n.name, type=n.type, alloc=n.alloc, spec=n.spec,
      qty_plan=n.qty_plan, qty_actual=n.qty_actual, status=n.status, eta=n.eta, remarks=n.remarks,
      updated_at=n.updated_at, updated_by=n.updated_by where id=n.id returning * into n;
    foreach k in array array['name','type','alloc','spec','qty_plan','qty_actual','status','eta','remarks'] loop
      if (to_jsonb(o)->k) is distinct from (to_jsonb(n)->k) then
        d := d || jsonb_build_object(k, jsonb_build_array(to_jsonb(o)->k, to_jsonb(n)->k)); end if;
    end loop;
    if d = '{}' then return to_jsonb(n); end if;
  end if;
  insert into public.tc_log(actor, site_id, kind, item, action, detail)
    values (c.o_actor, n.site_id, 'tool', n.name, case when o.id is null then 'Tambah tools' else 'Update tools' end, d);
  return to_jsonb(n);
end $$;

-- 6) simpan consumable (link jobsite boleh menambah item baru di site-nya)
create or replace function public.tc_save_cons(p_token text, p_row jsonb, p_by text default null)
 returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare c record; o public.tc_cons; n public.tc_cons; v_id uuid := nullif(p_row->>'id','')::uuid; d jsonb := '{}'; k text;
begin
  select * into c from public.tc_ctx(p_token, p_by);
  if c.o_role not in ('owner','editor') then raise exception 'Akses hanya lihat'; end if;
  if v_id is not null then select * into o from public.tc_cons where id = v_id for update;
    if not found then raise exception 'Item tidak ditemukan (mungkin sudah dihapus)'; end if;
    if not (c.o_sites is null or o.site_id = any(c.o_sites)) then raise exception 'Bukan jobsite link ini'; end if; end if;
  n := o;
  n.id := coalesce(v_id, gen_random_uuid());
  n.site_id := coalesce(o.site_id, nullif(p_row->>'site_id',''));
  n.location := coalesce(nullif(p_row->>'location',''), o.location, 'Gudang');
  n.name := btrim(coalesce(p_row->>'name', o.name));
  n.category := coalesce(nullif(btrim(p_row->>'category'),''), o.category, 'Lain-lain');
  n.unit := coalesce(nullif(btrim(p_row->>'unit'),''), o.unit, 'pcs');
  n.qty := coalesce((p_row->>'qty')::numeric, o.qty, 0);
  n.min_qty := case when p_row ? 'min_qty' then nullif(p_row->>'min_qty','')::numeric else o.min_qty end;
  n.remarks := case when p_row ? 'remarks' then nullif(left(p_row->>'remarks',500),'') else o.remarks end;
  n.opname_at := case when o.id is null or (o.qty is distinct from n.qty) then now() else o.opname_at end;
  n.updated_at := now(); n.updated_by := c.o_actor;
  if n.site_id is null or not (c.o_sites is null or n.site_id = any(c.o_sites)) then raise exception 'Jobsite tidak valid'; end if;
  if o.id is null then insert into public.tc_cons values (n.*) returning * into n;
    d := jsonb_build_object('qty', n.qty, 'unit', n.unit, 'location', n.location);
  else
    update public.tc_cons set location=n.location, name=n.name, category=n.category, unit=n.unit, qty=n.qty,
      min_qty=n.min_qty, remarks=n.remarks, opname_at=n.opname_at, updated_at=n.updated_at, updated_by=n.updated_by
      where id=n.id returning * into n;
    foreach k in array array['location','name','category','unit','qty','min_qty','remarks'] loop
      if (to_jsonb(o)->k) is distinct from (to_jsonb(n)->k) then
        d := d || jsonb_build_object(k, jsonb_build_array(to_jsonb(o)->k, to_jsonb(n)->k)); end if;
    end loop;
    if d = '{}' then return to_jsonb(n); end if;
  end if;
  insert into public.tc_log(actor, site_id, kind, item, action, detail)
    values (c.o_actor, n.site_id, 'cons', n.name || ' (' || n.location || ')', case when o.id is null then 'Tambah consumable' else 'Update consumable' end, d);
  return to_jsonb(n);
end $$;

-- 7) stock opname: sisa stok banyak item sekaligus untuk satu jobsite + lokasi
create or replace function public.tc_opname(p_token text, p_site text, p_loc text, p_rows jsonb, p_by text default null)
 returns int language plpgsql security definer set search_path to 'public' as $$
declare c record; r jsonb; o public.tc_cons; cnt int := 0; chg jsonb := '[]';
begin
  select * into c from public.tc_ctx(p_token, p_by);
  if c.o_role not in ('owner','editor') then raise exception 'Akses hanya lihat'; end if;
  if not (c.o_sites is null or p_site = any(c.o_sites)) then raise exception 'Bukan jobsite link ini'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Data opname tidak valid'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    select * into o from public.tc_cons where id = (r->>'id')::uuid and site_id = p_site and location = p_loc for update;
    if not found then continue; end if;
    if (r->>'qty') is null or (r->>'qty')::numeric < 0 then continue; end if;
    if o.qty is distinct from (r->>'qty')::numeric then
      chg := chg || jsonb_build_array(jsonb_build_array(o.name, o.qty, (r->>'qty')::numeric, o.unit)); end if;
    update public.tc_cons set qty = (r->>'qty')::numeric, opname_at = now(), updated_at = now(), updated_by = c.o_actor where id = o.id;
    cnt := cnt + 1;
  end loop;
  insert into public.tc_log(actor, site_id, kind, item, action, detail)
    values (c.o_actor, p_site, 'opname', p_loc, 'Stock opname ' || p_loc, jsonb_build_object('items', cnt, 'changes', chg));
  return cnt;
end $$;

-- 8) hapus (hanya akun login Pemilik/Editor)
create or replace function public.tc_delete(p_token text, p_kind text, p_id uuid)
 returns void language plpgsql security definer set search_path to 'public' as $$
declare c record; nm text; st text;
begin
  select * into c from public.tc_ctx(p_token);
  if c.o_guest or c.o_role not in ('owner','editor') then raise exception 'Hanya Pemilik/Editor yang bisa menghapus'; end if;
  if p_kind = 'tool' then delete from public.tc_tools where id = p_id returning name, site_id into nm, st;
  elsif p_kind = 'cons' then delete from public.tc_cons where id = p_id returning name || ' (' || location || ')', site_id into nm, st;
  else raise exception 'Jenis tidak valid'; end if;
  if nm is not null then insert into public.tc_log(actor, site_id, kind, item, action) values (c.o_actor, st, p_kind, nm, 'Hapus'); end if;
end $$;

-- 9) jobsite (hanya Pemilik)
create or replace function public.tc_save_site(p_token text, p_row jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare c record; n public.tc_sites;
begin
  select * into c from public.tc_ctx(p_token);
  if c.o_guest or c.o_role <> 'owner' then raise exception 'Hanya Pemilik'; end if;
  insert into public.tc_sites(id, name, sort, pic) values (p_row->>'id', btrim(p_row->>'name'), coalesce((p_row->>'sort')::int,0), nullif(btrim(p_row->>'pic'),''))
    on conflict (id) do update set name = excluded.name, sort = excluded.sort, pic = excluded.pic returning * into n;
  return to_jsonb(n);
end $$;
create or replace function public.tc_delete_site(p_token text, p_id text)
 returns void language plpgsql security definer set search_path to 'public' as $$
declare c record;
begin
  select * into c from public.tc_ctx(p_token);
  if c.o_guest or c.o_role <> 'owner' then raise exception 'Hanya Pemilik'; end if;
  delete from public.tc_sites where id = p_id;
end $$;

-- 10) riwayat
create or replace function public.tc_log_list(p_token text, p_site text default null, p_limit int default 200)
 returns setof public.tc_log language plpgsql stable security definer set search_path to 'public' as $$
declare c record;
begin
  select * into c from public.tc_ctx(p_token);
  return query select * from public.tc_log l
    where (p_site is null or l.site_id = p_site) and (c.o_sites is null or l.site_id = any(c.o_sites))
    order by l.at desc limit least(greatest(coalesce(p_limit,200),1),1000);
end $$;

-- 11) daftar link tanpa login (Pemilik), termasuk jobsite-nya
create or replace function public.tc_links()
 returns table(token text, access_role text, scope text[], holder text, created_at timestamptz, expires_at timestamptz, revoked boolean)
 language plpgsql stable security definer set search_path to 'public' as $$
begin
  if public.kta_member_role('tools') <> 'owner' then raise exception 'Hanya Pemilik'; end if;
  return query select g.token, g.access_role, g.scope, g.holder, g.created_at, g.expires_at, g.revoked
    from public.monitoring_guest_links g where g.app_id = 'tools' order by g.created_at desc limit 200;
end $$;
-- perpanjang link 30 hari lagi (Pemilik)
create or replace function public.tc_link_extend(p_token text)
 returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare v timestamptz;
begin
  if public.kta_member_role('tools') <> 'owner' then raise exception 'Hanya Pemilik'; end if;
  update public.monitoring_guest_links set expires_at = greatest(expires_at, now()) + interval '30 days'
    where token = p_token and app_id = 'tools' and not revoked returning expires_at into v;
  return v;
end $$;

revoke all on function public.tc_ctx(text,text) from public;
grant execute on function public.tc_read(text), public.tc_save_tool(text,jsonb,text), public.tc_save_cons(text,jsonb,text),
  public.tc_opname(text,text,text,jsonb,text), public.tc_delete(text,text,uuid), public.tc_save_site(text,jsonb),
  public.tc_delete_site(text,text), public.tc_log_list(text,text,int) to anon, authenticated;
grant execute on function public.tc_links(), public.tc_link_extend(text) to authenticated;

-- 12) Riwayat Tools & Consumable ikut masuk ke web Aktivitas portal (kta_activity_log, app = 'tools')
--     Diterapkan sebagai migration "tools_log_to_activity": fungsi tc_activity_label, tc_activity_row,
--     trigger tc_log_to_activity (after insert on tc_log) + salinan riwayat lama.
