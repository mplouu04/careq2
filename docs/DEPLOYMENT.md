# Protected testing deployment

Use a dedicated Supabase PostgreSQL project and a protected Vercel deployment. Admit only authorized testers and use fictional patient data. Keep deployment protection enabled and set the application origin to the exact protected HTTPS URL. Use [.env.example](../.env.example) as a reference and keep the service-role key, patient token pepper, and cron secret server-side.

The repository disables Vercel Git auto-deployments for `clean-foundation`. Verify the connected Vercel project's root and any separate deployment workflows before pushing. Use a manual protected deployment only after owner authorization.

## Initialize an empty Supabase project

1. Verify the new project reference and database identity against the testing project. Review the active chain in [MIGRATIONS.md](../supabase/MIGRATIONS.md).
2. List pending migrations for that verified target, review the forward-only migration plan and apply the reviewed chain without seeds. Confirm the migration ledger and check that operational tables are empty.
3. Review the essential reference services and rooms installed by the migrations. Apply only owner-approved clinic branding, hours, services, rooms and other essential settings. Create dedicated test staff in Auth and link their profiles to the assigned roles.

Keep development backups, Auth exports, and disposable fixtures outside the hosted initialization process.

## Configure email OTP

Enable Supabase email Auth and use its default email delivery for authorized project team recipients. Update the Magic Link and Confirm signup email templates to display `{{ .Token }}` so testers receive a code. Use six digits, a ten-minute expiry, the exact Vercel Site URL and narrowly scoped redirects. Keep custom SMTP and Resend unset. Supabase applies recipient restrictions and rate limits to its built-in sender.

After the owner authorizes deployment, verify delivery and sign-in using authorized test accounts. Exercise first-time and returning patient verification, an expired or reused OTP, role separation, and the empty booking and queue states before expanding access.
