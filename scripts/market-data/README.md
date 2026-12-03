# Seeds de precios históricos

Genera e importa archivos SQL con precios diarios de las criptomonedas del
catálogo y con tipos de cambio diarios (`fx_rates`). El mismo mecanismo está
preparado para reutilizarse con acciones y ETFs más adelante.

## Actualización diaria e instalación

1. En la copia que mantiene las semillas, ejecuta después de que los
   proveedores publiquen el último cierre:

   ```bash
   node scripts/market-data/update-daily-seed.mjs
   ```

2. El comando cubre primero el hueco desde la última fecha guardada y después
   añade solo los días pendientes hasta ayer UTC. Los lotes completos quedan
   en `seeds/daily/`, con SQL e informes separados para cripto y FX. No cambia
   los SQL históricos incluidos. `--to` limita el rango y `--out-dir` permite
   probar en otra carpeta.
3. Las instalaciones nuevas con Docker Compose importan los dos SQL
   incluidos y los lotes de `seeds/daily/` una vez que Flyway crea las tablas.
   Si un lote falla, se revierte toda la importación inicial y se puede
   reintentar. Las bases ya inicializadas no se importan de nuevo. El importador usa el
   usuario de la aplicación, no el administrador del clúster. Incluye solo
   archivos SQL de una distribución de confianza. Consulta el resultado con
   `docker compose logs market-seed`.

Si falta un precio de cripto o una cotización de cualquier par FX en un día
hábil, el lote no se guarda y la siguiente ejecución vuelve a intentarlo.
Los fines de semana no requieren FX. Para excluir un festivo confirmado,
añade `--fx-closed YYYY-MM-DD` (repetible); no lo uses para omitir un fallo del proveedor.
La exclusión también se aplica al SQL. Si un lote posterior falla, vuelve
a ejecutar el mismo comando: las exclusiones ya guardadas se reconocen.
Si se interrumpe el proceso y queda `.update-lock`, retíralo únicamente
después de confirmar que no queda otro actualizador en ejecución.

El comando **no publica** los lotes. Una descarga nueva solo contiene los
lotes que se distribuyeron con esa copia; para reducir el hueco a un día
hay que distribuir el seed al día y tener disponibles los proveedores de
sincronización. El backend vuelve a consultar un día de solape de cripto
para poder mejorar muestras provisionales. El arranque no descarga datos
ni utiliza claves de mercado para la importación.

## Contenido

| Archivo | Descripción |
|---|---|
| `crypto-assets.json` | Manifiesto de los 50 activos `CRYPTO` del catálogo, con `stable_catalog_id`, metadatos y fuentes ordenadas por preferencia. |
| `fx-pairs.json` | Manifiesto de los pares FX del seed (`EUR/USD`, `USD/EUR`, `JPY/USD`, `USD/JPY`) y sus fuentes Yahoo. |
| `lib/providers.mjs` | Adaptadores de Binance, Yahoo Finance, Bybit, Gate, MEXC y CoinGecko. |
| `lib/seed-builder.mjs` | Mezcla de fuentes, normalización a USD (USDT ≈ USD), generación de SQL e informe de cobertura. |
| `lib/fx-seed-builder.mjs` | Validación del manifiesto FX, generación de SQL de `fx_rates` e informe de cobertura. |
| `generate-crypto-seed.mjs` | CLI del seed de criptomonedas. |
| `generate-fx-seed.mjs` | CLI del seed de tipos de cambio. |
| `seeds/crypto-prices-2024-11-04_2026-11-04.sql` | Seed generado para el rango solicitado. |
| `seeds/crypto-prices-2024-11-04_2026-11-04-coverage.md` | Informe de cobertura por activo y fuente. |
| `seeds/fx-rates-2026-01-01_2026-11-07.sql` | Seed de tipos de cambio generado con Yahoo Finance. |
| `seeds/fx-rates-2026-01-01_2026-11-07-coverage.md` | Informe de cobertura por par FX. |

## Requisitos

- Node.js 20 o superior (el repo usa Node 24).
- Acceso a las APIs públicas de los proveedores.
- PostgreSQL 13 o superior para `gen_random_uuid()`; Millete usa PostgreSQL 16.
- Para importar con Docker: el stack de Millete y el volumen de PostgreSQL.

## Generar

```bash
node scripts/market-data/generate-crypto-seed.mjs
```

Opciones:

```text
--from YYYY-MM-DD   Fecha inicial (por defecto 2024-11-04)
--to YYYY-MM-DD     Fecha final (por defecto 2026-11-04)
--manifest <ruta>   Manifiesto de activos
--out <ruta>        Archivo SQL de salida
--require-full      Falla si falta algún día para cualquier activo
-h, --help          Ayuda
```

