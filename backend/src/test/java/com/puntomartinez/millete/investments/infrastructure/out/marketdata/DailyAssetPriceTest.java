package com.puntomartinez.millete.investments.infrastructure.out.marketdata;

import com.puntomartinez.millete.investments.domain.model.AssetPrice;
import com.puntomartinez.millete.investments.domain.model.AssetSector;
import com.puntomartinez.millete.investments.domain.model.AssetType;
import com.puntomartinez.millete.investments.domain.model.CurrencyCode;
import com.puntomartinez.millete.investments.domain.model.SharedAsset;
import com.puntomartinez.millete.shared.infrastructure.time.SystemTimeProvider;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.function.Function;

import static org.junit.jupiter.api.Assertions.assertEquals;

class DailyAssetPriceTest {
    private static final Instant FROM = Instant.parse("2026-03-09T00:00:00Z");
    private static final Instant TO = Instant.parse("2026-03-10T00:00:00Z");
    private static final SystemTimeProvider TIME =
            new SystemTimeProvider(Clock.fixed(TO, ZoneOffset.UTC));
    private HttpServer server;

    @AfterEach
    void stopServer() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void cryptoKeepsOnePricePerUtcDayAndUsesTheBoundaryWhenAvailable() throws IOException {
        String baseUrl = serve(query -> """
                {"prices":[[%d,10],[%d,12],[%d,13]]}
                """.formatted(FROM.plusSeconds(60).toEpochMilli(),
                TO.minusSeconds(60).toEpochMilli(), TO.toEpochMilli()));
        var adapter = new CoinGeckoMarketDataAdapter(
                TIME, "fixture", baseUrl, "x-test-key", "BTC=bitcoin", Duration.ZERO);
        var asset = asset("BTC", AssetType.CRYPTO);

        assertPrice(adapter.fetchPrices(List.of(asset), FROM, TO), TO, 13, AssetPrice.Quality.CLOSE);
        assertPrice(adapter.fetchPrices(List.of(asset), FROM, TO.minusSeconds(1)),
                TO.minusSeconds(60), 12, AssetPrice.Quality.INTRADAY);
    }

    @Test
    void exchangeCloseUsesTheReportedSessionEndAndFallsBackToAdjustedClose() throws IOException {
        Instant open = Instant.parse("2026-03-09T13:30:00Z");
        Instant end = Instant.parse("2026-03-09T20:00:00Z");
        String baseUrl = serve(query -> yahoo(open, end, "null", "11", end));
        var adapter = new YahooFinanceMarketDataAdapter(TIME, baseUrl, Duration.ZERO);

        assertPrice(adapter.fetchPrices(List.of(asset("ETF", AssetType.ETF)), FROM, TO),
                end, 11, AssetPrice.Quality.ADJUSTED_CLOSE);
    }

    @Test
    void exchangeCloseWinsOverAdjustedAndIsNotVisibleBeforeItsTime() throws IOException {
        Instant open = Instant.parse("2026-03-09T13:30:00Z");
        Instant end = Instant.parse("2026-03-09T20:00:00Z");
        Instant sampleEnd = open.plusSeconds(3600);
        String baseUrl = serve(query -> query.contains("interval=1h")
                ? yahoo(open, end, "9", "null", end)
                : yahoo(open, end, "12", "11", end));
        var adapter = new YahooFinanceMarketDataAdapter(TIME, baseUrl, Duration.ZERO);
        var asset = asset("ACME", AssetType.STOCK);

        assertPrice(adapter.fetchPrices(List.of(asset), FROM, TO), end, 12, AssetPrice.Quality.CLOSE);
        assertPrice(adapter.fetchPrices(List.of(asset), FROM, sampleEnd),
                sampleEnd, 9, AssetPrice.Quality.INTRADAY);
    }

    @Test
    void historicalCandleWithUnknownSessionEndIsNotBackdatedToOpeningTime() throws IOException {
        Instant open = Instant.parse("2026-03-09T13:30:00Z");
        Instant nextLocalMidnight = Instant.parse("2026-03-10T04:00:00Z");
        String baseUrl = serve(query -> """
                {"chart":{"result":[{
                  "meta":{"exchangeTimezoneName":"America/New_York"},
                  "timestamp":[%d],
                  "indicators":{"quote":[{"close":[12]}]}
                }]}}
                """.formatted(open.getEpochSecond()));
        var clock = new SystemTimeProvider(Clock.fixed(nextLocalMidnight, ZoneOffset.UTC));
        var adapter = new YahooFinanceMarketDataAdapter(clock, baseUrl, Duration.ZERO);

        assertPrice(adapter.fetchPrices(List.of(asset("ACME", AssetType.STOCK)), FROM, nextLocalMidnight),
                nextLocalMidnight, 12, AssetPrice.Quality.CLOSE);
    }

    @Test
    void yahooFxStillUsesDailyIntervalAndProviderTimestamp() throws IOException {
        String baseUrl = serve(query -> yahoo(FROM, TO, "1.25", "null", TO));
        var adapter = new YahooFinanceMarketDataAdapter(TIME, baseUrl, Duration.ZERO);

        var rate = adapter.fetchFxRates(List.of("EUR/USD"), FROM, TO).getFirst();
        assertEquals(FROM, rate.timestamp());
        assertEquals(0, new BigDecimal("1.25").compareTo(rate.rate()));
    }

    private static String yahoo(Instant open, Instant end, String close, String adjusted, Instant marketTime) {
        return """
                {"chart":{"result":[{
                  "meta":{"exchangeTimezoneName":"America/New_York","regularMarketTime":%d,
                          "currentTradingPeriod":{"regular":{"start":%d,"end":%d}}},
                  "timestamp":[%d],
                  "indicators":{"quote":[{"close":[%s]}],"adjclose":[{"adjclose":[%s]}]}
                }]}}
                """.formatted(marketTime.getEpochSecond(), open.getEpochSecond(), end.getEpochSecond(),
                open.getEpochSecond(), close, adjusted);
    }

    private static SharedAsset asset(String symbol, AssetType type) {
        return SharedAsset.create(TIME, symbol, symbol, symbol, type,
                AssetSector.common("TECH", "Technology"), CurrencyCode.of("USD"));
    }

    private static void assertPrice(List<AssetPrice> prices, Instant timestamp, int amount,
                                    AssetPrice.Quality quality) {
        assertEquals(1, prices.size());
        assertEquals(timestamp, prices.getFirst().timestamp());
        assertEquals(LocalDate.of(2026, 3, 9), prices.getFirst().priceDate());
        assertEquals(0, BigDecimal.valueOf(amount).compareTo(prices.getFirst().close()));
        assertEquals(quality, prices.getFirst().quality());
    }

    private String serve(Function<String, String> response) throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            byte[] body = response.apply(exchange.getRequestURI().getQuery()).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (var output = exchange.getResponseBody()) {
                output.write(body);
            }
        });
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }
}
