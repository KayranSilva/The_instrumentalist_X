-- Exercícios de acordes: lesson_exercises passa a ter um tipo (notes, chords_free,
-- chords_song) e um gabarito de acordes em jsonb. Para acordes, notes fica nulo e
-- o áudio de referência é opcional. As políticas de RLS não mudam.

alter table public.lesson_exercises
  add column kind text not null default 'notes' check (kind in ('notes', 'chords_free', 'chords_song')),
  add column chords jsonb;

alter table public.lesson_exercises drop constraint lesson_exercises_notes_check;
alter table public.lesson_exercises alter column notes drop not null;

alter table public.lesson_exercises
  add constraint lesson_exercises_notes_check
  check (notes is null or (jsonb_typeof(notes) = 'array' and jsonb_array_length(notes) between 1 and 200));

alter table public.lesson_exercises
  add constraint lesson_exercises_kind_payload_check
  check (
    (kind = 'notes' and notes is not null)
    or (kind <> 'notes' and chords is not null and jsonb_typeof(chords) = 'object')
  );
