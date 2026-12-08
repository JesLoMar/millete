package com.puntomartinez.millete.assistant.infrastructure.out.verdict.config;

import com.puntomartinez.millete.assistant.domain.ports.in.AssistantAvailabilityUseCase;
import com.puntomartinez.millete.assistant.infrastructure.out.verdict.client.VerdictClient;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(VerdictProperties.class)
public class VerdictConfiguration {

    @Bean
    @ConditionalOnProperty(prefix = "millete.ai", name = "enabled", havingValue = "true")
    AssistantAvailabilityUseCase assistantAvailability(VerdictClient verdict) {
        return verdict::isReady;
    }
}
