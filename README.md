# Retrobox Finanzas

Contabilidad de **Retrobox** y **Le Pot-It**: ventas, costos por receta de insumos, márgenes, gastos, recuperación de inversión, histórico y proyecciones (automática + simulador de escenarios).

- Página: `https://josneto12.github.io/retrobox-finanzas_sv/`
- Datos: Supabase (privados, protegidos con login + RLS). El código es público; los datos no.

## Configuración (una sola vez)

1. **Crear tablas**: Supabase → *SQL Editor* → *New query* → pega todo `supabase/schema.sql` → *Run*.
2. **Crear tu usuario**: *Authentication* → *Users* → *Add user* → *Create new user* → tu correo + contraseña, marca **Auto Confirm User**.
3. **Cerrar registros públicos**: *Authentication* → *Sign In / Providers* → desactiva **Allow new users to sign up**. Así nadie más puede crear cuentas en tu base.
4. **Copiar credenciales**: *Project Settings* → *API* (o *Data API* / *API Keys*): copia **Project URL** y la clave **anon / publishable**. Nunca uses la `service_role` / `secret`.
5. Abre la página, pega URL y clave, e inicia sesión.
   - Opcional: pon esos dos valores en `config.js` (editando el archivo en GitHub) para no pegarlos en cada dispositivo.

## Cómo se calcula

| Concepto | Fórmula |
|---|---|
| Costo de un producto | Σ (cantidad × costo del insumo) + costo extra |
| Precio sugerido | costo × multiplicador del negocio (Retrobox: ×2) |
| Ingresos | solo ventas **Pagado** o **Entregado** (Cotizado = por cobrar; Cancelado no cuenta) |
| Margen bruto | ingresos − costo de lo vendido (foto del costo al vender) |
| Utilidad operativa | margen bruto − gastos (insumos generales, envío/gasolina, otros) |
| Inversión | gastos de *Equipo / inversión*; se mide aparte como % recuperado |
| Proyección automática | meses cerrados (máx. 6): ≥3 meses → tendencia lineal o promedio (a elegir); 1–2 → promedio |
| Simulador | unidades/mes × (precio − costo) × factor de escenario − gastos fijos; punto de equilibrio = gastos ÷ margen promedio por unidad |

El tiempo de trabajo (corte, engrapado) no se cuenta como costo.

## Estructura

```
index.html        interfaz
css/styles.css    estilos (modo oscuro, adaptado a celular)
js/app.js         vistas y formularios
js/calc.js        cálculos financieros (sin DOM, probados)
js/db.js          Supabase o modo local
lib/              Supabase JS y Chart.js (incluidos, sin CDN)
supabase/schema.sql
```
