-- Conserva el identificador, propietario, estado y fecha de cada sesión.
ALTER TABLE public.user_sessions
    DROP COLUMN channel,
    DROP COLUMN modified_at;
