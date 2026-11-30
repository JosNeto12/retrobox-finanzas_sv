-- =====================================================================
-- Retrobox Finanzas — esquema de base de datos (Supabase / PostgreSQL)
-- Pegar TODO en: Supabase → SQL Editor → New query → Run
-- Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

-- Negocios (Retrobox, Le Pot-It, ...)
create table if not exists negocios (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nombre      text not null,
  multiplicador_precio numeric(6,2) not null default 2.00,  -- precio sugerido = costo × multiplicador
  color       text not null default '#e4572e',
  creado      timestamptz not null default now()
);

-- Insumos: lo que cuesta producir (cara de tabloide couche, Foldcote, grapa, ...)
create table if not exists insumos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  nombre      text not null,
  unidad      text not null default 'unidad',
  costo_unit  numeric(12,4) not null default 0 check (costo_unit >= 0),
  creado      timestamptz not null default now()
);

-- Productos con "receta" de costo: [{ "insumo_id": "...", "cantidad": 10 }, ...]
create table if not exists productos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  nombre      text not null,
  categoria   text not null default 'Otro',
  componentes jsonb not null default '[]'::jsonb,
  costo_extra numeric(12,2) not null default 0,   -- costo fijo por unidad fuera de insumos
  precio_venta numeric(12,2),                      -- null = usar precio sugerido
  activo      boolean not null default true,
  creado      timestamptz not null default now()
);

-- Ventas / pedidos. items guarda una FOTO del precio y costo al momento de vender,
-- para que el histórico no cambie si luego sube el papel.
-- items: [{ "producto_id": "...", "nombre": "...", "cantidad": 1, "precio_unit": 15, "costo_unit": 7.5 }]
create table if not exists ventas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  fecha       date not null default current_date,
  estado      text not null default 'Pagado' check (estado in ('Cotizado','Pagado','Entregado','Cancelado')),
  metodo_pago text,
  items       jsonb not null default '[]'::jsonb,
  descuento   numeric(12,2) not null default 0,
  notas       text,
  creado      timestamptz not null default now()
);

-- Gastos que no son de un producto: equipo/inversión, insumos generales, envío/gasolina
create table if not exists gastos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  negocio_id  uuid not null references negocios(id) on delete cascade,
  fecha       date not null default current_date,
  categoria   text not null check (categoria in ('Equipo / inversión','Insumos generales','Envío / gasolina','Otro')),
  descripcion text,
  monto       numeric(12,2) not null check (monto >= 0),
  creado      timestamptz not null default now()
);

create index if not exists ventas_fecha_idx on ventas(user_id, fecha);
create index if not exists gastos_fecha_idx on gastos(user_id, fecha);

-- ---------------------------------------------------------------------
-- Seguridad: cada usuario solo ve y modifica sus propias filas (RLS)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['negocios','insumos','productos','ventas','gastos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists "solo_dueno" on %I', t);
    execute format(
      'create policy "solo_dueno" on %I for all to authenticated
         using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
