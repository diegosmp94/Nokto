alter table public.members add column presentation text not null default '' check (char_length(presentation)<=800);
-- Serialize a new offer with a concurrent award or closure.
create function private.mi_offer_open() returns trigger language plpgsql set search_path='' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id=new.job_id for update;
  if not found or j.status <> 'open' or j.owner_id=new.member_id or
    (j.recipient_id is not null and j.recipient_id<>new.member_id)
  then raise exception 'Demande indisponible' using errcode='P0001'; end if;
  return new;
end $$;
create trigger mi_offer_open before insert on public.offers for each row execute function private.mi_offer_open();

create function private.mi_job_update() returns trigger language plpgsql set search_path='' as $$
begin
  if new.status='assigned' then
    if old.status<>'open' or new.selected_price_cents is null or new.selected_option_id is null or
      not exists(select from public.offers o join public.members m on m.id=o.member_id
        where o.id=new.selected_offer and o.job_id=new.id and m.verified_at is not null and m.suspended_at is null
          and (m.kind='particulier' or m.professional_status='approved')
          and (m.trades::jsonb ? new.category))
    then raise exception 'Proposition indisponible' using errcode='P0001'; end if;
    insert into public.notifications(member_id,body)
      select member_id,case when id=new.selected_offer then 'Votre devis a été retenu pour ' else 'Un autre devis a été retenu pour ' end || new.title
      from public.offers where job_id=new.id;
  elsif new.status='completed' then
    if old.status<>'assigned' or new.selected_offer is null then raise exception 'Attribution requise'; end if;
    insert into public.notifications(member_id,body)
      select member_id,'Prestation terminée · ' || new.title from public.offers where id=new.selected_offer;
  elsif new.status='cancelled' then
    insert into public.notifications(member_id,body)
      select member_id,'Demande annulée · ' || new.title from public.offers where job_id=new.id;
  end if;
  return new;
end $$;
create trigger mi_job_update after update of status on public.jobs for each row when (old.status is distinct from new.status) execute function private.mi_job_update();
revoke all on function private.mi_offer_open(),private.mi_job_update() from public,anon,authenticated;

create function public.mi_history(p_member uuid,p_kind text,p_offset integer)
returns table(id uuid,kind text,title text,status text,created_at timestamptz)
language sql stable set search_path='' as $$
 select * from (
  select j.id,'demande'::text,j.title,j.status,j.created_at from public.jobs j
    where p_kind in ('','demande') and (j.owner_id=p_member or j.recipient_id=p_member)
  union all
  select o.id,'devis',j.title,
    case when j.selected_offer is not null and j.selected_offer<>o.id then 'declined' else j.status end,o.created_at
    from public.offers o join public.jobs j on j.id=o.job_id
    where p_kind in ('','devis') and (j.owner_id=p_member or o.member_id=p_member)
 ) activity order by created_at desc,id desc limit 51 offset p_offset;
$$;
revoke all on function public.mi_history(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.mi_history(uuid,text,integer) to service_role;
