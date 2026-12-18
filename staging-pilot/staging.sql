-- DAP8 staging pilot. Provision members via administrative SQL only.
begin;
create table public.staging_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 duty text not null check(duty in ('picker','solver','driver'))
);
create table public.staging_plan (
 shift_day date not null default (now() at time zone 'Europe/Vienna')::date,
 wave smallint not null check(wave between 1 and 8),
 route text not null check(route ~ '^A[1-9][0-9]{0,2}$'),
 home text not null check(home ~ '^[ABCDEG]([1-9]|1[0-9]|2[0-4])$'),
 carts smallint not null check(carts between 1 and 3),
 primary key(shift_day,wave,route),unique(shift_day,wave,home)
);
alter table public.staging_plan enable row level security;
revoke all on public.staging_plan from public,anon,authenticated;
grant select,insert on public.staging_plan to authenticated;
create policy read_today on public.staging_plan for select to authenticated using(
 shift_day=(now() at time zone 'Europe/Vienna')::date and exists(select from public.staging_members where user_id=auth.uid()));
create policy solver_import on public.staging_plan for insert to authenticated with check(
 shift_day=(now() at time zone 'Europe/Vienna')::date and exists(select from public.staging_members where user_id=auth.uid() and duty='solver'));
alter publication supabase_realtime add table public.staging_plan;
create table public.staging_carts (
 shift_day date not null default (now() at time zone 'Europe/Vienna')::date,
 wave smallint not null check(wave between 1 and 8),
 route text not null check(route ~ '^A[1-9][0-9]{0,2}$'),
 cart_no smallint not null check(cart_no between 1 and 3),
 card text not null check(length(trim(card)) between 1 and 512),
 picker uuid not null default auth.uid(),
 status text not null default 'waiting' check(status in ('waiting','picking','staged','verified','collected')),
 stage text check(stage ~ '^[ABCDEG]([1-9]|1[0-9]|2[0-4])$'),
 slot smallint check(slot between 1 and 3),
 queued_at timestamptz not null default clock_timestamp(),
 primary key(shift_day,wave,route,cart_no),
 check((status='waiting' and stage is null and slot is null) or
       (status<>'waiting' and stage is not null and slot is not null))
);
create unique index staging_live_slot on public.staging_carts(shift_day,stage,slot) where status<>'collected';
create unique index staging_live_card on public.staging_carts(shift_day,card) where status<>'collected';
alter table public.staging_members enable row level security;
alter table public.staging_carts enable row level security;
revoke all on public.staging_members,public.staging_carts from public,anon,authenticated;
grant select on public.staging_members,public.staging_carts to authenticated;
create policy staging_self on public.staging_members for select to authenticated using(user_id=auth.uid());
create policy staging_today on public.staging_carts for select to authenticated using(
 shift_day=(now() at time zone 'Europe/Vienna')::date and exists(select from public.staging_members where user_id=auth.uid()));
create function public.staging_action(op text, w int, r text, n int, barcode text, floor_code text, position_no int)
returns public.staging_carts language plpgsql security definer set search_path='' as $$
declare
 role_name text; assigned text; backup text;
 d date:=(now() at time zone 'Europe/Vienna')::date;
 rec public.staging_carts;
begin
 select duty into strict role_name from public.staging_members where user_id=auth.uid();
 perform pg_advisory_xact_lock(981042,d-date '2020-01-01');
 if op='reserve' and role_name='picker' then
  select home into strict assigned from public.staging_plan where shift_day=d and wave=w and route=r and n between 1 and carts;
  backup:=translate(left(assigned,1),'ABCDEG','GEDDEG');
  with zones as (
    select left(home,1) z from public.staging_plan where shift_day=d
    union select backup
  ), candidates as (
    select z,j,z||j code,p from zones cross join generate_series(1,24) j cross join generate_series(1,3) p
  )
  select code,p into floor_code,position_no from candidates
   where not exists(select from public.staging_carts c where c.shift_day=d and c.status<>'collected' and c.stage=code and c.slot=p)
   order by case when code=assigned and p=n then 0 when code=assigned then 1 when z=backup then 2 else 3 end,
   exists(select from public.staging_carts c where c.shift_day=d and c.wave=w and c.route=r and c.stage=code and c.status<>'collected') desc,
   j desc,z,p desc limit 1;
  insert into public.staging_carts(wave,route,cart_no,card,stage,slot,status)
  values(w,r,n,barcode,floor_code,position_no,case when floor_code is null then 'waiting' else 'picking' end)
  returning * into rec;
  return rec;
 end if;
 select * into strict rec from public.staging_carts
 where shift_day=d and wave=w and route=r and cart_no=n and card=barcode for update;
 if op='park' and role_name='picker' and rec.picker=auth.uid() and rec.status='picking'
 and rec.stage=floor_code and rec.slot=position_no then rec.status:='staged';
 elsif op='verify' and role_name='solver' and rec.status='staged'
 and rec.stage=floor_code and rec.slot=position_no then rec.status:='verified';
 elsif op='collect' and role_name='driver' and rec.status='verified'
 and rec.stage=floor_code and rec.slot=position_no
 and (now() at time zone 'Europe/Vienna')::time >= time '10:00'+w*interval '20 minutes' then rec.status:='collected';
 else raise exception 'Action unavailable'; end if;
 update public.staging_carts set status=rec.status where shift_day=d and wave=w and route=r and cart_no=n;
 if rec.status='collected' then
  update public.staging_carts set status='picking',stage=rec.stage,slot=rec.slot
  where (shift_day,wave,route,cart_no) in (
   select shift_day,wave,route,cart_no from public.staging_carts where shift_day=d and status='waiting'
   order by queued_at,wave,route,cart_no limit 1 for update skip locked);
 end if;
 return rec;
end $$;
revoke all on function public.staging_action(text,int,text,int,text,text,int) from public,anon;
grant execute on function public.staging_action(text,int,text,int,text,text,int) to authenticated;
alter publication supabase_realtime add table public.staging_carts;
commit;
