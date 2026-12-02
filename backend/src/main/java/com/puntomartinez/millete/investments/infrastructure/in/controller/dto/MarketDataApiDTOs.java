package com.puntomartinez.millete.investments.infrastructure.in.controller.dto;

import com.puntomartinez.millete.investments.domain.model.AssetPrice;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public final class MarketDataApiDTOs {

    private MarketDataApiDTOs() {
    }

    /*
     * ============================================================
     * ASSET PRICE
     * ============================================================
     */

    public record AssetPriceResponseDTO(
            UUID id,
            UUID sharedAssetId,
            LocalDate priceDate,
            Instant timestamp,
            BigDecimal close,
            AssetPrice.Quality quality,
            String currency,
            String source,
            Instant fetchedAt
    ) {
    }

    /*
     * ============================================================
     * FX RATE
     * ============================================================
     */

    public record FxRateResponseDTO(
            UUID id,
            String baseCurrency,
            String quoteCurrency,
            Instant timestamp,
            BigDecimal rate,
            String source,
            Instant fetchedAt
    ) {
    }

    /*
     * ============================================================
     * MARKET DATA REFRESH
     * ============================================================
     */

    public record RefreshMarketDataRequestDTO(
            Instant from,

            Instant to,

            @NotNull
            @Size(max = 100)
            List<
                    @NotBlank
                    @Size(max = 20)
                    String
                    > currencyPairs
    ) {
    }
}