Ejemplo con otro rango:

```bash
node scripts/market-data/generate-crypto-seed.mjs \
  --from 2025-01-01 --to 2025-12-31 \
  --out scripts/market-data/seeds/crypto-prices-2025.sql
```

Los precios se guardan en **USD**. Las fuentes cotizadas en USDT se tratan como
USD 1:1 (convención habitual en precios históricos de cripto); no se aplica un
FX adicional. Si `COINGECKO_API_KEY` está definida, la usa; sin clave, CoinGecko
solo permite consultar los últimos 365 días y el generador recorta el rango
automáticamente.

Salida por defecto:

```text
scripts/market-data/seeds/crypto-prices-<desde>_<hasta>.sql
scripts/market-data/seeds/crypto-prices-<desde>_<hasta>-coverage.md
```

## Seed de tipos de cambio

Genera `fx_rates` con los pares definidos en `fx-pairs.json`:

```bash
node scripts/market-data/generate-fx-seed.mjs
```

Opciones:

```text
--from YYYY-MM-DD   Fecha inicial (por defecto 2026-01-01)
--to YYYY-MM-DD     Fecha final (por defecto 2026-11-07)
--manifest <ruta>   Manifiesto de pares
--out <ruta>        Archivo SQL de salida
-h, --help          Ayuda
```

Ejemplo:

```bash
node scripts/market-data/generate-fx-seed.mjs \
  --from 2026-01-01 --to 2026-11-07 \
  --out scripts/market-data/seeds/fx-rates-2026-01-01_2026-11-07.sql
```

Salida por defecto:

```text
scripts/market-data/seeds/fx-rates-<desde>_<hasta>.sql
scripts/market-data/seeds/fx-rates-<desde>_<hasta>-coverage.md
```

Cada fila es un par directo `BASE/QUOTE` descargado de Yahoo (`EURUSD=X`,
`USDEUR=X`, `JPYUSD=X`, `USDJPY=X`) y se guarda con fuente `SEED_YAHOO`. El
`rate` significa "1 unidad de BASE = rate unidades de QUOTE". La cobertura ronda
el 71 % porque el mercado de divisas cierra sábados y domingos: no se inventan
tipos para los fines de semana.

Yahoo no necesita clave. Finnhub ya no se usa para FX: su endpoint
`forex/candle` es de pago y responde `403` con el plan gratuito.

El SQL de FX:

- Abre una transacción (`BEGIN`/`COMMIT`) y comprueba que exista `fx_rates`.
- Inserta con `ON CONFLICT (base_currency, quote_currency, rate_timestamp,
  source) DO NOTHING`, por lo que se puede ejecutar varias veces.
- Usa `gen_random_uuid()` para los identificadores.
- Etiqueta la fuente como `SEED_YAHOO` y fija `fetched_at` al final del rango.
- No guarda inversos derivados: cada par del manifiesto se descarga directo.
- Se puede borrar con `DELETE FROM fx_rates WHERE source LIKE 'SEED%';`.

Para importarlo:

```bash
sh manage.sh seed-prices scripts/market-data/seeds/fx-rates-2026-01-01_2026-11-07.sql
```

## Importar

Recomendado:

```bash
sh manage.sh seed-prices
```

El comando arranca PostgreSQL, espera a que esté listo y ejecuta el SQL con
`ON_ERROR_STOP=1`. Para importar otro archivo:

```bash
sh manage.sh seed-prices ruta/al/seed.sql
```

Manual, sin `manage.sh`:

```bash
docker compose exec -T postgres sh -c \
  'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < scripts/market-data/seeds/crypto-prices-2024-11-04_2026-11-04.sql
```

En Windows/Git Bash, si `manage.sh` tiene saltos de línea CRLF:

```bash
sh manage.sh fix-scripts
```

La primera vez, el esquema debe existir. Arranca Millete al menos una vez
(`sh manage.sh start`) para que Flyway cree `shared_assets` y `asset_prices`
antes de importar el seed.

Si la base ya tiene criptos en EUR de una versión anterior del seed, el
`ON CONFLICT` no las convierte: el seed USD omite sus precios. Al tratarse de un
módulo nuevo, lo esperado es borrar esos activos de prueba (y sus precios) y
volver a importar.

## Cómo se elige el precio diario

Para los precios, el cierre real tendrá prioridad. Si no está disponible, usaremos el cierre ajustado o una muestra intradía, pero guardaremos un solo valor de precio. Estoy comprobando cómo distingue cada proveedor esos casos para que un dato provisional no sobrescriba un cierre real.

