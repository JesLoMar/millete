package com.puntomartinez.millete.investments.domain.model;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

public record AssetPrice(
        UUID id,
        UUID sharedAssetId,
        LocalDate priceDate,
        Instant timestamp,
        BigDecimal close,
        Quality quality,
        CurrencyCode currency,
        String source,
        Instant fetchedAt
) {

    public AssetPrice {
        if (id == null) {
            throw new IllegalArgumentException(
                    "El identificador del precio es obligatorio"
            );
        }

        if (sharedAssetId == null) {
            throw new IllegalArgumentException(
                    "El SharedAsset es obligatorio"
            );
        }

        if (priceDate == null || timestamp == null || fetchedAt == null) {
            throw new IllegalArgumentException(
                    "Las fechas del precio son obligatorias"
            );
        }

        if (currency == null) {
            throw new IllegalArgumentException(
                    "La moneda del precio es obligatoria"
            );
        }

        if (source == null || source.isBlank()) {
            throw new IllegalArgumentException(
                    "La fuente del precio es obligatoria"
            );
        }

        if (close == null || close.signum() < 0 || quality == null) {
            throw new IllegalArgumentException(
                    "El cierre debe ser no negativo e indicar su calidad"
            );
        }

        source = source.trim();
    }

    public BigDecimal valuationPrice() {
        return close;
    }

    public enum Quality {
        INTRADAY(1), ADJUSTED_CLOSE(2), CLOSE(3);

        private final int priority;

        Quality(int priority) {
            this.priority = priority;
        }

        public int priority() {
            return priority;
        }

        public static Quality fromPriority(int priority) {
            return switch (priority) {
                case 1 -> INTRADAY;
                case 2 -> ADJUSTED_CLOSE;
                case 3 -> CLOSE;
                default -> throw new IllegalArgumentException("Calidad de precio desconocida: " + priority);
            };
        }
    }
}
