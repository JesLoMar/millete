package com.puntomartinez.millete.assistant.infrastructure.out.ai.config;

import com.puntomartinez.millete.assistant.domain.model.Confidence;
import com.puntomartinez.millete.assistant.domain.model.interpretation.AiInterpretation;
import com.puntomartinez.millete.assistant.domain.ports.in.AssistantAvailabilityUseCase;
import com.puntomartinez.millete.assistant.domain.ports.out.AiDecisionProvider;
import com.puntomartinez.millete.assistant.infrastructure.out.ai.client.StructuredAiClient;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(AiProperties.class)
public class AiConfiguration {

    @Configuration(proxyBeanMethods = false)
    @ConditionalOnProperty(prefix = "millete.ai", name = "enabled", havingValue = "false", matchIfMissing = true)
    static class DisabledAssistantConfiguration {

        @Bean
        AssistantAvailabilityUseCase disabledAssistantAvailability() {
            return () -> false;
        }

        @Bean
        AiDecisionProvider disabledAiDecisionProvider() {
            return input -> AiInterpretation.unknown(new Confidence(0.0, 0.0, true));
        }

        @Bean
        StructuredAiClient disabledStructuredAiClient() {
            return request -> {
                throw new IllegalStateException("El asistente de IA está desactivado");
            };
        }
    }
}
