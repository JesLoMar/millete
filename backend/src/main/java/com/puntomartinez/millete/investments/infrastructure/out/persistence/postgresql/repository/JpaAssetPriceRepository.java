package com.puntomartinez.millete.investments.infrastructure.out.persistence.postgresql.repository;

import com.puntomartinez.millete.investments.infrastructure.out.persistence.postgresql.entity.AssetPriceEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Repository
public interface JpaAssetPriceRepository
        extends JpaRepository<AssetPriceEntity, UUID> {

    @Query("""
        SELECT p
        FROM AssetPriceEntity p
        WHERE p.sharedAssetId = :sharedAssetId
          AND p.timestamp <= :at
        ORDER BY
            p.timestamp DESC,
            p.fetchedAt DESC,
            p.source ASC,
            p.id DESC
    """)
    List<AssetPriceEntity> findLatestCandidates(
            @Param("sharedAssetId") UUID sharedAssetId,
            @Param("at") Instant at
    );

    List<AssetPriceEntity> findBySharedAssetIdAndTimestampBetweenOrderByTimestampAscFetchedAtAscSourceAscIdAsc(
            UUID sharedAssetId,
            Instant from,
            Instant to
    );

    @Modifying
    @Query(value = """
        INSERT INTO asset_prices (
            id,
            shared_asset_id,
            price_date,
            price_timestamp,
            close,
            price_quality,
            currency,
            source,
            fetched_at
        )
        VALUES (
            :id,
            :sharedAssetId,
            :priceDate,
            :timestamp,
            :close,
            :quality,
            :currency,
            :source,
            :fetchedAt
        )
        ON CONFLICT (
            shared_asset_id,
            price_date
        )
        DO UPDATE SET
            price_timestamp = EXCLUDED.price_timestamp,
            close = EXCLUDED.close,
            price_quality = EXCLUDED.price_quality,
            currency = EXCLUDED.currency,
            source = EXCLUDED.source,
            fetched_at = EXCLUDED.fetched_at
        WHERE (EXCLUDED.price_quality, EXCLUDED.price_timestamp, EXCLUDED.fetched_at)
            > (asset_prices.price_quality, asset_prices.price_timestamp, asset_prices.fetched_at)
        """, nativeQuery = true)
    int upsert(
            @Param("id") UUID id,
            @Param("sharedAssetId") UUID sharedAssetId,
            @Param("priceDate") LocalDate priceDate,
            @Param("timestamp") Instant timestamp,
            @Param("close") BigDecimal close,
            @Param("quality") int quality,
            @Param("currency") String currency,
            @Param("source") String source,
            @Param("fetchedAt") Instant fetchedAt
    );
}
