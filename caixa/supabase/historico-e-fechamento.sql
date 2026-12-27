-- Controle de Caixa Dr Digital: histórico de alterações + fechamento de caixa.
-- Rode UMA vez no SQL Editor, depois de schema.sql e funcionarios.sql. Pode rodar de novo sem problema.
--
-- 1) Histórico: o próprio banco anota quem criou, alterou ou excluiu cada registro. Só o dono lê; ninguém edita pelo app.
-- 2) Receita já recebida: o funcionário não consegue mais alterar.
-- 3) Fechamento de caixa: o funcionário pode registrar a contagem da gaveta.

create table if not exists public.caixa_historico (
  id          bigint generated always as identity primary key,
  dono_id     uuid not null references auth.users (id) on delete cascade,
  registro_id text not null,
  col         text not null,
  acao        text not null,          -- criou, alterou, excluiu, restaurou
  autor_id    uuid,
  autor_email text,
  papel       text not null,          -- dono, funcionario, sistema
  antes       jsonb,
  depois      jsonb,
  em          timestamptz not null default now()
);
create index if not exists caixa_historico_dono on public.caixa_historico (dono_id, id desc);
create index if not exists caixa_historico_registro on public.caixa_historico (dono_id, registro_id, id desc);

alter table public.caixa_historico enable row level security;
revoke all on public.caixa_historico from anon, authenticated;
grant select on public.caixa_historico to authenticated;

drop policy if exists "historico: so o dono le" on public.caixa_historico;
create policy "historico: so o dono le" on public.caixa_historico
  for select to authenticated using (dono_id = auth.uid() and not public.caixa_funcionario());

create or replace function public.caixa_anotar() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_acao text;
  v_antes jsonb;
begin
  if tg_op = 'INSERT' then
    if new.deleted then return null; end if;
    v_acao := 'criou';
  else
    if new.data = old.data and new.deleted = old.deleted then return null; end if;
    v_antes := old.data;
    v_acao := case when new.deleted and not old.deleted then 'excluiu'
                   when old.deleted and not new.deleted then 'restaurou'
                   else 'alterou' end;
  end if;
  insert into public.caixa_historico (dono_id, registro_id, col, acao, autor_id, autor_email, papel, antes, depois)
  values (new.user_id, new.id, new.col, v_acao, auth.uid(),
          (select u.email from auth.users u where u.id = auth.uid()),
          case when auth.uid() is null then 'sistema' when auth.uid() = new.user_id then 'dono' else 'funcionario' end,
          v_antes, case when new.deleted then null else new.data end);
  return null;
end $$;

drop trigger if exists caixa_registros_historico on public.caixa_registros;
create trigger caixa_registros_historico
  after insert or update on public.caixa_registros
  for each row execute function public.caixa_anotar();

-- Receita já recebida: a alteração do funcionário é descartada e o aparelho dele volta a mostrar o valor certo.
create or replace function public.caixa_travar_recebido() returns trigger
language plpgsql as $$
begin
  if old.col = 'lancamentos' and old.data ->> 'pago' = 'true' and public.caixa_funcionario() then
    new.col := old.col;
    new.data := old.data;
    new.deleted := old.deleted;
  end if;
  return new;
end $$;

drop trigger if exists caixa_registros_trava on public.caixa_registros;
create trigger caixa_registros_trava
  before update on public.caixa_registros
  for each row execute function public.caixa_travar_recebido();

-- Mesmas regras de antes para o funcionário, agora incluindo os fechamentos.
create or replace function public.caixa_pode_ler(col text, data jsonb, deleted boolean) returns boolean
language sql immutable as $$
  select deleted
      or col in ('clientes', 'vendas', 'config', 'contas', 'fechamentos')
      or (col = 'lancamentos' and data ->> 'tipo' = 'receita')
$$;

create or replace function public.caixa_pode_gravar(col text, data jsonb, deleted boolean) returns boolean
language sql immutable as $$
  select not deleted
     and (col in ('clientes', 'vendas', 'fechamentos') or (col = 'lancamentos' and data ->> 'tipo' = 'receita'))
$$;
