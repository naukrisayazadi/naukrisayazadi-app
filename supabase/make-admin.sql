-- Run ONCE, after you have registered on your own website. Replace the email, then press Run.
update public.profiles set role = 'admin' where email = lower('YOUR-EMAIL@example.com') returning email, role;