| Activo | Referencia de cierre | Si no está disponible |
|---|---|---|
| Cripto | Muestra de CoinGecko en el cambio de día a las `00:00 UTC`, atribuida al día que termina. | Última muestra del día a la hora solicitada o antes. |
| Acciones y ETF | Cierre de la vela diaria de Yahoo Finance, con la hora de cierre de la sesión cuando Yahoo la indica para esa fecha. | Cierre ajustado si falta el cierre normal; en su defecto, última vela horaria disponible. |

Si Yahoo devuelve un cierre histórico sin indicar la hora exacta de esa sesión, se toma como disponible a las `00:00` del día siguiente en la zona del mercado. Esta hora es un límite conservador, no la hora real de cierre: evita usar ese precio en una valoración anterior. Los tipos de cambio y los precios introducidos manualmente siguen sus flujos propios.

`asset_prices` guarda una fila por activo y fecha de mercado. `close` contiene el importe; `price_quality` distingue un cierre, un cierre ajustado y una muestra provisional. La actualización prioriza la calidad antes que la hora, por lo que un dato provisional posterior no desplaza un cierre existente.

## Qué hace el SQL

- Abre una transacción (`BEGIN`/`COMMIT`).
- Comprueba que existan `shared_assets` y `asset_prices`; si no, falla con un
  mensaje claro.
- Inserta los 50 `shared_assets` que falten, con
  `ON CONFLICT (stable_catalog_id) DO NOTHING`.
- Inserta los precios con
  `ON CONFLICT (shared_asset_id, price_date) DO NOTHING`, por lo
  que se puede ejecutar varias veces sin duplicar filas.
- Usa `gen_random_uuid()` para los identificadores.
- Los SQL nuevos guardan la fecha de mercado, el instante de disponibilidad y la calidad. El seed histórico incluido conserva sus muestras provisionales; no se ha reescrito.
- El importador no reemplaza filas existentes. El backend puede mejorar las muestras importadas cuando consigue un cierre de mayor calidad.
- Tras importar, el botón **Actualizar datos de mercado** descarga desde la
  última entrada guardada de cada serie hasta la fecha actual; no hace falta
  indicar fechas.
- Solo inserta precios si el activo existente está en la misma divisa
  (`sa.currency = ...`). Si el activo ya existe en otra divisa, sus precios se
  omiten.

## Divisa y compras

El catálogo se declara en **USD** y los precios del seed también. Es la divisa
natural de la mayoría de pares cripto (`BTCUSDT`, `BTC-USD`) y evita
conversiones innecesarias.

Cuando un usuario compra una cripto con una divisa local distinta de USD, el
backend aplica el flujo `LOCAL -> USD -> cripto`:

- La compra se registra con `settlementCurrency = LOCAL` y el precio unitario en
  la divisa local.
- `TradeActivityService` busca el FX histórico `LOCAL/USD` (o su inverso) a la
  fecha de la operación y calcula el precio unitario en USD.
- La cantidad de cripto se valora con el precio del activo en USD.

El seed de criptos **no** incluye `fx_rates`; para eso está el seed de tipos de
cambio (`generate-fx-seed.mjs`). Para que la conversión funcione, importa ese
seed o ejecuta el refresco de market data de la aplicación con el par
`LOCAL/USD` (por ejemplo `EUR/USD`). Sin ese FX, el backend rechaza la compra
con un error claro en lugar de inventar un tipo de cambio.

## Verificar

Resumen por activo:

```sql
SELECT
    sa.symbol,
    count(*) AS dias,
    min(p.price_timestamp) AS primero,
    max(p.price_timestamp) AS ultimo
FROM asset_prices p
JOIN shared_assets sa ON sa.id = p.shared_asset_id
WHERE p.source LIKE 'SEED%'
GROUP BY sa.symbol
ORDER BY sa.symbol;
```

Duplicados:

```sql
SELECT shared_asset_id, price_timestamp, source, count(*)
FROM asset_prices
WHERE source LIKE 'SEED%'
GROUP BY 1, 2, 3
HAVING count(*) > 1;
```

## Rollback

Borra solo los precios del seed:

```sql
DELETE FROM asset_prices WHERE source LIKE 'SEED%';
```

No borres los `shared_assets`: pueden estar referenciados por actividades,
posiciones o precios de usuario. Si quieres eliminarlos, hazlo solo después de
comprobar que no tienen referencias.

## Cobertura y limitaciones

Generación del 2026-11-04:

- 50 activos y 33.327 precios.
- 38 activos con los 731 días completos.
- 12 activos con cobertura parcial, normalmente porque se listaron después del
  inicio del rango: ASTER, BTW, CC, GRAM, HYPE, M, MORPHO, ONDO, PUMP, RAIN,
  SKY y WLFI. No se inventan precios anteriores al listado.
