package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.Constraint;
import jakarta.validation.Valid;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import jakarta.validation.ValidatorFactory;
import jakarta.validation.constraints.NotNull;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.AnnotatedBeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;

import java.lang.reflect.AnnotatedParameterizedType;
import java.lang.reflect.AnnotatedType;
import java.lang.reflect.RecordComponent;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** What a {@link ShortList} may hold, and that it is what every list of a request is checked with. */
class ShortListTests {

    private static final ValidatorFactory FACTORY = Validation.buildDefaultValidatorFactory();
    private static final Validator VALIDATOR = FACTORY.getValidator();

    private record Lists(@ShortList(max = 2) List<UUID> ids,
                         @ShortList(max = 2, maxLength = 3, nulls = true) List<String> texts) {
    }

    /** What is not to be used. */
    @SuppressWarnings("unused")
    private List<@NotNull UUID> example;

    @AfterAll
    static void close() {
        FACTORY.close();
    }

    private static int wrong(Object request) {
        return VALIDATOR.validate(request).size();
    }

    @Test
    void aListMayHoldSoMany() {
        UUID id = UUID.randomUUID();
        assertThat(wrong(new Lists(null, null))).isZero();
        assertThat(wrong(new Lists(List.of(id, id), List.of()))).isZero();
        assertThat(wrong(new Lists(List.of(id, id, id), null))).isEqualTo(1);
    }

    @Test
    void anElementMayBeMissingOnlyWhereItSaysSo() {
        assertThat(wrong(new Lists(Collections.singletonList(null), null))).isEqualTo(1);
        assertThat(wrong(new Lists(null, Collections.singletonList(null)))).isZero();
    }

    @Test
    void aTextMayBeSoLong() {
        assertThat(wrong(new Lists(null, List.of("abc", "")))).isZero();
        assertThat(wrong(new Lists(null, List.of("abcd")))).isEqualTo(1);
    }

    /** However many elements are wrong, the list is one thing that is. */
    @Test
    void theRequestsListsAreEachCheckedAsOne() {
        List<UUID> none = Collections.nCopies(400, null);
        assertThat(wrong(new LibraryImagesRequest(none))).isEqualTo(1);
        assertThat(wrong(new DeleteImagesRequest(none))).isEqualTo(1);
        assertThat(wrong(new LibraryLabelsRequest(none, Collections.nCopies(400, null), none, none))).isEqualTo(4);
        assertThat(wrong(new UserSettingsChange(Collections.nCopies(32, "x".repeat(33))))).isEqualTo(1);
    }

    /** No record of the app has constraints on the elements of a list or a map, as {@link ShortList} says. */
    @Test
    void noElementsAreCheckedEachOnItsOwn() throws ReflectiveOperationException {
        ClassPathScanningCandidateComponentProvider scanner = new ClassPathScanningCandidateComponentProvider(false) {
            @Override
            protected boolean isCandidateComponent(AnnotatedBeanDefinition definition) {
                return true;
            }
        };
        scanner.addIncludeFilter((reader, _) ->
                "java.lang.Record".equals(reader.getClassMetadata().getSuperClassName()));
        List<String> checked = new ArrayList<>();
        int records = 0;
        for (var found : scanner.findCandidateComponents("se.eris.rrpg.remoterpg")) {
            Class<?> type = Class.forName(found.getBeanClassName(), false, getClass().getClassLoader());
            records++;
            for (RecordComponent component : type.getRecordComponents()) {
                if (elementsChecked(component.getAnnotatedType())) {
                    checked.add(type.getName() + "." + component.getName());
                }
            }
        }

        assertThat(records).as("the records are found").isGreaterThan(100);
        assertThat(checked).isEmpty();
        assertThat(elementsChecked(getClass().getDeclaredField("example").getAnnotatedType())).as("told apart")
                .isTrue();
    }

    private static boolean elementsChecked(AnnotatedType type) {
        return type instanceof AnnotatedParameterizedType container
                && Arrays.stream(container.getAnnotatedActualTypeArguments()).anyMatch(element ->
                Arrays.stream(element.getAnnotations()).anyMatch(annotation -> annotation instanceof Valid
                        || annotation.annotationType().isAnnotationPresent(Constraint.class))
                        || elementsChecked(element));
    }
}
