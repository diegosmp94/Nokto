alter table public.discovery_counts drop constraint discovery_counts_event_check,
  add constraint discovery_counts_event_check check (event in ('search','profile_view','favorite_add','home_view'));
create function public.mi_event(p_event text) returns void language sql set search_path='' as $$
  insert into public.discovery_counts(day,event,count) values ((now() at time zone 'UTC')::date,p_event,1)
  on conflict(day,event) do update set count=public.discovery_counts.count+1;
$$;

create function public.mi_admin_stats() returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'members',(select count(*) from public.members),
    'verified',(select count(*) from public.members where verified_at is not null),
    'suspended',(select count(*) from public.members where suspended_at is not null),
    'approved',(select count(*) from public.members where kind='professionnel' and professional_status='approved' and suspended_at is null),
    'pending',(select count(*) from public.members where kind='professionnel' and professional_status='pending' and verified_at is not null and suspended_at is null),
    'jobs',(select count(*) from public.jobs where status='open'),
    'tickets',(select count(*) from public.support_tickets where status='open'),
    'reports',(select count(*) from public.reports where resolved_at is null),
    'days',(select jsonb_agg(jsonb_build_object('day',d,
      'views',coalesce((select count from public.discovery_counts where day=d and event='home_view'),0),
      'searches',coalesce((select count from public.discovery_counts where day=d and event='search'),0),
      'profiles',coalesce((select count from public.discovery_counts where day=d and event='profile_view'),0),
      'members',(select count(*) from public.members where (created_at at time zone 'UTC')::date=d),
      'jobs',(select count(*) from public.jobs where (created_at at time zone 'UTC')::date=d),
      'offers',(select count(*) from public.offers where (created_at at time zone 'UTC')::date=d)
    ) order by d) from (select (now() at time zone 'UTC')::date-i as d from generate_series(0,29) as i) days)
  );
$$;

create function public.mi_admin_action(p_actor uuid,p_target uuid,p_action text,p_reason text)
returns boolean language plpgsql set search_path='' as $$
declare
  recipient uuid;
  notice text;
begin
  if not exists(select 1 from public.admin_members a join public.members m on a.member_id=m.id
    where m.id=p_actor and m.verified_at is not null and m.suspended_at is null) then return false; end if;
  if coalesce(length(trim(p_reason)),0) not between 10 and 500 then return false; end if;
  case
    when p_action in ('suspend','resume') then
      if p_actor=p_target or exists(select from public.admin_members where member_id=p_target) then return false; end if;
      update public.members set suspended_at=case when p_action='suspend' then now() else null end
        where id=p_target and (suspended_at is null)=(p_action='suspend');
    when p_action in ('approve-provider','reject-provider') then
      update public.members set professional_status=case when p_action='approve-provider' then 'approved' else 'rejected' end
        where id=p_target and kind='professionnel' and professional_status='pending' and verified_at is not null and suspended_at is null
        and (p_action='reject-provider' or jsonb_array_length(trades::jsonb) between 1 and 8)
        returning id into recipient;
      notice:=case when p_action='approve-provider' then 'Votre dossier professionnel a été validé.'
        else 'Votre dossier a été refusé. Motif : '||p_reason end;
    when p_action in ('hide-job','show-job') then
      update public.jobs set status=case when p_action='hide-job' then 'hidden' else 'open' end
        where id=p_target and status=case when p_action='hide-job' then 'open' else 'hidden' end
        returning owner_id into recipient;
      notice:=case when p_action='hide-job' then 'Votre demande a été masquée. ' else 'Votre demande est de nouveau visible. ' end||p_reason;
    when p_action in ('resolve','reopen-report') then
      update public.reports set resolved_at=case when p_action='resolve' then now() else null end
        where id=p_target and (resolved_at is null)=(p_action='resolve');
    when p_action in ('close-ticket','reopen-ticket') then
      update public.support_tickets set status=case when p_action='close-ticket' then 'closed' else 'open' end
        where id=p_target and status=case when p_action='close-ticket' then 'open' else 'closed' end;
    when p_action in ('hide-review','show-review') then
      update public.reviews set hidden=1-hidden where public_id=p_target and hidden=case when p_action='hide-review' then 0 else 1 end;
    else return false;
  end case;
  if not found then return false; end if;
  insert into public.admin_audit(admin_id,action,target_id,reason) values(p_actor,p_action,p_target::text,trim(p_reason));
  if recipient is not null then
    insert into public.notifications(member_id,body) values(recipient,left(notice,500));
  end if;
  return true;
end;
$$;
revoke all on function public.mi_admin_action(uuid,uuid,text,text),public.mi_admin_stats(),public.mi_event(text) from public,anon,authenticated;
grant execute on function public.mi_admin_action(uuid,uuid,text,text),public.mi_admin_stats(),public.mi_event(text) to service_role;
