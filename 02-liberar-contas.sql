-- Substitua o e-mail de exemplo pelos e-mails das contas já cadastradas
-- no projeto Supabase do Emissor. Dentro do IN, separe os e-mails por vírgula.
insert into public.adiantamentos_lote_acessos (user_id)
select id
from auth.users
where lower(email) in ('substitua-pelo-email-do-dp@example.invalid')
on conflict (user_id) do nothing;

-- Confira quais contas estão liberadas.
select u.email
from public.adiantamentos_lote_acessos as a
join auth.users as u on u.id = a.user_id
order by u.email;
