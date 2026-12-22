package se.eris.rrpg.remoterpg.repository;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.AnnotatedBeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.ResolvableType;
import org.springframework.core.type.filter.AssignableTypeFilter;
import org.springframework.data.repository.Repository;
import org.springframework.util.ClassUtils;

import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * No query of a repository returns an array of bytes inside another type ({@code Optional<byte[]>}): Spring Data
 * converts the array to one of that type then, a byte at a time, which made each megabyte of a picture take some 200 ms
 * (see {@link ImageDataRepository}).
 */
class ByteQueriesTests {

    @Test
    void aQueryForBytesReturnsTheArrayItself() {
        List<Method> queries = repositories().flatMap(repository -> Arrays.stream(repository.getDeclaredMethods()))
                .filter(method -> Modifier.isAbstract(method.getModifiers())).toList();

        assertThat(queries).as("the queries that return bytes").anyMatch(q -> q.getReturnType() == byte[].class);
        assertThat(queries).filteredOn(query -> Arrays.stream(ResolvableType.forMethodReturnType(query).getGenerics())
                .anyMatch(type -> type.resolve() == byte[].class)).isEmpty();
    }

    /** The interfaces Spring Data makes repositories of. */
    private static Stream<Class<?>> repositories() {
        ClassPathScanningCandidateComponentProvider scanner = new ClassPathScanningCandidateComponentProvider(false) {
            @Override
            protected boolean isCandidateComponent(AnnotatedBeanDefinition definition) {
                return definition.getMetadata().isInterface();
            }
        };
        scanner.addIncludeFilter(new AssignableTypeFilter(Repository.class));
        return scanner.findCandidateComponents(ByteQueriesTests.class.getPackageName()).stream()
                .map(definition -> ClassUtils.resolveClassName(definition.getBeanClassName(), null));
    }
}
