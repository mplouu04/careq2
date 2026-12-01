ALTER TABLE clinic_booking_settings
  ADD COLUMN clinic_name text,
  ADD COLUMN clinic_email text,
  ADD COLUMN clinic_phone text,
  ADD COLUMN clinic_address text,
  ADD COLUMN clinic_logo_path text;

UPDATE clinic_booking_settings
SET clinic_name = 'Global Multispecialty Diagnostic Center',
    clinic_email = 'global.msdc.baguio@gmail.com',
    clinic_phone = '0939 287 4384'
WHERE id = 1 AND clinic_name IS NULL;
