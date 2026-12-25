-- Initial setup for a NEW database only. Never commit your supervisor code.
-- Set mif.setup_key to a unique random secret in the current SQL session before running this file.
-- The live installation already has its own private verifier.
create schema mif_private;
revoke all on schema mif_private from public,anon,authenticated;
create table mif_private.access_key(singleton boolean primary key check(singleton), verifier text not null);
insert into mif_private.access_key values(true,encode(sha256(convert_to(current_setting('mif.setup_key'),'UTF8')),'hex'));
create table mif_private.items(id text primary key check(id ~ '^AT[0-9]+$'), confirmed boolean not null default false);
alter table mif_private.access_key enable row level security;
alter table mif_private.items enable row level security;
revoke all on all tables in schema mif_private from public,anon,authenticated;
create table public.mif_counts(singleton boolean primary key check(singleton),batch bigint not null default 0,revision bigint not null default 0,total int not null default 0,found int not null default 0);
insert into public.mif_counts(singleton) values(true);
alter table public.mif_counts enable row level security;
revoke all on public.mif_counts from public,anon,authenticated;
grant select on public.mif_counts to anon,authenticated;
create policy mif_counts_read on public.mif_counts for select to anon,authenticated using(true);
alter publication supabase_realtime add table public.mif_counts;
create function mif_private.run(op text, passcode text, codes text[], expected bigint, token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s public.mif_counts%rowtype; answer jsonb:='{}'; n int; f int;
begin
 if op in ('admin','append','replace') and not exists(select 1 from mif_private.access_key where verifier=encode(sha256(convert_to(passcode,'UTF8')),'hex')) then raise exception 'Access denied'; end if;
 if op in ('confirm','append','replace') then select * into s from public.mif_counts for update;
 else select * into s from public.mif_counts for share; end if;
 if op in ('append','replace') then
  if expected is distinct from s.revision then raise exception 'List changed'; end if;
  if codes is null or exists(select from unnest(codes) x where x is null or x !~ '^AT[0-9]+$') then raise exception 'Invalid tracking ID'; end if;
  if op='replace' then delete from mif_private.items; end if;
  insert into mif_private.items(id) select distinct unnest(codes) on conflict do nothing;
  select count(*),count(*) filter(where confirmed) into n,f from mif_private.items;
  update public.mif_counts set batch=batch+case when op='replace' then 1 else 0 end, revision=revision+1,total=n,found=f returning * into s;
 elsif op='admin' then
  select jsonb_build_object('ids',coalesce(jsonb_agg(id order by id),'[]')) into answer from mif_private.items;
 elsif op='confirm' then
  if expected is distinct from s.batch then raise exception 'List changed'; end if;
  update mif_private.items set confirmed=true where id=token and not confirmed;
  if found then update public.mif_counts set found=mif_counts.found+1,revision=revision+1 returning * into s;
  elsif not exists(select from mif_private.items where id=token) then raise exception 'Not listed';end if;
 elsif op='lookup' then
  select count(*),count(*) filter(where confirmed) into n,f from mif_private.items
  where case when token ~ '^[0-9]{4}$' then right(id,4)=token else encode(sha256(convert_to(id,'UTF8')),'hex')=token end;
  answer=jsonb_build_object('matches',n,'confirmed',f);
 elsif op is distinct from 'status' then raise exception 'Unknown operation'; end if;
 return answer || to_jsonb(s);
end $$;
create function public.mif_api(op text,passcode text default null,codes text[] default null,expected bigint default null,token text default null)
returns jsonb language sql security invoker set search_path='' as $$select mif_private.run(op,passcode,codes,expected,token)$$;
revoke all on function mif_private.run(text,text,text[],bigint,text),public.mif_api(text,text,text[],bigint,text) from public,anon,authenticated;
grant usage on schema mif_private to anon,authenticated;
grant execute on function mif_private.run(text,text,text[],bigint,text),public.mif_api(text,text,text[],bigint,text) to anon,authenticated;