- `GRAM`: Yahoo `GRAM-USD` es la serie ajustada tras la redenominación de
  Toncoin; el primer precio es ~0,0028 USD. Si necesitas historia nominal de
  TON, usa otra fuente o manifiesto.
- CoinGecko público: 365 días. Para rangos anteriores hace falta una clave de
  pago; el generador recorta automáticamente sin clave.
- Las fuentes en USDT se guardan como USD 1:1. Es una aproximación suficiente
  para precios históricos, no un tipo de cambio contable.
- El seed de criptos no incluye `fx_rates`: la conversión `LOCAL -> USD` se
  resuelve con el seed de tipos de cambio o con los FX que obtiene el refresco
  de market data de la aplicación.
- Una vela diaria aporta el cierre cuando ya está disponible. Si falta, se
  prefiere el cierre ajustado; una muestra ya observada, incluida la apertura
  de una vela sin cierre disponible, queda como provisional. En CoinGecko
  la muestra de las `00:00 UTC` corresponde al día que acaba de terminar.
- Los dos generadores identifican las series sin datos, devuelven un código
  de error y conservan el SQL y el informe anteriores. Un informe correcto
  puede incluir huecos (por ejemplo, antes de un listado o durante fines de
  semana en FX).

## Añadir o cambiar activos

Edita `crypto-assets.json`. Cada activo tiene esta forma:

```json
{
  "stableCatalogId": "CRYPTO:bitcoin",
  "name": "Bitcoin",
  "symbol": "BTC",
  "type": "CRYPTO",
  "currency": "USD",
  "sectorCode": "CRYPTO",
  "sectorDisplayName": "Cripto",
  "sectorCustom": false,
  "sources": [
    { "provider": "binance", "pair": "BTCUSDT", "quoteCurrency": "USDT" },
    { "provider": "yahoo", "ticker": "BTC-USD", "quoteCurrency": "USD" }
  ]
}
```

El generador exige `baseCurrency: "USD"` y `currency: "USD"` en cada activo. La
selección prioriza calidad y después el instante más reciente. Solo en caso
de empate se usa la preferencia del manifiesto, favoreciendo las fuentes a
7 días o menos de la mayor cobertura.

Proveedores soportados:

| Proveedor | Identificador | Notas |
|---|---|---|
| `binance` | `pair` (`BTCUSDT`) | Velas diarias; límite de 1000 filas. |
| `yahoo` | `ticker` (`SPY`, `CRO-USD`, `HYPE32196-USD`) | Acciones, ETFs y algunas criptos. |
| `bybit` | `pair` (`MNTUSDT`) | Spot. |
| `gate` | `pair` (`M_USDT`) | Spot. |
| `mexc` | `pair` (`MUSDT`) | Spot. |
| `coingecko` | `id` (`bitcoin`) | Sin clave, últimos 365 días. |

Comprueba siempre que el ticker corresponde al activo correcto, no solo al
símbolo. Ejemplo: `M-USD` de Yahoo es MetaVerse-M, no MemeCore; MemeCore se
resuelve con Gate `M_USDT` y MEXC `MUSDT`.

## Acciones y ETFs (siguiente paso)

El mecanismo está separado en `lib/providers.mjs` y `lib/seed-builder.mjs` para
reutilizarlo:

1. Crear `equity-assets.json` con `type: STOCK`/`ETF`, `stableCatalogId`
   (`STOCK:AAPL`, `ETF:SPY`, ...), la divisa nativa del activo y fuentes Yahoo.
2. Crear `generate-equity-seed.mjs` reutilizando `fetchSource`,
   `mergeAssetPrices`, `renderSeedSql` y `renderCoverageReport`.
3. Guardar los precios en la divisa nativa del activo. El backend exige que
   `asset_prices.currency` coincida con `shared_assets.currency`; no conviertas
   a otra divisa en el seed si el activo está declarado en USD, JPY o BRL.
4. Si la divisa del activo no coincide con la divisa local del usuario, el
   backend necesita `fx_rates` para valorar. El seed de acciones deberá
   insertar tipos de cambio diarios o documentar que hay que ejecutar una
   actualización de mercado después de importar.
5. Para acciones, usar el cierre normal. Si solo hay un cierre ajustado, guardarlo en `close` e identificar su calidad como `ADJUSTED_CLOSE`.

## Mantenimiento

- No edites a mano el SQL generado; cambia el manifiesto o el generador.
- No commitees claves API. `COINGECKO_API_KEY` se lee del entorno.
- Las APIs públicas cambian y limitan peticiones. El generador reintenta
  `429`/`5xx` y espacia las llamadas a CoinGecko.
- El manifiesto se generó desde el catálogo real (`shared_assets`,
  `type = 'CRYPTO'`) y se mantiene a mano cuando cambian las fuentes.
