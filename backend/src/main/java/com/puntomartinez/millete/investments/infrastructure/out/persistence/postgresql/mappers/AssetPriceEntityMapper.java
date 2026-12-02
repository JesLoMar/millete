package com.puntomartinez.millete.investments.infrastructure.out.persistence.postgresql.mappers;

import com.puntomartinez.millete.investments.domain.model.AssetPrice;
import com.puntomartinez.millete.investments.domain.model.CurrencyCode;
import com.puntomartinez.millete.investments.infrastructure.out.persistence.postgresql.entity.AssetPriceEntity;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.MappingConstants;

@Mapper(componentModel = MappingConstants.ComponentModel.SPRING)
public interface AssetPriceEntityMapper {

    @Mapping(
            target = "currency",
            source = "currency.value"
    )
    AssetPriceEntity toEntity(AssetPrice domain);

    default int toPriority(AssetPrice.Quality quality) {
        return quality.priority();
    }

    default AssetPrice toDomain(AssetPriceEntity entity) {
        if (entity == null) {
            return null;
        }

        return new AssetPrice(
                entity.getId(),
                entity.getSharedAssetId(),
                entity.getPriceDate(),
                entity.getTimestamp(),
                entity.getClose(),
                AssetPrice.Quality.fromPriority(entity.getQuality()),
                CurrencyCode.of(entity.getCurrency()),
                entity.getSource(),
                entity.getFetchedAt()
        );
    }
}
