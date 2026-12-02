package com.puntomartinez.millete.investments.infrastructure.out.marketdata;

import com.puntomartinez.millete.investments.domain.model.AssetPrice;

import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import java.util.NavigableMap;
import java.util.TreeMap;

final class DailyPriceSelection {
    private static final Comparator<AssetPrice> PRIORITY = Comparator
            .comparingInt((AssetPrice price) -> price.quality().priority())
            .thenComparing(AssetPrice::timestamp)
            .thenComparing(AssetPrice::fetchedAt);

    private final NavigableMap<LocalDate, AssetPrice> prices = new TreeMap<>();

    void add(AssetPrice candidate) {
        prices.merge(candidate.priceDate(), candidate,
                (existing, incoming) -> PRIORITY.compare(existing, incoming) < 0 ? incoming : existing);
    }

    boolean contains(LocalDate date) {
        return prices.containsKey(date);
    }

    List<AssetPrice> prices() {
        return List.copyOf(prices.values());
    }
}
