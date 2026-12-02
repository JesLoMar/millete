package com.puntomartinez.millete.investments.infrastructure.out.marketdata;

import com.puntomartinez.millete.investments.domain.model.*;
import com.puntomartinez.millete.shared.infrastructure.time.SystemTimeProvider;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.List;
import java.util.function.Function;
import static org.junit.jupiter.api.Assertions.*;

class DailyPriceVerifierTest {
    private static long s(String value) { return Instant.parse(value).getEpochSecond(); }
    private static String chart(String meta, String stamps, String closes, String adjusted) {
        return "{\"chart\":{\"result\":[{\"meta\":{\"exchangeTimezoneName\":\"America/New_York\"" + meta
                + "},\"timestamp\":[" + stamps + "],\"indicators\":{\"quote\":[{\"close\":[" + closes
                + "]}],\"adjclose\":[{\"adjclose\":[" + adjusted + "]}]}}]}}";
    }
    private static List<AssetPrice> fetch(String from, String to, Function<String, String> answer) throws Exception {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            String result = answer.apply(exchange.getRequestURI().getQuery());
            byte[] body = (result == null ? "not available" : result).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(result == null ? 422 : 200, body.length);
            try (var output = exchange.getResponseBody()) { output.write(body); }
        });
        server.start();
        try {
            var clock = new SystemTimeProvider(Clock.fixed(Instant.parse("2026-12-01T00:00:00Z"), ZoneOffset.UTC));
            var adapter = new YahooFinanceMarketDataAdapter(clock, "http://127.0.0.1:" + server.getAddress().getPort(), Duration.ZERO);
            var etf = SharedAsset.create(clock, "ETF", "ETF", "ETF", AssetType.ETF,
                    AssetSector.common("TECH", "Technology"), CurrencyCode.of("USD"));
            return adapter.fetchPrices(List.of(etf), Instant.parse(from), Instant.parse(to));
        } finally { server.stop(0); }
    }

    @Test void halfDayAndLatestUsableSample() throws Exception {
        String from = "2026-11-27T00:00:00Z", open = "2026-11-27T14:30:00Z";
        String end = "2026-11-27T18:00:00Z";
        String meta = ",\"currentTradingPeriod\":{\"regular\":{\"start\":" + s(open) + ",\"end\":" + s(end) + "}}";
        Function<String, String> response = q -> q.contains("interval=1h")
                ? chart(meta, s("2026-11-27T16:30:00Z") + "," + s(open) + "," + s("2026-11-27T17:30:00Z"), "17,15,99", "null")
                : chart(meta, "" + s(open), "null", "20");
        var before = fetch(from, "2026-11-27T17:59:59Z", response);
        assertEquals(1, before.size());
        assertEquals(Instant.parse("2026-11-27T17:30:00Z"), before.getFirst().timestamp());
        assertEquals(17, before.getFirst().close().intValueExact());
        var at = fetch(from, end, response);
        assertEquals(1, at.size());
        assertEquals(Instant.parse(end), at.getFirst().timestamp());
        assertEquals(20, at.getFirst().close().intValueExact());
    }

    @Test void historicalFallbackCannotLeakAcrossDstCutoff() throws Exception {
        String from = "2026-03-09T00:00:00Z", open = "2026-03-09T13:30:00Z";
        Function<String, String> response = q -> q.contains("interval=1h") ? chart("", "", "", "")
                : chart("", "" + s(open), "40", "null");
        assertTrue(fetch(from, "2026-03-10T03:59:59Z", response).isEmpty());
        var visible = fetch(from, "2026-03-10T04:00:00Z", response);
        assertEquals(1, visible.size());
        assertEquals(Instant.parse("2026-03-10T04:00:00Z"), visible.getFirst().timestamp());
    }

    @Test void unavailableIntradayDoesNotDiscardOtherDaysClose() throws Exception {
        var prices = fetch("2024-01-02T00:00:00Z", "2024-01-05T00:00:00Z", q -> q.contains("interval=1h") ? null
                : chart("", s("2024-01-02T14:30:00Z") + "," + s("2024-01-03T14:30:00Z"), "25,null", "null,null"));
        assertEquals(1, prices.size());
        assertEquals(25, prices.getFirst().close().intValueExact());
    }

    @Test void primaryDailyFailureIsNotSwallowed() {
        var intervals = new java.util.concurrent.ConcurrentLinkedQueue<String>();
        var failure = assertThrows(MarketDataProviderException.class, () ->
                fetch("2024-01-02T00:00:00Z", "2024-01-05T00:00:00Z", query -> {
                    intervals.add(query.substring(query.indexOf("interval=")));
                    return null;
                }));
        assertEquals("YAHOO returned HTTP 422 for /v8/finance/chart/ETF", failure.getMessage());
        assertEquals(List.of("interval=1d"), List.copyOf(intervals));
    }
}
