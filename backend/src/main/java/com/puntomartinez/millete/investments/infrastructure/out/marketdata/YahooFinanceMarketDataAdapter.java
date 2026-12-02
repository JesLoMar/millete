package com.puntomartinez.millete.investments.infrastructure.out.marketdata;

import tools.jackson.databind.JsonNode;
import com.puntomartinez.millete.investments.domain.model.AssetPrice;
import com.puntomartinez.millete.investments.domain.model.AssetType;
import com.puntomartinez.millete.investments.domain.model.CurrencyCode;
import com.puntomartinez.millete.investments.domain.model.FxRate;
import com.puntomartinez.millete.investments.domain.model.SharedAsset;
import com.puntomartinez.millete.shared.domain.ports.out.TimeProvider;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.util.UriComponentsBuilder;

import java.math.BigDecimal;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Precio de cierre diario de acciones, ETFs y tipos de cambio desde Yahoo
 * Finance (endpoint chart, sin API key).
 *
 * Los pares de divisas se consultan con el símbolo {@code BASEQUOTE=X}, que
 * Yahoo resuelve como el par directo (por ejemplo, {@code EURUSD=X}). Es un
 * endpoint no oficial: puede cambiar sin aviso.
 */
@Component
final class YahooFinanceMarketDataAdapter
        implements MarketDataSourcePort {

    private static final String PROVIDER = "YAHOO";
    private static final Logger log = LoggerFactory.getLogger(YahooFinanceMarketDataAdapter.class);
    private static final String USER_AGENT = "Mozilla/5.0";
    private static final String FX_SYMBOL_SUFFIX = "=X";

    private final String baseUrl;
    private final TimeProvider time;
    private final RetryingMarketDataHttpClient http;

    YahooFinanceMarketDataAdapter(
            TimeProvider time,
            @Value("${app.investments.market-data.yahoo.base-url:https://query1.finance.yahoo.com}")
            String baseUrl,
            @Value("${app.investments.market-data.yahoo.minimum-interval:PT1S}")
            Duration minimumInterval
    ) {
        this.time = time;
        this.baseUrl = baseUrl.replaceAll("/+$", "");
        this.http = new RetryingMarketDataHttpClient(minimumInterval);
    }

    @Override
    public boolean supports(SharedAsset asset) {
        return asset.getType() == AssetType.STOCK
                || asset.getType() == AssetType.ETF;
    }

    @Override
    public boolean supportsFxRates() {
        return true;
    }

    @Override
    public List<FxRate> fetchFxRates(
            List<String> currencyPairs,
            Instant from,
            Instant to
    ) {
        List<FxRate> result = new ArrayList<>();

        for (String pair : currencyPairs) {
            String[] currencies = pair == null
                    ? new String[0]
                    : pair.trim()
                            .toUpperCase(Locale.ROOT)
                            .split("/");

            if (currencies.length != 2
                    || currencies[0].length() != 3
                    || currencies[1].length() != 3
                    || currencies[0].equals(currencies[1])) {
                throw new IllegalArgumentException(
                        "El par de divisas debe usar el formato BASE/QUOTE"
                );
            }

            String base = currencies[0];
            String quote = currencies[1];

            JsonNode data = chart(
                    base + quote + FX_SYMBOL_SUFFIX,
                    from,
                    to
            );

            JsonNode timestamps = data.path("timestamp");
            JsonNode closes = data
                    .path("indicators")
                    .path("quote")
                    .path(0)
                    .path("close");

            Instant fetchedAt = time.now();

            for (int index = 0; index < timestamps.size(); index++) {
                Instant timestamp = Instant.ofEpochSecond(
                        timestamps.get(index).asLong()
                );

                if (timestamp.isBefore(from) || timestamp.isAfter(to)) {
                    continue;
                }

                BigDecimal rate = decimalAt(closes, index);

                if (rate == null || rate.signum() <= 0) {
                    continue;
                }

                result.add(
                        new FxRate(
                                UUID.randomUUID(),
                                CurrencyCode.of(base),
                                CurrencyCode.of(quote),
                                timestamp,
                                rate,
                                PROVIDER,
                                fetchedAt
                        )
                );
            }
        }

        return List.copyOf(result);
    }

    @Override
    public List<AssetPrice> fetchPrices(
            List<SharedAsset> assets,
            Instant from,
            Instant to
    ) {
        List<AssetPrice> result = new ArrayList<>();

        for (SharedAsset asset : assets) {
            if (asset.getSymbol() == null || asset.getSymbol().isBlank()) {
                continue;
            }

            String symbol = asset.getSymbol().trim();
            JsonNode data = chart(symbol, from, to);
            JsonNode timestamps = data.path("timestamp");
            JsonNode metadata = data.path("meta");
            if (!metadata.path("exchangeTimezoneName").isString()) {
                continue;
            }
            ZoneId zone = ZoneId.of(metadata.path("exchangeTimezoneName").asText());
            JsonNode regular = metadata.path("currentTradingPeriod").path("regular");
            Instant regularStart = epochSecond(regular.path("start"));
            Instant regularEnd = epochSecond(regular.path("end"));
            LocalDate regularDate = regularStart == null || regularEnd == null
                    || !regularEnd.isAfter(regularStart)
                    ? null : LocalDate.ofInstant(regularStart, zone);
            JsonNode indicators = data.path("indicators");
            JsonNode closes = indicators.path("quote").path(0).path("close");
            JsonNode adjusted = indicators.path("adjclose").path(0).path("adjclose");
            Instant fetchedAt = time.now();
            Instant cutoff = to.isBefore(fetchedAt) ? to : fetchedAt;
            DailyPriceSelection selection = new DailyPriceSelection();
            Set<LocalDate> sessionDates = new HashSet<>();
            if (regularDate != null && !regularStart.isAfter(cutoff) && !regularEnd.isBefore(from)) {
                sessionDates.add(regularDate);
            }

            for (int index = 0; index < timestamps.size(); index++) {
                Instant start = epochSecond(timestamps.get(index));
                if (start == null || start.isAfter(cutoff)) {
                    continue;
                }
                LocalDate date = LocalDate.ofInstant(start, zone);
                boolean exactSession = date.equals(regularDate);
                // Una vela diaria histórica suele llevar la hora de apertura.
                // Si no conocemos el cierre de esa sesión, no lo adelantamos.
                Instant availableAt = exactSession
                        ? regularEnd : date.plusDays(1).atStartOfDay(zone).toInstant();
                if (availableAt.isBefore(from)) {
                    continue;
                }
                sessionDates.add(date);
                if (availableAt.isAfter(cutoff)) {
                    continue;
                }
                BigDecimal close = decimalAt(closes, index);
                AssetPrice.Quality quality = AssetPrice.Quality.CLOSE;
                if (close == null || close.signum() < 0) {
                    close = decimalAt(adjusted, index);
                    quality = AssetPrice.Quality.ADJUSTED_CLOSE;
                }
                addPrice(selection, asset, date, availableAt, close, quality, fetchedAt);
            }
            sessionDates.removeIf(selection::contains);
            if (!sessionDates.isEmpty()) {
                try {
                    addIntradayPrices(symbol, asset, zone, regularDate, regularEnd, from, cutoff,
                            fetchedAt, sessionDates, selection);
                } catch (MarketDataProviderException failure) {
                    if (Thread.currentThread().isInterrupted()) {
                        throw failure;
                    }
                    log.warn("No se pudieron consultar muestras intradía para {}; se conservan los cierres diarios: {}",
                            symbol, failure.getMessage());
                }
            }
            result.addAll(selection.prices());
        }

        return List.copyOf(result);
    }

    private JsonNode chart(
            String symbol,
            Instant from,
            Instant to
    ) {
        return chart(symbol, from, to, "1d");
    }

    private JsonNode chart(String symbol, Instant from, Instant to, String interval) {
        URI uri = UriComponentsBuilder
                .fromUriString(baseUrl)
                .pathSegment("v8", "finance", "chart", symbol)
                .queryParam("period1", from.getEpochSecond())
                .queryParam("period2", to.getEpochSecond())
                .queryParam("interval", interval)
                .build()
                .encode()
                .toUri();

        JsonNode chart = http.get(uri, "User-Agent", USER_AGENT, PROVIDER)
                .path("chart");

        if (chart.hasNonNull("error")) {
            throw new MarketDataProviderException(
                    PROVIDER + " error for " + symbol
                            + ": " + chart.path("error").path("description").asText("unknown")
            );
        }

        return chart.path("result").path(0);
    }

    private void addIntradayPrices(
            String symbol, SharedAsset asset, ZoneId zone, LocalDate regularDate,
            Instant regularEnd, Instant from, Instant cutoff, Instant fetchedAt,
            Set<LocalDate> sessionDates, DailyPriceSelection selection
    ) {
        Instant firstDay = sessionDates.stream().min(LocalDate::compareTo).orElseThrow()
                .atStartOfDay(zone).toInstant();
        Instant lastDay = sessionDates.stream().max(LocalDate::compareTo).orElseThrow()
                .plusDays(1).atStartOfDay(zone).toInstant();
        Instant until = lastDay.isBefore(cutoff) ? lastDay : cutoff;
        if (!firstDay.isBefore(until)) {
            return;
        }
        JsonNode data = chart(symbol, firstDay, until, "1h");
        JsonNode stamps = data.path("timestamp");
        JsonNode closes = data.path("indicators").path("quote").path(0).path("close");
        for (int index = 0; index < stamps.size(); index++) {
            Instant barStart = epochSecond(stamps.get(index));
            if (barStart == null) {
                continue;
            }
            LocalDate date = LocalDate.ofInstant(barStart, zone);
            if (!sessionDates.contains(date)) {
                continue;
            }
            Instant barEnd = barStart.plus(Duration.ofHours(1));
            if (date.equals(regularDate) && regularEnd.isBefore(barEnd)) {
                barEnd = regularEnd;
            }
            if (!barEnd.isAfter(barStart) || barEnd.isBefore(from) || barEnd.isAfter(cutoff)) {
                continue;
            }
            addPrice(selection, asset, date, barEnd, decimalAt(closes, index),
                    AssetPrice.Quality.INTRADAY, fetchedAt);
        }
    }

    private void addPrice(
            DailyPriceSelection selection, SharedAsset asset, LocalDate date, Instant timestamp,
            BigDecimal close, AssetPrice.Quality quality, Instant fetchedAt
    ) {
        if (close != null && close.signum() >= 0) {
            selection.add(new AssetPrice(UUID.randomUUID(), asset.getId(), date, timestamp,
                    close, quality, asset.getCurrency(), PROVIDER, fetchedAt));
        }
    }

    private Instant epochSecond(JsonNode value) {
        return value.isNumber() ? Instant.ofEpochSecond(value.asLong()) : null;
    }

    private BigDecimal decimalAt(JsonNode values, int index) {
        if (!values.isArray()
                || index >= values.size()
                || !values.get(index).isNumber()) {
            return null;
        }

        return values.get(index).decimalValue();
    }
}
