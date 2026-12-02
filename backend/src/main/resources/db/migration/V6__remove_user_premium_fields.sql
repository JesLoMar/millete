-- Elimina los campos premium que ya no utiliza el modelo de usuario.
ALTER TABLE public.users
    DROP COLUMN is_premium,
    DROP COLUMN license,
    DROP COLUMN premium_tier;
