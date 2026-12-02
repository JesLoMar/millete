# Dashboard

El dashboard ofrece seis consultas GET; no expone endpoints de inversión. El controlador está en [`DashboardController.java`](../../backend/src/main/java/com/puntomartinez/millete/dashboard/infrastructure/in/controller/DashboardController.java), y la lógica en `dashboard/application/services`.

## API

Base: `/api/v1/dashboard`. Todas las rutas requieren autenticación; el propietario se obtiene del principal `JwtUser`.

| Ruta | Consulta y respuesta |
|---|---|
| `GET /metrics?period=month` | `DashboardMetricsResponseDTO` |
| `GET /history?period=month` | `DashboardHistoryResponseDTO` |
| `GET /categories?period=month` | `DashboardCategoriesResponseDTO` |
| `GET /budgets?period=month` | `DashboardBudgetsResponseDTO` |
| `GET /recent-transactions?limit=5` | `DashboardTransactionsResponseDTO`; límite acotado entre 1 y 50 |
| `GET /savings-goals` | `DashboardGoalsResponseDTO` |

Las cuatro rutas con período usan `period=month` por defecto. Los valores admitidos, sin distinguir mayúsculas, son `week`, `month` y `year`; un valor distinto produce `InvalidInputException`. Para métricas, categorías y presupuestos son períodos naturales en la fecha local del usuario (la semana empieza el lunes). El historial usa ventanas móviles hasta el día local actual: siete días, cinco semanas que empiezan el lunes, o doce meses que empiezan el día 1. La última agrupación se cierra en el día actual. La API de cartera pertenece al módulo inversiones.

## Datos consultados

Las métricas y el historial agregan transacciones. Las categorías agrupan ingresos y gastos por separado, incluidos movimientos sin categoría. Los presupuestos se construyen a partir de categorías con límite y gastos del período. La consulta de metas personales usa el puerto de lectura del módulo `savingsgoals`.

- **Métricas:** `balance` es ingresos menos gastos, sin transferencias. `savings` equivale a `balance` y `savingsTrend` a `balanceTrend`. La respuesta también incluye transferencias, conteos y tendencias.
- **Historial:** devuelve `period`, `labels`, `data` (solo gastos) y `points` con `start`, `end`, `income` y `expenses`. Las transferencias no se incluyen; los intervalos vacíos devuelven cero.
- **Categorías:** devuelve `totalExpenses` y `categories` para gastos, y `totalIncome` e `incomeCategories` para ingresos. Cada grupo tiene ID, nombre, importe, porcentaje y conteo. Los movimientos huérfanos se agrupan como «Sin categoría» y los grupos inferiores al 5% de su total se combinan en «Otros».
- **Presupuestos:** hasta cinco categorías con gasto, límite y porcentaje. Primero aparecen las que alcanzan al menos 100%, luego se ordena por porcentaje descendente. Un gasto sin categoría no pertenece a un presupuesto.
- **Transacciones recientes:** ID, descripción, categoría cuando existe, importe, fecha y tipo.
- **Metas personales:** hasta 20 metas por prioridad y fecha de creación, con importes, porcentaje, icono y fecha límite.

Referencias: [`DashboardService.java`](../../backend/src/main/java/com/puntomartinez/millete/dashboard/application/services/DashboardService.java), [`DashboardHistoryService.java`](../../backend/src/main/java/com/puntomartinez/millete/dashboard/application/services/DashboardHistoryService.java), [`DashboardCategoryService.java`](../../backend/src/main/java/com/puntomartinez/millete/dashboard/application/services/DashboardCategoryService.java), [`DashboardBudgetService.java`](../../backend/src/main/java/com/puntomartinez/millete/dashboard/application/services/DashboardBudgetService.java).
