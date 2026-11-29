create function public.save_ronda_post(target uuid, lat double precision, lon double precision, meters integer, detected_zone text)
returns void language plpgsql security invoker set search_path='' as $$
declare post_name text;
begin
 if not public.manages_rt(target) then raise exception 'Akses ditolak'; end if;
 if detected_zone is null or detected_zone not in ('Asia/Jakarta','Asia/Makassar','Asia/Jayapura') then
   raise exception 'Zona waktu pos belum dikenali.'; end if;
 update public.communities set zone=coalesce(public.ronda_zone_at(lat,lon),detected_zone) where id=target returning name into strict post_name;
 insert into public.post_locations(rt_id,post,latitude,longitude,radius_m) values(target,post_name,lat,lon,meters)
 on conflict(rt_id,post) do update set latitude=excluded.latitude,longitude=excluded.longitude,radius_m=excluded.radius_m;
end $$;

create function public.mark_walk_in_present(target uuid, member uuid, explanation text, expected_day date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare room public.communities; duty uuid; local_day date; existing public.attendance_changes;
begin
 if not public.manages_rt(target) then raise exception 'Akses ditolak'; end if;
 if coalesce(length(trim(explanation)),0) not between 1 and 500 then raise exception 'Isi alasan hingga 500 karakter.'; end if;
 select * into strict room from public.communities where id=target;
 local_day:=(now() at time zone room.zone)::date;
 if expected_day is distinct from local_day then raise exception 'Tanggal sudah berubah. Muat ulang rekap.'; end if;
 if not exists(select 1 from public.memberships where rt_id=target and user_id=member) then raise exception 'Warga tidak ditemukan di RT ini.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(target::text || ':' || member::text,0));
 select id into duty from public.shifts where rt_id=target and user_id=member
   and (attendance_day=local_day or (attendance_day is null and (starts_at at time zone room.zone)::date=local_day and starts_at<=now()))
   order by attendance_day nulls last,starts_at desc limit 1 for update;
 if duty is null then
   insert into public.shifts(rt_id,user_id,post,starts_at,ends_at,attendance_day)
   values(target,member,room.name,now(),now()+interval '2 minutes',local_day) returning id into duty;
 end if;
 select * into existing from public.attendance_changes where shift_id=duty order by id desc limit 1;
 if found then return jsonb_build_object('existing',true,'shift',duty); end if;
 perform public.record_attendance(target,duty,true,explanation,null);
 return jsonb_build_object('existing',false,'shift',duty);
end $$;

create function public.invitation_intro(code uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('room',c.name,'name',i.invited_name,'ending',right(i.whatsapp,4))
 from public.invites i join public.communities c on c.id=i.rt_id
 where i.token=code and i.whatsapp is not null and i.expires_at>now()
 and not exists(select 1 from ronda_private.join_requests r where r.token=i.token and r.submitted)
$$;

-- Only the signed registration service can insert drafts. Resolve the original number
-- here so an unauthenticated invitation preview only ever needs the last four digits.
create function ronda_private.fill_invited_phone() returns trigger language plpgsql set search_path='' as $$
begin
 if new.whatsapp is null then
   select i.whatsapp into strict new.whatsapp from public.invites i where i.token=new.token and i.expires_at>now();
 end if;
 return new;
end $$;
create trigger fill_invited_phone before insert on ronda_private.join_drafts for each row execute function ronda_private.fill_invited_phone();
revoke all on function ronda_private.fill_invited_phone(), public.save_ronda_post(uuid,double precision,double precision,integer,text), public.mark_walk_in_present(uuid,uuid,text,date), public.invitation_intro(uuid) from public,anon,authenticated;
grant execute on function public.save_ronda_post(uuid,double precision,double precision,integer,text), public.mark_walk_in_present(uuid,uuid,text,date) to authenticated;
grant execute on function public.invitation_intro(uuid) to anon,authenticated;

create function public.my_attendance_today(target uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('row',(
   select jsonb_build_object('id',s.id,'post',s.post,'recorded_at',a.recorded_at,
     'starts_at',s.starts_at,'status',case when a.method='face' then 'Hadir (wajah dan lokasi)'
                                   when a.present then 'Hadir manual' else 'Tidak hadir' end)
   from public.shifts s join public.memberships m using(rt_id,user_id)
   join public.communities c on c.id=m.rt_id
   cross join lateral (select present,method,recorded_at from public.attendance_changes
     where shift_id=s.id order by id desc limit 1) a
   where m.rt_id=target and m.user_id=auth.uid()
   and coalesce(s.attendance_day,(s.starts_at at time zone c.zone)::date)=(now() at time zone c.zone)::date
   order by a.present desc,a.recorded_at desc limit 1
 ))
$$;
revoke all on function public.my_attendance_today(uuid) from public,anon,authenticated;
grant execute on function public.my_attendance_today(uuid) to authenticated;
